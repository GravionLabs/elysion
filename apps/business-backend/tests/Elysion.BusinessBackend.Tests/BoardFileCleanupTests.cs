using System.Net;
using System.Net.Http.Json;

using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Entities;
using Elysion.BusinessBackend.Api.Files;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

/// <summary>The nightly removal of unused files (ADR 0039), one condition per test.</summary>
public class BoardFileCleanupTests
{
    private const string Unused = "file-id-unused";
    private const string Other = "file-id-other";

    private static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4];
    private static readonly DateTimeOffset Start = new(2026, 12, 27, 12, 0, 0, TimeSpan.Zero);

    private readonly MutableTime _time = new(Start);
    private SqliteDatabase _database = null!;
    private ApiFactory _factory = null!;
    private HttpClient _client = null!;

    [SetUp]
    public void SetUp()
    {
        _time.Now = Start;
        _database = new SqliteDatabase(concurrent: true);
        _factory = new ApiFactory(_time) { Sqlite = _database };
        _client = _factory.CreateAuthenticatedClient();
    }

    [TearDown]
    public void TearDown()
    {
        _client.Dispose();
        _factory.Dispose();
        _database.Dispose();
    }

    private async Task<Guid> CreateBoardAsync()
    {
        var response = await _client.PostAsJsonAsync("/boards", new CreateBoardRequest("Images"));
        return (await response.Content.ReadFromJsonAsync<BoardDto>())!.Id;
    }

    private static async Task<HttpStatusCode> UploadAsync(HttpClient client, Guid boardId, string fileId)
    {
        var content = new ByteArrayContent(Png);
        content.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue(FileTypes.Png);
        return (await client.PutAsync($"/boards/{boardId}/files/{fileId}", content)).StatusCode;
    }

    /// <summary>The document of the board as it is after the save that gave it <paramref name="version"/>.</summary>
    private async Task SaveDocumentAsync(Guid boardId, long version)
    {
        await using var db = _database.NewContext();
        var id = boardId.ToString();
        var document = await db.BoardDocuments.SingleOrDefaultAsync(d => d.BoardId == id);
        if (document is null)
        {
            document = new BoardDocument { BoardId = id, State = [1, 2, 3] };
            db.BoardDocuments.Add(document);
        }

        document.Version = version;
        await db.SaveChangesAsync();
    }

    /// <summary>A save and its report, as the realtime service sends them.</summary>
    private async Task<FileReferencesResponse> SaveAndReportAsync(Guid boardId,
        long version,
        string[] used,
        string[]? listed)
    {
        await SaveDocumentAsync(boardId, version);
        return await ReportAsync(boardId, version, used, listed);
    }

    private async Task<FileReferencesResponse> ReportAsync(Guid boardId, long version, string[] used, string[]? listed)
    {
        using var realtime = _factory.CreateInternalClient();
        var response = await realtime.PutAsJsonAsync($"/internal/boards/{boardId}/file-references",
            new FileReferencesRequest(version, used, listed));
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        return (await response.Content.ReadFromJsonAsync<FileReferencesResponse>())!;
    }

    /// <summary>A board with one stored file that the last report neither names nor lists, unused since <see cref="Start"/>.</summary>
    private async Task<Guid> BoardWithUnusedFileAsync(string fileId = Unused)
    {
        var board = await CreateBoardAsync();
        (await UploadAsync(_client, board, fileId)).ShouldBe(HttpStatusCode.NoContent);
        await SaveAndReportAsync(board, 1, [], []);
        return board;
    }

    private async Task AddVersionAsync(Guid boardId, List<string>? fileIds)
    {
        await using var db = _database.NewContext();
        db.BoardSnapshots.Add(new BoardSnapshot
        {
            Id = Guid.CreateVersion7(),
            BoardId = boardId,
            CreatedAt = Start,
            FileIds = fileIds,
        });
        await db.SaveChangesAsync();
    }

    private Task<int> RunAsync(IServiceProvider? services = null) =>
        (services ?? _factory.Services).GetServices<IHostedService>()
        .OfType<BoardFileCleanupService>()
        .Single()
        .RemoveUnusedAsync(CancellationToken.None);

    private bool Stored(Guid boardId, string fileId = Unused) =>
        _factory.Files.Keys.Contains(FileTypes.Prefix(boardId) + fileId);

    private async Task<bool> HasRowAsync(Guid boardId, string fileId = Unused)
    {
        await using var db = _database.NewContext();
        return await db.BoardFiles.AnyAsync(f => f.BoardId == boardId && f.FileId == fileId);
    }

    [Test]
    public async Task A_file_that_meets_every_condition_is_deleted_after_30_days()
    {
        var board = await BoardWithUnusedFileAsync();
        _time.Now = Start.AddDays(30);

        (await RunAsync()).ShouldBe(1);

        Stored(board).ShouldBeFalse();
        (await HasRowAsync(board)).ShouldBeFalse();
    }

    [Test]
    public async Task A_file_unused_for_less_than_30_days_is_kept()
    {
        var board = await BoardWithUnusedFileAsync();
        _time.Now = Start.AddDays(30).AddSeconds(-1);

        (await RunAsync()).ShouldBe(0);

        Stored(board).ShouldBeTrue();
    }

    [Test]
    public async Task A_file_that_the_last_report_names_is_kept()
    {
        var board = await BoardWithUnusedFileAsync();
        await SaveAndReportAsync(board, 2, [Unused], []);
        _time.Now = Start.AddDays(31);

        (await RunAsync()).ShouldBe(0);

        Stored(board).ShouldBeTrue();
    }

    [Test]
    public async Task A_file_that_the_files_map_lists_is_kept_and_its_entry_is_named_after_30_days()
    {
        var board = await BoardWithUnusedFileAsync();
        (await SaveAndReportAsync(board, 2, [], [Unused])).RemovableFileIds.ShouldBeEmpty();
        _time.Now = Start.AddDays(31);

        (await SaveAndReportAsync(board, 3, [], [Unused])).RemovableFileIds.ShouldBe([Unused]);
        (await RunAsync()).ShouldBe(0);
        Stored(board).ShouldBeTrue();

        await SaveAndReportAsync(board, 4, [], []);
        (await RunAsync()).ShouldBe(1);
    }

    [Test]
    public async Task A_file_that_a_kept_version_refers_to_is_kept_however_long_it_is_unused()
    {
        var board = await BoardWithUnusedFileAsync();
        await AddVersionAsync(board, [Unused]);
        _time.Now = Start.AddDays(3650);

        (await SaveAndReportAsync(board, 2, [], [Unused])).RemovableFileIds.ShouldBeEmpty();
        await SaveAndReportAsync(board, 3, [], []);
        (await RunAsync()).ShouldBe(0);

        Stored(board).ShouldBeTrue();
    }

    [Test]
    public async Task While_the_list_of_a_version_is_unknown_no_file_of_the_board_is_deleted()
    {
        var board = await BoardWithUnusedFileAsync();
        await AddVersionAsync(board, []);
        await AddVersionAsync(board, null);
        _time.Now = Start.AddDays(31);

        (await SaveAndReportAsync(board, 2, [], [Unused])).RemovableFileIds.ShouldBeEmpty();
        await SaveAndReportAsync(board, 3, [], []);
        (await RunAsync()).ShouldBe(0);

        Stored(board).ShouldBeTrue();
    }

    [Test]
    public async Task A_report_that_does_not_list_the_files_map_deletes_nothing_until_the_same_version_lists_it()
    {
        var board = await BoardWithUnusedFileAsync();
        await SaveAndReportAsync(board, 2, [], null);
        _time.Now = Start.AddDays(31);

        (await RunAsync()).ShouldBe(0);
        Stored(board).ShouldBeTrue();

        await SaveAndReportAsync(board, 2, [], []);
        (await RunAsync()).ShouldBe(1);
    }

    [Test]
    public async Task A_board_without_a_report_keeps_its_files()
    {
        var board = await CreateBoardAsync();
        await UploadAsync(_client, board, Unused);
        _time.Now = Start.AddDays(31);

        (await RunAsync()).ShouldBe(0);

        Stored(board).ShouldBeTrue();
    }

    [Test]
    public async Task While_the_report_of_the_last_save_is_missing_no_file_of_the_board_is_deleted()
    {
        var board = await BoardWithUnusedFileAsync();
        await SaveDocumentAsync(board, 2);
        _time.Now = Start.AddDays(31);

        (await RunAsync()).ShouldBe(0);
        Stored(board).ShouldBeTrue();

        await ReportAsync(board, 2, [], []);
        (await RunAsync()).ShouldBe(1);
    }

    [Test]
    public async Task A_save_after_the_job_picked_the_files_keeps_those_that_are_left()
    {
        var board = await CreateBoardAsync();
        await UploadAsync(_client, board, Unused);
        await UploadAsync(_client, board, Other);
        await SaveAndReportAsync(board, 1, [], []);
        _time.Now = Start.AddDays(31);
        await using var scope = _factory.Services.CreateAsyncScope();
        var files = scope.ServiceProvider.GetRequiredService<IBoardFileRepository>();
        var cutoff = Start.AddDays(1);
        (await files.FindExpiredAsync(board, cutoff, CancellationToken.None)).Unlisted.ShouldBe([Other, Unused]);

        await SaveDocumentAsync(board, 2);

        (await files.RemoveExpiredAsync(board, Unused, cutoff, CancellationToken.None)).ShouldBeFalse();
        (await HasRowAsync(board)).ShouldBeTrue();
    }

    [Test]
    public async Task A_board_that_fails_does_not_stop_the_others_and_is_repeated_by_the_next_run()
    {
        var failing = await BoardWithUnusedFileAsync();
        var other = await BoardWithUnusedFileAsync(Other);
        _time.Now = Start.AddDays(31);
        await using var server = FileWorkStore.BeforeDelete(_factory,
            key => key.EndsWith(Unused, StringComparison.Ordinal)
                ? throw new HttpRequestException("The store is down.")
                : Task.CompletedTask);

        (await RunAsync(server.Services)).ShouldBe(1);

        Stored(failing).ShouldBeTrue();
        (await HasRowAsync(failing)).ShouldBeTrue();
        Stored(other, Other).ShouldBeFalse();
        (await RunAsync()).ShouldBe(1);
        Stored(failing).ShouldBeFalse();
    }

    [Test]
    public async Task An_upload_while_the_file_is_deleted_waits_and_stores_it_again()
    {
        var board = await BoardWithUnusedFileAsync();
        _time.Now = Start.AddDays(31);
        // The person's last visit is written now, so that the upload does not wait for that write instead.
        (await _client.GetAsync("/boards")).StatusCode.ShouldBe(HttpStatusCode.OK);
        Task<HttpStatusCode>? upload = null;
        var uploadWaited = false;
        HttpClient? client = null;
        await using var server = FileWorkStore.BeforeDelete(_factory,
            async _ =>
            {
                upload = Task.Run(() => UploadAsync(client!, board, Unused));
                uploadWaited = await Task.WhenAny(upload, Task.Delay(TimeSpan.FromSeconds(1))) != upload;
            });
        client = server.CreateClient();
        client.DefaultRequestHeaders.Authorization = _client.DefaultRequestHeaders.Authorization;

        (await RunAsync(server.Services)).ShouldBe(1);
        (await upload!).ShouldBe(HttpStatusCode.NoContent);

        uploadWaited.ShouldBeTrue();
        Stored(board).ShouldBeTrue();
        (await HasRowAsync(board)).ShouldBeTrue();
        client.Dispose();
    }

    [Test]
    public async Task An_image_inserted_again_after_its_file_was_deleted_is_stored_again()
    {
        var board = await BoardWithUnusedFileAsync();
        _time.Now = Start.AddDays(31);
        await RunAsync();

        (await UploadAsync(_client, board, Unused)).ShouldBe(HttpStatusCode.NoContent);

        Stored(board).ShouldBeTrue();
        (await _client.GetAsync($"/boards/{board}/files/{Unused}")).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Test]
    public async Task A_row_without_an_object_does_not_count_when_the_upload_is_refused()
    {
        var board = await BoardWithUnusedFileAsync();
        await _factory.Files.DeleteAsync(FileTypes.Prefix(board) + Unused, CancellationToken.None);
        for (var i = 0; i < ApiFactory.MaxFilesPerBoard; i++)
        {
            await UploadAsync(_client, board, $"file-id-{i:D4}");
        }

        (await UploadAsync(_client, board, Unused)).ShouldBe(HttpStatusCode.Conflict);

        (await HasRowAsync(board)).ShouldBeFalse();
    }

    [Test]
    public async Task A_board_opened_from_a_version_that_lists_a_deleted_file_is_told_to_remove_the_entry()
    {
        var board = await BoardWithUnusedFileAsync();
        (await UploadAsync(_client, board, Other)).ShouldBe(HttpStatusCode.NoContent);
        var saved = await _client.PostAsJsonAsync($"/boards/{board}/snapshots", new { name = "Kickoff" });
        var version = (await saved.Content.ReadFromJsonAsync<SnapshotDto>())!;
        // The version's document lists both files, but no live element of it uses the deleted one.
        await using (var db = _database.NewContext())
        {
            (await db.BoardSnapshots.SingleAsync(s => s.Id == version.Id)).FileIds = [Other];
            await db.SaveChangesAsync();
        }

        await SaveAndReportAsync(board, 2, [Other], [Other]);
        _time.Now = Start.AddDays(31);
        (await RunAsync()).ShouldBe(1);
        var opened = await _client.PostAsync($"/boards/{board}/snapshots/{version.Id}/copy", null);
        var copy = (await opened.Content.ReadFromJsonAsync<BoardDto>())!.Id;

        (await SaveAndReportAsync(copy, 1, [Other], [Other, Unused])).RemovableFileIds.ShouldBe([Unused]);
        // Told again until the map no longer lists it, also while a version of the copy is unknown.
        await AddVersionAsync(copy, null);
        (await SaveAndReportAsync(copy, 2, [Other], [Other, Unused])).RemovableFileIds.ShouldBe([Unused]);
        (await SaveAndReportAsync(copy, 3, [Other], [Other])).RemovableFileIds.ShouldBeEmpty();
        Stored(copy, Other).ShouldBeTrue();
    }

    [Test]
    public void The_removal_runs_at_night()
    {
        BoardFileCleanupService.UntilNextRun(new DateTimeOffset(2026, 10, 5, 3, 0, 0, TimeSpan.Zero))
            .ShouldBe(TimeSpan.FromMinutes(53));
        BoardFileCleanupService.UntilNextRun(new DateTimeOffset(2026, 10, 5, 4, 53, 0, TimeSpan.Zero))
            .ShouldBe(TimeSpan.FromHours(23));
    }

    private sealed class MutableTime(DateTimeOffset now) : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = now;

        public override DateTimeOffset GetUtcNow() => Now;
    }
}
