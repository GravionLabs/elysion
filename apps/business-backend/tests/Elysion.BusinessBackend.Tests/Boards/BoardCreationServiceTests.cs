using System.Text.Json;

using Elysion.BusinessBackend.Api.Audit;
using Elysion.BusinessBackend.Api.Boards;
using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Elements;
using Elysion.BusinessBackend.Api.Entities;
using Elysion.BusinessBackend.Api.Identity;
using Elysion.BusinessBackend.Api.Quotas;
using Elysion.BusinessBackend.Api.Webhooks;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

using NSubstitute;

using Shouldly;

namespace Elysion.BusinessBackend.Tests.Boards;

/// <summary>Making a board from a template (#1386): the order, the rights, a failure and the way back.</summary>
public class BoardCreationServiceTests
{
    private static readonly DateTimeOffset Now = new(2027, 1, 2, 12, 0, 0, TimeSpan.Zero);
    private static readonly CancellationToken Ct = CancellationToken.None;

    private SqliteDatabase _database = null!;
    private User _ada = null!;
    private User _bea = null!;
    private Board _other = null!;
    private Room _room = null!;
    private Template _template = null!;
    private Writer _writer = null!;
    private Logger _logger = null!;

    [SetUp]
    public async Task SetUp()
    {
        _database = new SqliteDatabase();
        _writer = new Writer(_database);
        _logger = new Logger();
        _ada = User.Create(Guid.CreateVersion7(), "ada", "Ada", "ada@example.com", Now);
        _bea = User.Create(Guid.CreateVersion7(), "bea", "Bea", "bea@example.com", Now);
        _other = Board.Create(Guid.CreateVersion7(), "Other", Now, _ada.Id);
        _room = Room.Create(Guid.CreateVersion7(), "Team", Now, _bea.Id);
        _template = TemplateOf(_ada,
            """{"id":"f1","type":"frame"}""",
            ""","elysionAgenda":[{"id":"i1","title":"Collect","durationMin":5,"frameId":"f1"}]""");
        await using var db = _database.NewContext();
        db.AddRange(_ada, _bea, _other, _room, _template);
        // An instance-wide webhook: it hears of every new board.
        db.Add(new WebhookEndpoint
        {
            Id = Guid.CreateVersion7(),
            Url = "https://hooks.example.com",
            Events = WebhookEventTypes.BoardCreated,
            Secret = "test",
            CreatedAt = Now,
        });
        await db.SaveChangesAsync();
    }

    [TearDown]
    public void TearDown() => _database.Dispose();

    private static Template TemplateOf(User owner, string elements, string more = "") =>
        Template.Create(Guid.CreateVersion7(),
            "Mine",
            "",
            $$"""{"type":"excalidraw","elements":[{{elements}}]{{more}}}""",
            isBuiltIn: false,
            Now,
            owner.Id);

    private async Task AddAsync(object entity)
    {
        await using var db = _database.NewContext();
        db.Add(entity);
        await db.SaveChangesAsync();
    }

    private async Task<BoardCreationResult> CreateAsync(Guid? templateId = null,
        Guid? roomId = null,
        string? language = null,
        int maxBoards = 10,
        CancellationToken cancellationToken = default)
    {
        await using var db = _database.NewContext();
        var user = Substitute.For<ICurrentUser>();
        user.Id.Returns(_ada.Id);
        var service = new BoardCreationService(new BoardRepository(db),
            new BoardDocumentRepository(db),
            new TemplateRepository(db),
            new RoomRepository(db),
            _writer,
            TestAudit.Webhooks(db, _ada.Id),
            TestAudit.For(db, _ada.Id),
            db,
            user,
            Options.Create(new QuotaOptions { MaxBoards = maxBoards }),
            TimeProvider.System,
            _logger);
        return await service.CreateAsync("Retro", templateId, language, roomId, cancellationToken);
    }

    /// <summary>The database has what it had before: no board but the other one, no content, nothing told to anybody.</summary>
    private async Task ShouldHaveLeftNothingAsync()
    {
        await using var db = _database.NewContext();
        (await db.Boards.Select(b => b.Id).ToListAsync()).ShouldBe([_other.Id]);
        (await db.BoardDocuments.CountAsync()).ShouldBe(0);
        (await db.WebhookDeliveries.CountAsync()).ShouldBe(0);
        (await db.AuditEntries.CountAsync()).ShouldBe(0);
    }

