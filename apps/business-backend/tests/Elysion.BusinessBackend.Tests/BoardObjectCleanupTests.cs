using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Entities;
using Elysion.BusinessBackend.Api.Files;
using Elysion.BusinessBackend.Api.Snapshots;

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

using NSubstitute;
using NSubstitute.ExceptionExtensions;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

/// <summary>
/// One run of the nightly removal of the files and thumbnails without a board (#1102) on a database and the in-memory
/// store. Which objects are chosen is in <c>BoardObjectOrphansTests</c>.
/// </summary>
[Category("IntegrationTest")]
public class BoardObjectCleanupTests
{
    private static readonly DateTimeOffset Start = new(2026, 12, 27, 3, 0, 0, TimeSpan.Zero);

    private readonly TimeProvider _time = Substitute.For<TimeProvider>();
    private SqliteDatabase _database = null!;
    private InMemoryFileStore _files = null!;
    private RecordingLogger _log = null!;

    [SetUp]
    public void SetUp()
    {
        _time.GetUtcNow().Returns(Start);
        _database = new SqliteDatabase();
        _files = new InMemoryFileStore(_time);
        _log = new RecordingLogger();
    }

    [TearDown]
    public void TearDown() => _database.Dispose();

    private async Task<int> RunAsync(IFileStore? store = null, IBoardRepository? boards = null)
    {
        await using var db = _database.NewContext();
        await using var services = new ServiceCollection()
            .AddSingleton(store ?? _files)
            .AddSingleton(boards ?? new BoardRepository(db))
            .BuildServiceProvider();
        using var service =
            new SnapshotCleanupService(services.GetRequiredService<IServiceScopeFactory>(), _time, _log);
        return await service.RemoveBoardOrphansAsync(CancellationToken.None);
    }

    private async Task AddBoardAsync(Guid id)
    {
        await using var db = _database.NewContext();
        db.Boards.Add(Board.Create(id, "Images", Start));
        await db.SaveChangesAsync();
    }

    /// <summary>A file and the thumbnail of a board, written now; returns their keys.</summary>
    private async Task<string[]> StoreAsync(Guid boardId)
    {
        string[] keys = [FileTypes.Prefix(boardId) + "0123456789abcdef", FileTypes.ThumbnailKey(boardId)];
        foreach (var key in keys)
        {
            await _files.PutAsync(key, new MemoryStream([1]), FileTypes.Png, CancellationToken.None);
        }

        return keys;
    }

    [Test]
    public async Task Removes_the_old_objects_without_a_board_and_logs_how_many()
    {
        var board = Guid.CreateVersion7();
        await AddBoardAsync(board);
        var kept = await StoreAsync(board);
        await StoreAsync(Guid.CreateVersion7());
        _time.GetUtcNow().Returns(Start.AddHours(25));
        var young = await StoreAsync(Guid.CreateVersion7());

        (await RunAsync()).ShouldBe(2);

        _files.Keys.ShouldBe([.. kept, .. young], ignoreOrder: true);
        _log.Messages.ShouldBe(["Removed 2 files and thumbnails of boards that no longer exist."]);
    }

    [Test]
    public async Task A_board_that_is_created_after_the_objects_were_listed_keeps_them()
    {
        var board = Guid.CreateVersion7();
        var kept = await StoreAsync(board);
        _time.GetUtcNow().Returns(Start.AddHours(25));
        var store = Substitute.For<IFileStore>();
        store.ListObjectsAsync(FileTypes.BoardsPrefix, Arg.Any<CancellationToken>())
            .Returns(_ => _files.ListObjectsAsync(FileTypes.BoardsPrefix, CancellationToken.None));
        store.ListObjectsAsync(FileTypes.ThumbnailsPrefix, Arg.Any<CancellationToken>())
            .Returns(async _ =>
            {
                var listed = await _files.ListObjectsAsync(FileTypes.ThumbnailsPrefix, CancellationToken.None);
                await AddBoardAsync(board);
                return listed;
            });
        store.DeleteAsync(Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(call => _files.DeleteAsync(call.Arg<string>(), CancellationToken.None));

        (await RunAsync(store)).ShouldBe(0);

        _files.Keys.ShouldBe(kept, ignoreOrder: true);
    }

    [Test]
    public async Task Deletes_nothing_when_the_boards_cannot_be_read()
    {
        var kept = await StoreAsync(Guid.CreateVersion7());
        _time.GetUtcNow().Returns(Start.AddHours(25));
        var boards = Substitute.For<IBoardRepository>();
        boards.AllIdsAsync(Arg.Any<CancellationToken>()).ThrowsAsync(new TimeoutException("The database is down."));

        await Should.ThrowAsync<TimeoutException>(() => RunAsync(boards: boards));

        _files.Keys.ShouldBe(kept, ignoreOrder: true);
    }

    [Test]
    public async Task Logs_what_it_removed_before_a_delete_failed()
    {
        await StoreAsync(Guid.CreateVersion7());
        _time.GetUtcNow().Returns(Start.AddHours(25));
        var store = Substitute.For<IFileStore>();
        store.ListObjectsAsync(Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(call => _files.ListObjectsAsync(call.Arg<string>(), CancellationToken.None));
        store.DeleteAsync(Arg.Is<string>(key => key.StartsWith("thumbnails/")), Arg.Any<CancellationToken>())
            .ThrowsAsync(new HttpRequestException("The store is down."));

        await Should.ThrowAsync<HttpRequestException>(() => RunAsync(store));

        _log.Messages.ShouldBe(["Removed 1 files and thumbnails of boards that no longer exist."]);
    }

    private sealed class RecordingLogger : ILogger<SnapshotCleanupService>
    {
        public List<string> Messages { get; } = [];

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel,
            EventId eventId,
            TState state,
            Exception? exception,
            Func<TState, Exception?, string> formatter) =>
            Messages.Add(formatter(state, exception));
    }
}
