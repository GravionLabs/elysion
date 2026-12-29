using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;

using Elysion.BusinessBackend.Api.Audit;
using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Endpoints;
using Elysion.BusinessBackend.Api.Entities;
using Elysion.BusinessBackend.Api.Files;
using Elysion.BusinessBackend.Api.Snapshots;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

/// <summary>The versions of a board, made on request and on the saves of the realtime service (ADR 0032, #846).</summary>
public class BoardSnapshotsApiTests
{
    private static readonly string[] SnapshotsScope = ["snapshots:write"];
    private static readonly DateTimeOffset Start = new(2026, 10, 5, 12, 0, 0, TimeSpan.Zero);

    private ApiFactory _factory = null!;
    private MutableTime _time = null!;
    private Board _board = null!;
    private readonly Dictionary<string, User> _users = [];

    [SetUp]
    public async Task SetUp()
    {
        _time = new MutableTime(Start);
        _factory = new ApiFactory(_time);
        foreach (var name in new[] { "owner", "editor", "viewer", "stranger" })
        {
            _users[name] = User.Create(Guid.CreateVersion7(), name, $"{name}", $"{name}@example.com", Start);
        }

        _board = Board.Create(Guid.CreateVersion7(), "Retro", Start, _users["owner"].Id);
        await InDb(db =>
        {
            db.AddRange(_users.Values);
            db.AddRange(
                _board,
                BoardMembership.Create(_board.Id, _users["owner"].Id, BoardRole.Owner, Start),
                BoardMembership.Create(_board.Id, _users["editor"].Id, BoardRole.Editor, Start),
                BoardMembership.Create(_board.Id, _users["viewer"].Id, BoardRole.Viewer, Start));
            return Task.CompletedTask;
        });
    }

    [TearDown]
    public void TearDown() => _factory.Dispose();