    [Test]
    public async Task The_content_is_written_before_the_board_is_in_the_room_and_told_of()
    {
        await AddAsync(RoomMembership.Create(_room.Id, _ada.Id, BoardRole.Editor, Now));
        var during = (Room: (Guid?)Guid.Empty, Events: -1);
        _writer.OnWrite = async (db, id) =>
            during = ((await db.Boards.SingleAsync(b => b.Id == id)).RoomId, await db.WebhookDeliveries.CountAsync());

        var result = await CreateAsync(_template.Id, _room.Id);

        result.Status.ShouldBe(BoardCreationStatus.Created);
        during.ShouldBe(((Guid?)null, 0));
        var asked = _writer.Asked.ShouldHaveSingleItem();
        asked.BoardId.ShouldBe(result.Board!.Id);
        asked.Elements.ShouldBe("""[{"id":"f1","type":"frame"}]""");
        asked.Agenda.ShouldNotBeNull().ShouldContain("\"frameId\":\"f1\"");
        await using var db = _database.NewContext();
        var board = await db.Boards.Include(b => b.Memberships).SingleAsync(b => b.Id == result.Board.Id);
        board.RoomId.ShouldBe(_room.Id);
        board.Memberships.ShouldHaveSingleItem().Role.ShouldBe(BoardRole.Owner);
        (await db.WebhookDeliveries.SingleAsync()).BoardId.ShouldBe(board.Id);
        var entry = await db.AuditEntries.SingleAsync();
        entry.Action.ShouldBe(AuditActions.BoardMoved);
        entry.SubjectId.ShouldBe(board.Id);
    }

    [Test]
    public async Task Without_a_template_the_realtime_service_is_not_asked()
    {
        var result = await CreateAsync();

        result.Status.ShouldBe(BoardCreationStatus.Created);
        _writer.Asked.ShouldBeEmpty();
        await using var db = _database.NewContext();
        (await db.Boards.SingleAsync(b => b.Id == result.Board!.Id)).RoomId.ShouldBeNull();
        (await db.WebhookDeliveries.CountAsync()).ShouldBe(1);
    }

    [Test]
    public async Task A_built_in_template_comes_in_the_language()
    {
        var id = BuiltInTemplates.WelcomeId;

        await CreateAsync(id, language: "de");
        await CreateAsync(id);

        using var german = JsonDocument.Parse(_writer.Asked[0].Elements);
        using var english = JsonDocument.Parse(_writer.Asked[1].Elements);
        Texts(german).ShouldNotContain("Welcome to Elysion");
        Texts(english).ShouldContain("Welcome to Elysion");

        static List<string?> Texts(JsonDocument elements) =>
            elements.RootElement.EnumerateArray()
                .Where(e => e.GetProperty("type").GetString() == "text")
                .Select(e => e.GetProperty("text").GetString())
                .ToList();
    }

    [Test]
    public async Task An_unknown_template_or_one_of_somebody_else_is_not_found()
    {
        var foreign = TemplateOf(_bea, "");
        await AddAsync(foreign);

        (await CreateAsync(Guid.CreateVersion7())).Status.ShouldBe(BoardCreationStatus.TemplateNotFound);
        (await CreateAsync(foreign.Id)).Status.ShouldBe(BoardCreationStatus.TemplateNotFound);
        // A removed built-in template (#1422), although its row of a release before #1365 is still there.
        var removed = Guid.Parse("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b01");
        await AddAsync(Template.Create(removed, "Retrospective", "", foreign.Scene, true, Now));
        (await CreateAsync(removed)).Status.ShouldBe(BoardCreationStatus.TemplateNotFound);

        await ShouldHaveLeftNothingAsync();
    }

    [Test]
    public async Task A_room_needs_the_right_to_put_boards_in_it_with_and_without_a_template()
    {
        (await CreateAsync(roomId: Guid.CreateVersion7())).Status.ShouldBe(BoardCreationStatus.RoomNotFound);
        (await CreateAsync(_template.Id, _room.Id)).Status.ShouldBe(BoardCreationStatus.RoomNotFound);

        await AddAsync(RoomMembership.Create(_room.Id, _ada.Id, BoardRole.Viewer, Now));
        (await CreateAsync(_template.Id, _room.Id)).Status.ShouldBe(BoardCreationStatus.RoomForbidden);
        (await CreateAsync(roomId: _room.Id)).Status.ShouldBe(BoardCreationStatus.RoomForbidden);

        _writer.Asked.ShouldBeEmpty();
        await ShouldHaveLeftNothingAsync();
    }

    [Test]
    public async Task A_template_with_an_image_and_a_reached_quota_make_no_board()
    {
        var picture = TemplateOf(_ada, """{"id":"p","type":"image","fileId":"f"}""");
        await AddAsync(picture);

        var unusable = await CreateAsync(picture.Id);
        unusable.Status.ShouldBe(BoardCreationStatus.TemplateUnusable);
        unusable.Detail.ShouldNotBeNull().ShouldContain("images");
        (await CreateAsync(_template.Id, maxBoards: 1)).Status.ShouldBe(BoardCreationStatus.QuotaReached);

        _writer.Asked.ShouldBeEmpty();
        await ShouldHaveLeftNothingAsync();
    }

    [TestCase(RealtimeElementWriteStatus.Unavailable, true, BoardCreationStatus.Unavailable)]
    [TestCase(RealtimeElementWriteStatus.Written, false, BoardCreationStatus.Unavailable)]
    [TestCase(RealtimeElementWriteStatus.Invalid, true, BoardCreationStatus.TemplateUnusable)]
    [TestCase(RealtimeElementWriteStatus.OverLimit, true, BoardCreationStatus.TemplateUnusable)]
    public async Task When_the_content_is_not_stored_the_board_and_what_was_stored_of_it_are_removed(
        RealtimeElementWriteStatus status,
        bool stored,
        BoardCreationStatus expected)
    {
        // The service may have stored the board although its answer got lost.
        _writer.OnWrite = async (db, id) =>
        {
            db.Add(new BoardDocument { BoardId = id.ToString(), State = [1], Version = 1, UpdatedAt = Now });
            await db.SaveChangesAsync();
        };
        _writer.Answer = new(status, Detail: "the reason", Stored: stored);

        var result = await CreateAsync(_template.Id);

        result.Status.ShouldBe(expected);
        result.Detail.ShouldBe(expected == BoardCreationStatus.TemplateUnusable ? "the reason" : null);
        _writer.Asked.Count.ShouldBe(1);
        await ShouldHaveLeftNothingAsync();
    }

    [Test]
    public async Task A_caller_who_hangs_up_during_the_write_leaves_no_board()
    {
        using var caller = new CancellationTokenSource();
        _writer.OnWrite = (_, _) =>
        {
            caller.Cancel();
            caller.Token.ThrowIfCancellationRequested();
            return Task.CompletedTask;
        };

        await Should.ThrowAsync<OperationCanceledException>(() =>
            CreateAsync(_template.Id, cancellationToken: caller.Token));

        await ShouldHaveLeftNothingAsync();
    }

    [Test]
    public async Task When_the_room_is_gone_after_the_write_the_board_is_removed()
    {
        await AddAsync(RoomMembership.Create(_room.Id, _ada.Id, BoardRole.Editor, Now));
        _writer.OnWrite = (db, _) => db.Rooms.ExecuteDeleteAsync();

        (await CreateAsync(_template.Id, _room.Id)).Status.ShouldBe(BoardCreationStatus.Unavailable);

        await ShouldHaveLeftNothingAsync();
    }

    [Test]
    public async Task A_board_that_cannot_be_removed_again_is_logged_with_its_id()
    {
        _writer.Answer = new(RealtimeElementWriteStatus.Unavailable);
        _database.Interceptors.Add(new BeforeDeleteCommit<Board>(() => throw new InvalidOperationException("down")));

        (await CreateAsync(_template.Id)).Status.ShouldBe(BoardCreationStatus.Unavailable);

        var (level, message) = _logger.Lines.ShouldHaveSingleItem();
        level.ShouldBe(LogLevel.Error);
        message.ShouldContain(_writer.Asked.Single().BoardId.ToString());
    }

    /// <summary>The realtime service: <see cref="OnWrite"/> is what happens meanwhile, on a connection of its own.</summary>
    private sealed class Writer(SqliteDatabase database) : IRealtimeElementWriter
    {
        public List<(Guid BoardId, string Elements, string? Agenda)> Asked { get; } = [];

        public Func<ElysionDbContext, Guid, Task>? OnWrite { get; set; }

        public RealtimeElementWriteResult Answer { get; set; } = new(RealtimeElementWriteStatus.Written, 1);

        public async Task<RealtimeElementWriteResult> WriteAsync(Guid boardId,
            string mode,
            JsonElement elements,
            JsonElement? agenda,
            CancellationToken cancellationToken)
        {
            Asked.Add((boardId, elements.GetRawText(), agenda?.GetRawText()));
            if (OnWrite is not null)
            {
                await using var db = database.NewContext();
                await OnWrite(db, boardId);
            }

            return Answer;
        }
    }

    private sealed class Logger : ILogger<BoardCreationService>
    {
        public List<(LogLevel Level, string Message)> Lines { get; } = [];

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel,
            EventId eventId,
            TState state,
            Exception? exception,
            Func<TState, Exception?, string> formatter) =>
            Lines.Add((logLevel, formatter(state, exception)));
    }
}