    private async Task InDb(Func<ElysionDbContext, Task> action)
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ElysionDbContext>();
        await action(db);
        await db.SaveChangesAsync();
    }

    private async Task<T> Query<T>(Func<ElysionDbContext, Task<T>> query)
    {
        using var scope = _factory.Services.CreateScope();
        return await query(scope.ServiceProvider.GetRequiredService<ElysionDbContext>());
    }

    private HttpClient As(string name) =>
        _factory.CreateAuthenticatedClient(name,
        [
            new System.Security.Claims.Claim("sub", name), new("email", $"{name}@example.com"),
            new("preferred_username", name)
        ]);

    private string Url(string suffix = "") => $"/boards/{_board.Id}/snapshots{suffix}";

    private static StringContent Json(object body) =>
        new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

    /// <summary>Saves a state the way the realtime service does.</summary>
    private async Task<HttpResponseMessage> SaveDocumentAsync(byte[] state,
        long? version = null,
        string? reason = null,
        int? elements = null)
    {
        using var realtime = _factory.CreateInternalClient();
        var request = new HttpRequestMessage(HttpMethod.Put, $"/internal/boards/{_board.Id}/document")
        {
            Content = new ByteArrayContent(state)
        };
        request.Content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        if (version is null)
            request.Headers.TryAddWithoutValidation("If-None-Match", "*");
        else
            request.Headers.TryAddWithoutValidation("If-Match", $"\"{version}\"");
        if (reason is not null)
            request.Headers.TryAddWithoutValidation(BoardDocumentEndpointsHeaders.SaveReason, reason);
        if (elements is not null)
            request.Headers.TryAddWithoutValidation(BoardDocumentEndpointsHeaders.ElementCount,
                elements.Value.ToString(System.Globalization.CultureInfo.InvariantCulture));
        return await realtime.SendAsync(request);
    }

    private async Task<SnapshotDto[]> ListAsync(string who = "owner")
    {
        using var client = As(who);
        return (await client.GetFromJsonAsync<SnapshotDto[]>(Url()))!;
    }

    private static async Task<byte[]> UngzipAsync(byte[] gz)
    {
        await using var input = new GZipStream(new MemoryStream(gz), CompressionMode.Decompress);
        using var output = new MemoryStream();
        await input.CopyToAsync(output);
        return output.ToArray();
    }

    private async Task<SnapshotDto> SaveVersionAsync(string? name = "Before the workshop", string who = "owner")
    {
        using var client = As(who);
        var response = await client.PostAsync(Url(), Json(new { name }));
        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<SnapshotDto>())!;
    }

    [Test]
    public async Task Save_version_first_asks_the_realtime_service_to_save_and_keeps_what_it_stored()
    {
        (await SaveDocumentAsync([1, 2])).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        _factory.RealtimeSaves.OnSave = async _ =>
            (await SaveDocumentAsync([1, 2, 3, 4, 5], version: 1)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var created = await SaveVersionAsync("after an edit");

        _factory.RealtimeSaves.Asked.ShouldBe([_board.Id]);
        await using var stored = await _factory.Files.GetAsync(FileTypes.SnapshotKey(_board.Id, created.Id),
            CancellationToken.None);
        using var bytes = new MemoryStream();
        await stored!.Content.CopyToAsync(bytes);
        (await UngzipAsync(bytes.ToArray())).ShouldBe(new byte[] { 1, 2, 3, 4, 5 });
    }

    [Test]
    public async Task Save_version_of_a_board_whose_first_save_is_still_in_the_realtime_service_keeps_that_state()
    {
        _factory.RealtimeSaves.OnSave = async _ =>
            (await SaveDocumentAsync([7, 7])).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var created = await SaveVersionAsync("first");

        created.Kind.ShouldBe("Manual");
        _factory.RealtimeSaves.Asked.ShouldBe([_board.Id]);
    }

    [Test]
    public async Task Save_version_keeps_the_stored_state_gzipped_and_names_its_author()
    {
        (await SaveDocumentAsync([1, 2, 3, 4])).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var created = await SaveVersionAsync("  Before the workshop ", "editor");

        created.Name.ShouldBe("Before the workshop");
        created.Kind.ShouldBe("Manual");
        created.Author.ShouldBe("editor");
        created.CreatedAt.ShouldBe(Start);
        var key = FileTypes.SnapshotKey(_board.Id, created.Id);
        _factory.Files.Keys.ShouldBe([key]);
        await using var stored = await _factory.Files.GetAsync(key, CancellationToken.None);
        using var bytes = new MemoryStream();
        await stored!.Content.CopyToAsync(bytes);
        (await UngzipAsync(bytes.ToArray())).ShouldBe(new byte[] { 1, 2, 3, 4 });
        created.SizeBytes.ShouldBe(bytes.Length);
        var listed = (await ListAsync("viewer")).Single();
        listed.Id.ShouldBe(created.Id);
        listed.Author.ShouldBe("editor");
    }

    [Test]
    public async Task The_bytes_come_from_the_stored_document_and_not_from_the_client()
    {
        await SaveDocumentAsync([9, 9]);
        using var client = As("owner");

        // A "state" the client may send is no part of the contract and is ignored.
        var created = await client.PostAsync(Url(), Json(new { name = "x", state = "BwcH" }));

        created.StatusCode.ShouldBe(HttpStatusCode.Created);
        var snapshot = (await created.Content.ReadFromJsonAsync<SnapshotDto>())!;
        var document = await client.GetByteArrayAsync(Url($"/{snapshot.Id}/document"));
        document.ShouldBe(new byte[] { 9, 9 });
    }

    [Test]
    public async Task A_name_is_optional()
    {
        await SaveDocumentAsync([1]);
        using var client = As("owner");

        var response = await client.PostAsync(Url(), null);

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        (await response.Content.ReadFromJsonAsync<SnapshotDto>())!.Name.ShouldBeNull();
    }

    [Test]
    public async Task A_name_longer_than_the_limit_is_refused()
    {
        await SaveDocumentAsync([1]);
        using var client = As("owner");

        var response = await client.PostAsync(Url(), Json(new { name = new string('x', 121) }));

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await ListAsync()).ShouldBeEmpty();
    }

    [Test]
    public async Task A_board_without_a_saved_document_has_nothing_to_keep()
    {
        using var client = As("owner");

        var response = await client.PostAsync(Url(), Json(new { name = "x" }));

        response.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        _factory.Files.Keys.ShouldBeEmpty();
    }

    [Test]
    public async Task A_board_keeps_at_most_100_saved_versions()
    {
        await SaveDocumentAsync([1]);
        await InDb(db =>
        {
            for (var i = 0; i < BoardSnapshotService.MaxManualPerBoard; i++)
            {
                db.BoardSnapshots.Add(new BoardSnapshot
                {
                    Id = Guid.CreateVersion7(),
                    BoardId = _board.Id,
                    Kind = SnapshotKind.Manual,
                    CreatedAt = Start.AddMinutes(i),
                });
            }

            return Task.CompletedTask;
        });
        using var client = As("owner");

        var response = await client.PostAsync(Url(), Json(new { name = "one more" }));

        response.StatusCode.ShouldBe(HttpStatusCode.Conflict);
    }

    [Test]
    public async Task The_list_is_newest_first()
    {
        await SaveDocumentAsync([1]);
        var first = await SaveVersionAsync("first");
        _time.Advance(TimeSpan.FromMinutes(5));
        var second = await SaveVersionAsync("second");

        (await ListAsync()).Select(s => s.Id).ShouldBe([second.Id, first.Id]);
    }

    [TestCase("owner", HttpStatusCode.OK, HttpStatusCode.Created, HttpStatusCode.OK, HttpStatusCode.NoContent)]
    [TestCase("editor", HttpStatusCode.OK, HttpStatusCode.Created, HttpStatusCode.OK, HttpStatusCode.Forbidden)]
    [TestCase("viewer",
        HttpStatusCode.OK,
        HttpStatusCode.Forbidden,
        HttpStatusCode.Forbidden,
        HttpStatusCode.Forbidden)]
    [TestCase("stranger",
        HttpStatusCode.NotFound,
        HttpStatusCode.NotFound,
        HttpStatusCode.NotFound,
        HttpStatusCode.NotFound)]
    public async Task Roles_decide_who_lists_saves_renames_and_deletes(string actor,
        HttpStatusCode list,
        HttpStatusCode create,
        HttpStatusCode rename,
        HttpStatusCode delete)
    {
        await SaveDocumentAsync([1]);
        var existing = await SaveVersionAsync("existing");
        using var client = As(actor);

        (await client.GetAsync(Url())).StatusCode.ShouldBe(list, "list");
        (await client.PostAsync(Url(), Json(new { name = "new" }))).StatusCode.ShouldBe(create, "create");
        (await client.PatchAsync(Url($"/{existing.Id}"), Json(new { name = "renamed" }))).StatusCode.ShouldBe(rename,
            "rename");
        (await client.DeleteAsync(Url($"/{existing.Id}"))).StatusCode.ShouldBe(delete, "delete");
    }

    [Test]
    public async Task Without_a_token_nothing_is_allowed()
    {
        using var anonymous = _factory.CreateClient();

        (await anonymous.GetAsync(Url())).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Test]
    public async Task A_viewer_can_read_the_state_of_a_version()
    {
        await SaveDocumentAsync([5, 6]);
        var created = await SaveVersionAsync();
        using var viewer = As("viewer");

        (await viewer.GetByteArrayAsync(Url($"/{created.Id}/document"))).ShouldBe(new byte[] { 5, 6 });
    }

    [Test]
    public async Task The_state_of_a_version_whose_object_is_gone_is_reported_missing()
    {
        await SaveDocumentAsync([5, 6]);
        var created = await SaveVersionAsync();
        await _factory.Files.DeleteAsync(FileTypes.SnapshotKey(_board.Id, created.Id), CancellationToken.None);
        using var owner = As("owner");

        (await owner.GetAsync(Url($"/{created.Id}/document"))).StatusCode.ShouldBe(HttpStatusCode.Gone);
        (await owner.GetAsync(Url($"/{Guid.NewGuid()}/document"))).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Test]
    public async Task Rename_changes_the_name_of_a_saved_version()
    {
        await SaveDocumentAsync([1]);
        var created = await SaveVersionAsync("old");
        using var client = As("editor");

        var response = await client.PatchAsync(Url($"/{created.Id}"), Json(new { name = " new name " }));

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await response.Content.ReadFromJsonAsync<SnapshotDto>())!.Name.ShouldBe("new name");
        (await ListAsync()).Single().Name.ShouldBe("new name");
    }

    [TestCase("")]
    [TestCase("   ")]
    public async Task Rename_needs_a_name(string name)
    {
        await SaveDocumentAsync([1]);
        var created = await SaveVersionAsync("old");
        using var client = As("editor");

        (await client.PatchAsync(Url($"/{created.Id}"), Json(new { name }))).StatusCode.ShouldBe(
            HttpStatusCode.BadRequest);
    }

    [Test]
    public async Task Rename_of_an_unknown_version_is_404_and_of_an_automatic_one_a_conflict()
    {
        await SaveDocumentAsync([1]);
        _time.Advance(TimeSpan.FromHours(2));
        await SaveDocumentAsync([2], 1);
        var automatic = (await ListAsync()).Single();
        using var client = As("editor");

        (await client.PatchAsync(Url($"/{Guid.NewGuid()}"), Json(new { name = "x" }))).StatusCode.ShouldBe(
            HttpStatusCode.NotFound);
        (await client.PatchAsync(Url($"/{automatic.Id}"), Json(new { name = "x" }))).StatusCode.ShouldBe(
            HttpStatusCode.Conflict);
    }

    [Test]
    public async Task Delete_removes_the_row_and_the_object_and_is_written_to_the_audit_log()
    {
        await SaveDocumentAsync([1]);
        var created = await SaveVersionAsync();
        using var owner = As("owner");

        (await owner.DeleteAsync(Url($"/{created.Id}"))).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await ListAsync()).ShouldBeEmpty();
        _factory.Files.Keys.ShouldBeEmpty();
        var entry = (await Query(db => db.AuditEntries.Where(e => e.Action == AuditActions.SnapshotDeleted)
            .ToListAsync())).Single();
        entry.SubjectId.ShouldBe(_board.Id);
        entry.ActorUserId.ShouldBe(_users["owner"].Id);
        entry.Details!.ShouldContain(created.Id.ToString());
        (await owner.DeleteAsync(Url($"/{created.Id}"))).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Test]
    public async Task Deleting_the_board_deletes_its_versions_and_their_objects()
    {
        await SaveDocumentAsync([1]);
        await SaveVersionAsync();
        using var owner = As("owner");

        (await owner.DeleteAsync($"/boards/{_board.Id}")).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        _factory.Files.Keys.ShouldBeEmpty();
    }

    [Test]
    public async Task A_save_after_an_hour_keeps_the_state_it_overwrites_as_an_automatic_version()
    {
        await SaveDocumentAsync([1]);
        (await ListAsync()).ShouldBeEmpty(); // the first save has nothing to keep
        _time.Advance(TimeSpan.FromMinutes(61));

        (await SaveDocumentAsync([2], 1, elements: 12)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var automatic = (await ListAsync()).Single();
        automatic.Kind.ShouldBe("Auto");
        automatic.Author.ShouldBeNull();
        automatic.Name.ShouldBeNull();
        automatic.ElementCount.ShouldBe(12);
        using var owner = As("owner");
        (await owner.GetByteArrayAsync(Url($"/{automatic.Id}/document"))).ShouldBe(new byte[] { 1 });
    }

    [Test]
    public async Task Saves_within_the_hour_make_no_automatic_version()
    {
        await SaveDocumentAsync([1]);
        _time.Advance(TimeSpan.FromMinutes(61));
        await SaveDocumentAsync([2], 1);
        _time.Advance(TimeSpan.FromMinutes(30));

        await SaveDocumentAsync([3], 2);

        (await ListAsync()).Length.ShouldBe(1);
    }

    [Test]
    public async Task A_save_that_changes_nothing_makes_no_automatic_version()
    {
        await SaveDocumentAsync([1]);
        _time.Advance(TimeSpan.FromHours(3));

        await SaveDocumentAsync([1], 1);

        (await ListAsync()).ShouldBeEmpty();
    }

    [Test]
    public async Task A_saved_version_counts_as_the_newest_snapshot_for_the_hour()
    {
        await SaveDocumentAsync([1]);
        _time.Advance(TimeSpan.FromMinutes(90));
        await SaveVersionAsync();
        _time.Advance(TimeSpan.FromMinutes(10));

        await SaveDocumentAsync([2], 1);

        (await ListAsync()).Length.ShouldBe(1);
    }

    [Test]
    public async Task A_compaction_save_keeps_the_old_state_whatever_the_age_of_the_newest_version()
    {
        await SaveDocumentAsync([1]);
        _time.Advance(TimeSpan.FromMinutes(5));
        await SaveVersionAsync();

        await SaveDocumentAsync([2], 1, "compaction");

        var all = await ListAsync();
        all.Length.ShouldBe(2);
        all.Count(s => s.Kind == "Auto").ShouldBe(1);
    }

    [Test]
    public async Task A_stale_save_makes_no_version_and_keeps_the_conflict_answer()
    {
        await SaveDocumentAsync([1]);
        await SaveDocumentAsync([2], 1, "compaction");
        var before = (await ListAsync()).Length;

        var stale = await SaveDocumentAsync([3], 1, "compaction");

        stale.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await ListAsync()).Length.ShouldBe(before);
    }

    [Test]
    public async Task A_save_for_a_board_that_is_no_uuid_makes_no_version()
    {
        using var realtime = _factory.CreateInternalClient();
        foreach (var version in new long?[] { null, 1 })
        {
            var request = new HttpRequestMessage(HttpMethod.Put, "/internal/boards/default/document")
            {
                Content = new ByteArrayContent([(byte)(version ?? 0)])
            };
            request.Content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
            request.Headers.TryAddWithoutValidation(BoardDocumentEndpointsHeaders.SaveReason, "compaction");
            if (version is null)
                request.Headers.TryAddWithoutValidation("If-None-Match", "*");
            else
                request.Headers.TryAddWithoutValidation("If-Match", "\"1\"");
            (await realtime.SendAsync(request)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        }

        (await Query(db => db.BoardSnapshots.CountAsync())).ShouldBe(0);
    }

    [Test]
    public async Task A_board_keeps_at_most_50_automatic_versions_and_the_oldest_go_first()
    {
        await SaveDocumentAsync([0]);
        for (var i = 1; i <= BoardSnapshotService.MaxAutomaticPerBoard + 3; i++)
        {
            _time.Advance(TimeSpan.FromMinutes(61));
            await SaveDocumentAsync([(byte)i], i);
        }

        var all = await ListAsync();
        all.Length.ShouldBe(BoardSnapshotService.MaxAutomaticPerBoard);
        _factory.Files.Keys.Count.ShouldBe(BoardSnapshotService.MaxAutomaticPerBoard);
        all[^1].CreatedAt.ShouldBe(Start.AddMinutes(61 * 4)); // the first three (and the one they pushed out) are gone
    }

    [Test]
    public async Task A_failing_object_store_does_not_fail_the_save()
    {
        await SaveDocumentAsync([1]);
        _time.Advance(TimeSpan.FromHours(2));
        using var scope = _factory.Services.CreateScope();
        var snapshots = ActivatorUtilities.CreateInstance<BoardSnapshotService>(scope.ServiceProvider,
            (IFileStore)new FailingFileStore());

        await Should.NotThrowAsync(() =>
            snapshots.TryCreateAutomaticAsync(_board.Id, [1], null, CancellationToken.None));

        (await ListAsync()).ShouldBeEmpty();
    }

    [Test]
    public async Task The_nightly_job_removes_expired_automatic_versions_and_keeps_saved_ones()
    {
        await SaveDocumentAsync([1]);
        var saved = await SaveVersionAsync("kept for ever");
        _time.Advance(TimeSpan.FromMinutes(61));
        await SaveDocumentAsync([2], 1);
        (await ListAsync()).Count(s => s.Kind == "Auto").ShouldBe(1);
        _time.Advance(BoardSnapshotService.AutomaticRetention - TimeSpan.FromMinutes(1));
        var job = _factory.Services.GetServices<IHostedService>().OfType<SnapshotCleanupService>().Single();

        (await job.ExpireAsync(CancellationToken.None)).ShouldBe(0); // a minute short of 30 days old: not yet
        _time.Advance(TimeSpan.FromMinutes(2));
        (await job.ExpireAsync(CancellationToken.None)).ShouldBe(1);

        (await ListAsync()).Select(s => s.Id).ShouldBe([saved.Id]);
        _factory.Files.Keys.ShouldBe([FileTypes.SnapshotKey(_board.Id, saved.Id)]);
    }

    [Test]
    public async Task The_nightly_job_removes_objects_without_a_row_only()
    {
        await SaveDocumentAsync([1]);
        var saved = await SaveVersionAsync();
        var orphan = FileTypes.SnapshotKey(_board.Id, Guid.NewGuid());
        await _factory.Files.PutAsync(orphan, new MemoryStream([1]), "application/gzip", CancellationToken.None);
        var job = _factory.Services.GetServices<IHostedService>().OfType<SnapshotCleanupService>().Single();

        (await job.RemoveOrphansAsync(CancellationToken.None)).ShouldBe(1);

        _factory.Files.Keys.ShouldBe([FileTypes.SnapshotKey(_board.Id, saved.Id)]);
    }

    [Test]
    public void The_nightly_job_runs_at_the_next_03_41_utc()
    {
        SnapshotCleanupService.UntilNextRun(new DateTimeOffset(2026, 10, 5, 3, 0, 0, TimeSpan.Zero))
            .ShouldBe(TimeSpan.FromMinutes(41));
        SnapshotCleanupService.UntilNextRun(new DateTimeOffset(2026, 10, 5, 4, 41, 0, TimeSpan.Zero))
            .ShouldBe(TimeSpan.FromHours(23));
    }

    // --- Restore and "open as new board" (#847) ---

    private async Task<byte[]> ObjectOfAsync(Guid snapshotId)
    {
        await using var stored = await _factory.Files.GetAsync(FileTypes.SnapshotKey(_board.Id, snapshotId),
            CancellationToken.None);
        using var buffer = new MemoryStream();
        await stored!.Content.CopyToAsync(buffer);
        return await UngzipAsync(buffer.ToArray());
    }

    [Test]
    public async Task Restore_keeps_the_current_state_as_before_restore_then_has_the_realtime_service_restore()
    {
        await SaveDocumentAsync([1, 1]);
        var version = await SaveVersionAsync("good state");
        _factory.RealtimeSaves.OnSave = async _ =>
            (await SaveDocumentAsync([9, 9, 9], version: 1)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        _time.Advance(TimeSpan.FromMinutes(5));
        using var owner = As("owner");

        var response = await owner.PostAsync(Url($"/{version.Id}/restore"), null);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var before = (await response.Content.ReadFromJsonAsync<RestoreSnapshotResponse>())!.Before!;
        before.Kind.ShouldBe("BeforeRestore");
        before.Name.ShouldBe("Before restore");
        var asked = _factory.RealtimeRestores.Asked.Single();
        asked.BoardId.ShouldBe(_board.Id);
        asked.SnapshotId.ShouldBe(version.Id);
        asked.By.ShouldBe("owner");
        asked.At.ShouldBe(version.CreatedAt);
        // The state the board had when the person pressed restore is the one that was kept (the save came first).
        (await ObjectOfAsync(before.Id)).ShouldBe([9, 9, 9]);
        (await ListAsync()).Select(s => s.Kind).ShouldBe(["BeforeRestore", "Manual"], true);
    }

    [Test]
    public async Task Restore_is_in_the_audit_log_with_the_board_the_version_and_the_person()
    {
        await SaveDocumentAsync([1]);
        var version = await SaveVersionAsync();
        using var owner = As("owner");

        (await owner.PostAsync(Url($"/{version.Id}/restore"), null)).StatusCode.ShouldBe(HttpStatusCode.OK);

        var entry = (await Query(db => db.AuditEntries.Where(e => e.Action == AuditActions.SnapshotRestored)
            .ToListAsync())).Single();
        entry.SubjectType.ShouldBe(AuditActions.Board);
        entry.SubjectId.ShouldBe(_board.Id);
        entry.ActorUserId.ShouldBe(_users["owner"].Id);
        entry.Details!.ShouldContain(version.Id.ToString());
    }

    [Test]
    public async Task Restore_needs_an_owner_and_a_version_of_this_board()
    {
        await SaveDocumentAsync([1]);
        var version = await SaveVersionAsync();

        using (var editor = As("editor"))
            (await editor.PostAsync(Url($"/{version.Id}/restore"), null)).StatusCode.ShouldBe(
                HttpStatusCode.Forbidden);
        using (var viewer = As("viewer"))
            (await viewer.PostAsync(Url($"/{version.Id}/restore"), null)).StatusCode.ShouldBe(
                HttpStatusCode.Forbidden);
        using (var stranger = As("stranger"))
            (await stranger.PostAsync(Url($"/{version.Id}/restore"), null)).StatusCode.ShouldBe(
                HttpStatusCode.NotFound);
        using (var owner = As("owner"))
            (await owner.PostAsync(Url($"/{Guid.NewGuid()}/restore"), null)).StatusCode.ShouldBe(
                HttpStatusCode.NotFound);

        _factory.RealtimeRestores.Asked.ShouldBeEmpty();
        (await Query(db => db.AuditEntries.CountAsync(e => e.Action == AuditActions.SnapshotRestored))).ShouldBe(0);
    }

    private async Task<HttpClient> WithAccessTokenOfAsync(string who)
    {
        using var person = As(who);
        var created = await person.PostAsync("/access-tokens",
            Json(new { name = "script", scopes = SnapshotsScope, expiresInDays = 7 }));
        created.StatusCode.ShouldBe(HttpStatusCode.Created);
        var token = (await created.Content.ReadFromJsonAsync<CreatedAccessTokenDto>(JsonSerializerOptions.Web))!.Token;
        var script = _factory.CreateClient();
        script.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return script;
    }

    [Test]
    public async Task Restore_through_the_public_api_is_the_panels_restore_and_needs_an_owner_too()
    {
        await SaveDocumentAsync([1]);
        var version = await SaveVersionAsync();
        using var editorScript = await WithAccessTokenOfAsync("editor");
        using var ownerScript = await WithAccessTokenOfAsync("owner");

        (await editorScript.PostAsync(Url($"/{version.Id}/restore"), null)).StatusCode.ShouldBe(
            HttpStatusCode.Forbidden);
        _factory.RealtimeRestores.Asked.ShouldBeEmpty();

        var response = await ownerScript.PostAsync(Url($"/{version.Id}/restore"), null);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await response.Content.ReadFromJsonAsync<RestoreSnapshotResponse>())!.Before!.Kind.ShouldBe("BeforeRestore");
        _factory.RealtimeRestores.Asked.Single().SnapshotId.ShouldBe(version.Id);
        var entry = (await Query(db => db.AuditEntries.Where(e => e.Action == AuditActions.SnapshotRestored)
            .ToListAsync())).Single();
        entry.ActorUserId.ShouldBe(_users["owner"].Id);
    }

    [Test]
    public async Task Restore_answers_503_and_changes_nothing_when_the_live_board_could_not_be_saved()
    {
        await SaveDocumentAsync([1]);
        var version = await SaveVersionAsync();
        var kinds = (await ListAsync()).Select(s => s.Kind).ToList();
        foreach (var answer in new[] { RealtimeSaveResult.Failed, RealtimeSaveResult.NotConfigured })
        {
            _factory.RealtimeSaves.Answer = answer;
            using var owner = As("owner");

            (await owner.PostAsync(Url($"/{version.Id}/restore"), null)).StatusCode.ShouldBe(
                HttpStatusCode.ServiceUnavailable);
        }

        _factory.RealtimeRestores.Asked.ShouldBeEmpty();
        (await ListAsync()).Select(s => s.Kind).ShouldBe(kinds);
        (await Query(db => db.AuditEntries.CountAsync(e => e.Action == AuditActions.SnapshotRestored))).ShouldBe(0);
    }

    [Test]
    public async Task Restore_of_a_board_with_no_stored_state_after_a_successful_save_proceeds_without_before()
    {
        await SaveDocumentAsync([1]);
        var version = await SaveVersionAsync();
        await Query(async db =>
        {
            db.BoardDocuments.RemoveRange(db.BoardDocuments);
            return await db.SaveChangesAsync();
        });
        using var owner = As("owner");

        var response = await owner.PostAsync(Url($"/{version.Id}/restore"), null);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await response.Content.ReadFromJsonAsync<RestoreSnapshotResponse>())!.Before.ShouldBeNull();
        _factory.RealtimeRestores.Asked.ShouldHaveSingleItem();
    }

    [Test]
    public async Task Restore_answers_503_and_writes_no_audit_entry_when_the_realtime_service_does_not_restore()
    {
        await SaveDocumentAsync([1]);
        var version = await SaveVersionAsync();
        _factory.RealtimeRestores.Answer = RealtimeRestoreStatus.Unavailable;
        using var owner = As("owner");

        (await owner.PostAsync(Url($"/{version.Id}/restore"), null)).StatusCode.ShouldBe(
            HttpStatusCode.ServiceUnavailable);

        (await Query(db => db.AuditEntries.CountAsync(e => e.Action == AuditActions.SnapshotRestored))).ShouldBe(0);
    }

    [Test]
    public async Task Restore_answers_410_when_the_object_of_the_version_is_gone()
    {
        await SaveDocumentAsync([1]);
        var version = await SaveVersionAsync();
        await _factory.Files.DeleteAsync(FileTypes.SnapshotKey(_board.Id, version.Id), CancellationToken.None);
        using var owner = As("owner");

        (await owner.PostAsync(Url($"/{version.Id}/restore"), null)).StatusCode.ShouldBe(HttpStatusCode.Gone);

        _factory.RealtimeRestores.Asked.ShouldBeEmpty();
    }

    [Test]
    public async Task Open_as_new_board_makes_a_board_of_the_callers_with_the_state_of_the_version()
    {
        await SaveDocumentAsync([1, 2, 3]);
        var version = await SaveVersionAsync("Kickoff");
        await SaveDocumentAsync([7, 7], version: 1);
        await _factory.Files.PutAsync($"boards/{_board.Id}/img", new MemoryStream([5]), "image/png", default);
        using var viewer = As("viewer");

        var response = await viewer.PostAsync(Url($"/{version.Id}/copy"), null);

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        var copy = (await response.Content.ReadFromJsonAsync<BoardDto>())!;
        copy.Name.ShouldBe("Retro (Kickoff)");
        copy.Id.ShouldNotBe(_board.Id);
        var document = await Query(db => db.BoardDocuments.SingleAsync(d => d.BoardId == copy.Id.ToString()));
        document.State.ShouldBe([1, 2, 3]);
        var membership = await Query(db => db.BoardMemberships.SingleAsync(m => m.BoardId == copy.Id));
        membership.UserId.ShouldBe(_users["viewer"].Id);
        membership.Role.ShouldBe(BoardRole.Owner);
        _factory.Files.Keys.ShouldContain($"boards/{copy.Id}/img");
        (await Query(db => db.BoardSnapshots.CountAsync(s => s.BoardId == copy.Id))).ShouldBe(0);
        // The source keeps its own state.
        (await Query(db => db.BoardDocuments.SingleAsync(d => d.BoardId == _board.Id.ToString()))).State.ShouldBe(
            [7, 7]);
    }

    [Test]
    public async Task Open_as_new_board_copies_every_file_when_the_request_is_aborted_after_the_commit()
    {
        await SaveDocumentAsync([1]);
        var version = await SaveVersionAsync();
        await _factory.Files.PutAsync($"boards/{_board.Id}/a", new MemoryStream([5]), "image/png", default);
        await _factory.Files.PutAsync($"boards/{_board.Id}/b", new MemoryStream([6]), "image/png", default);
        using var owner = As("owner");

        await FileWorkStore.AbortWhenFileWorkStartsAsync(_factory,
            owner.DefaultRequestHeaders.Authorization!,
            HttpMethod.Post,
            Url($"/{version.Id}/copy"));

        var copy = await Query(db => db.Boards.SingleAsync(b => b.Id != _board.Id));
        _factory.Files.Keys.Where(k => k.StartsWith($"boards/{copy.Id}/", StringComparison.Ordinal))
            .ShouldBe([$"boards/{copy.Id}/a", $"boards/{copy.Id}/b"], ignoreOrder: true);
    }

    [Test]
    public async Task Open_as_new_board_answers_500_when_the_store_fails_to_copy()
    {
        await SaveDocumentAsync([1]);
        var version = await SaveVersionAsync();
        await using var server = FileWorkStore.Failing(_factory);
        using var client = server.CreateClient();
        using var owner = As("owner");
        client.DefaultRequestHeaders.Authorization = owner.DefaultRequestHeaders.Authorization;

        // The version is read before the commit; the failing store has the factory's objects for that.
        var response = await client.PostAsync(Url($"/{version.Id}/copy"), null);

        response.StatusCode.ShouldBe(HttpStatusCode.InternalServerError);
    }

    [Test]
    public async Task Open_as_new_board_names_an_automatic_version_by_its_time()
    {
        await SaveDocumentAsync([1]);
        _time.Advance(TimeSpan.FromHours(2));
        await SaveDocumentAsync([2], version: 1);
        var automatic = (await ListAsync()).Single(s => s.Kind == "Auto");
        using var owner = As("owner");

        var copy = (await (await owner.PostAsync(Url($"/{automatic.Id}/copy"), null)).Content
            .ReadFromJsonAsync<BoardDto>())!;

        copy.Name.ShouldBe($"Retro ({automatic.CreatedAt.UtcDateTime:yyyy-MM-dd HH:mm} UTC)");
    }

    [Test]
    public void The_name_of_a_copy_is_cut_to_fit_the_limit_of_a_board_name()
    {
        var snapshot = new BoardSnapshot { Name = new string('v', 100) };

        var name = BoardSnapshotEndpoints.CopyName(new string('b', Board.MaxNameLength), snapshot);

        name.Length.ShouldBeLessThanOrEqualTo(Board.MaxNameLength);
        name.ShouldEndWith($" ({new string('v', 60)})");
    }

    [Test]
    public async Task Open_as_new_board_needs_a_role_on_the_board()
    {
        await SaveDocumentAsync([1]);
        var version = await SaveVersionAsync();

        using (var stranger = As("stranger"))
            (await stranger.PostAsync(Url($"/{version.Id}/copy"), null)).StatusCode.ShouldBe(
                HttpStatusCode.NotFound);
        using (var owner = As("owner"))
            (await owner.PostAsync(Url($"/{Guid.NewGuid()}/copy"), null)).StatusCode.ShouldBe(
                HttpStatusCode.NotFound);

        (await Query(db => db.Boards.CountAsync())).ShouldBe(1);
    }

    [Test]
    public async Task The_realtime_service_reads_a_version_with_its_service_token_only()
    {
        await SaveDocumentAsync([4, 5, 6]);
        var version = await SaveVersionAsync();
        var path = $"/internal/boards/{_board.Id}/snapshots/{version.Id}/document";

        using (var realtime = _factory.CreateInternalClient())
        {
            var response = await realtime.GetAsync(path);
            response.StatusCode.ShouldBe(HttpStatusCode.OK);
            (await response.Content.ReadAsByteArrayAsync()).ShouldBe([4, 5, 6]);
            (await realtime.GetAsync($"/internal/boards/{_board.Id}/snapshots/{Guid.NewGuid()}/document"))
                .StatusCode.ShouldBe(HttpStatusCode.NotFound);
        }

        using (var anonymous = _factory.CreateClient())
            (await anonymous.GetAsync(path)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        using (var person = As("owner"))
            (await person.GetAsync(path)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    private sealed class MutableTime(DateTimeOffset now) : TimeProvider
    {
        private DateTimeOffset _now = now;

        public void Advance(TimeSpan by) => _now += by;

        public override DateTimeOffset GetUtcNow() => _now;
    }

    private sealed class FailingFileStore : IFileStore
    {
        public Task EnsureReadyAsync(CancellationToken cancellationToken) => Task.CompletedTask;

        public Task CheckAsync(CancellationToken cancellationToken) => Task.CompletedTask;

        public Task PutAsync(string key, Stream content, string contentType, CancellationToken cancellationToken) =>
            throw new HttpRequestException("The store is down.");

        public Task<StoredFile?> GetAsync(string key, CancellationToken cancellationToken) =>
            throw new HttpRequestException("The store is down.");

        public Task<bool> ExistsAsync(string key, CancellationToken cancellationToken) => Task.FromResult(false);
        public Task<int> CountAsync(string prefix, CancellationToken cancellationToken) => Task.FromResult(0);

        public Task<IReadOnlyList<string>> ListAsync(string prefix, CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<string>>([]);

        public Task<IReadOnlyList<StoredObject>> ListObjectsAsync(string prefix, CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<StoredObject>>([]);

        public Task DeleteAsync(string key, CancellationToken cancellationToken) => Task.CompletedTask;
        public Task DeletePrefixAsync(string prefix, CancellationToken cancellationToken) => Task.CompletedTask;

        public Task CopyPrefixAsync(string sourcePrefix, string targetPrefix, CancellationToken cancellationToken) =>
            Task.CompletedTask;
    }

    private static class BoardDocumentEndpointsHeaders
    {
        public const string SaveReason = Api.Endpoints.BoardDocumentEndpoints.SaveReasonHeader;
        public const string ElementCount = Api.Endpoints.BoardDocumentEndpoints.ElementCountHeader;
    }

    private async Task<IReadOnlyList<Guid>> ReportFilesAsync(long version)
    {
        using var realtime = _factory.CreateInternalClient();
        var response = await realtime.PutAsJsonAsync($"/internal/boards/{_board.Id}/file-references",
            new { version, fileIds = Array.Empty<string>() });
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        return (await response.Content.ReadFromJsonAsync<FileReferencesResponse>())!.SnapshotsWithoutFileList;
    }

    private async Task<HttpStatusCode> StoreFilesAsync(Guid snapshotId, params string?[] fileIds)
    {
        using var realtime = _factory.CreateInternalClient();
        var response = await realtime.PutAsJsonAsync(
            $"/internal/boards/{_board.Id}/snapshots/{snapshotId}/file-references",
            new { fileIds });
        return response.StatusCode;
    }

    private Task<List<string>?> FilesOfAsync(Guid snapshotId) =>
        Query(db => db.BoardSnapshots.Where(s => s.Id == snapshotId).Select(s => s.FileIds).SingleAsync());

    private async Task<Guid[]> AddVersionsAsync(int count)
    {
        var ids = Enumerable.Range(0, count).Select(_ => Guid.CreateVersion7()).ToArray();
        await InDb(db =>
        {
            db.AddRange(ids.Select(id => new BoardSnapshot
            {
                Id = id,
                BoardId = _board.Id,
                Kind = SnapshotKind.Auto,
                CreatedAt = Start
            }));
            return Task.CompletedTask;
        });
        return ids;
    }

    [Test]
    public async Task A_report_names_the_versions_whose_list_of_files_is_unknown_until_it_is_stored()
    {
        (await SaveDocumentAsync([1])).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        var withImages = (await SaveVersionAsync()).Id;
        var without = (await SaveVersionAsync()).Id;
        (await FilesOfAsync(withImages)).ShouldBeNull();
        (await ReportFilesAsync(1)).ShouldBe([withImages, without], ignoreOrder: true);

        (await StoreFilesAsync(withImages, "file-aaaa", "file-bbbb", "file-aaaa")).ShouldBe(HttpStatusCode.NoContent);
        (await StoreFilesAsync(without)).ShouldBe(HttpStatusCode.NoContent);

        (await FilesOfAsync(withImages)).ShouldBe(["file-aaaa", "file-bbbb"]);
        (await FilesOfAsync(without)).ShouldNotBeNull().ShouldBeEmpty();
        (await ReportFilesAsync(2)).ShouldBeEmpty();
    }

    [Test]
    public async Task A_report_names_at_most_five_versions_and_in_turn_all_of_them()
    {
        var ids = await AddVersionsAsync(12);

        var named = new HashSet<Guid>();
        for (var version = 1; version <= ids.Length; version++)
        {
            var answer = await ReportFilesAsync(version);
            answer.Distinct().Count().ShouldBe(5);
            named.UnionWith(answer);
        }

        named.ShouldBe(ids, ignoreOrder: true);
    }

    [Test]
    public async Task A_list_that_is_known_stays()
    {
        var id = (await AddVersionsAsync(1))[0];
        await StoreFilesAsync(id, "file-aaaa");

        (await StoreFilesAsync(id)).ShouldBe(HttpStatusCode.NoContent);

        (await FilesOfAsync(id)).ShouldBe(["file-aaaa"]);
    }

    [Test]
    public async Task The_list_of_a_deleted_version_or_of_another_boards_one_is_404()
    {
        (await SaveDocumentAsync([1])).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        var id = (await SaveVersionAsync()).Id;
        using var owner = As("owner");
        (await owner.DeleteAsync(Url($"/{id}"))).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await StoreFilesAsync(id, "file-aaaa")).ShouldBe(HttpStatusCode.NotFound);

        var other = (await AddVersionsAsync(1))[0];
        using var realtime = _factory.CreateInternalClient();
        (await realtime.PutAsJsonAsync($"/internal/boards/{Guid.NewGuid()}/snapshots/{other}/file-references",
            new { fileIds = Array.Empty<string>() })).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Test]
    public async Task A_bad_list_is_400_and_the_version_stays_unknown()
    {
        var id = (await AddVersionsAsync(1))[0];

        (await StoreFilesAsync(id, "file-aaaa", null)).ShouldBe(HttpStatusCode.BadRequest);
        using var realtime = _factory.CreateInternalClient();
        (await realtime.PutAsJsonAsync($"/internal/boards/{_board.Id}/snapshots/{id}/file-references", new { }))
            .StatusCode.ShouldBe(HttpStatusCode.BadRequest);

        (await FilesOfAsync(id)).ShouldBeNull();
    }

    [Test]
    public async Task The_list_of_a_version_needs_the_realtime_services_token()
    {
        var id = (await AddVersionsAsync(1))[0];
        using var owner = As("owner");

        (await owner.PutAsJsonAsync($"/internal/boards/{_board.Id}/snapshots/{id}/file-references",
            new { fileIds = Array.Empty<string>() })).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);

        (await FilesOfAsync(id)).ShouldBeNull();
    }
}
