using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Data.Repositories;

namespace Elysion.BusinessBackend.Api.Files;

/// <summary>
/// Once a night (ADR 0039): deletes the files that the canvas of their board has not used for
/// <see cref="UnusedRetention"/>, that no kept version refers to and that the <c>files</c> map no longer lists. Every instance may run it.
/// </summary>
public sealed partial class BoardFileCleanupService(
    IServiceScopeFactory scopes,
    TimeProvider time,
    ILogger<BoardFileCleanupService> logger) : BackgroundService
{
    /// <summary>As long as automatic versions are kept.</summary>
    public static readonly TimeSpan UnusedRetention = TimeSpan.FromDays(30);

    /// <summary>Night, UTC, after the cleanup of the snapshots: the versions that expired hold nothing back any more.</summary>
    private static readonly TimeSpan RunAt = new(3, 53, 0);

    private static readonly TimeSpan StoreTimeout = TimeSpan.FromSeconds(30);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await Task.Delay(UntilNextRun(time.GetUtcNow()), time, stoppingToken);
                await RemoveUnusedAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                return;
            }
            catch (Exception exception)
            {
                Failed(logger, exception);
            }
        }
    }

    /// <summary>The time from <paramref name="now"/> to the next run.</summary>
    public static TimeSpan UntilNextRun(DateTimeOffset now)
    {
        var next = new DateTimeOffset(now.UtcDateTime.Date, TimeSpan.Zero) + RunAt;
        return next > now ? next - now : next.AddDays(1) - now;
    }

    /// <summary>Removes the files that expired; returns how many went. A board that fails is logged and left for the next run.</summary>
    public async Task<int> RemoveUnusedAsync(CancellationToken cancellationToken)
    {
        var cutoff = time.GetUtcNow() - UnusedRetention;
        IReadOnlyList<Guid> boards;
        using (var scope = scopes.CreateScope())
        {
            boards = await scope.ServiceProvider.GetRequiredService<IBoardFileRepository>()
                .BoardsWithFilesUnusedSinceAsync(cutoff, cancellationToken);
        }

        var total = 0;
        foreach (var boardId in boards)
        {
            try
            {
                IReadOnlyList<string> expired;
                using (var scope = scopes.CreateScope())
                {
                    var files = scope.ServiceProvider.GetRequiredService<IBoardFileRepository>();
                    expired = (await files.FindExpiredAsync(boardId, cutoff, cancellationToken)).Unlisted;
                }

                foreach (var fileId in expired)
                {
                    if (await RemoveAsync(boardId, fileId, cutoff, cancellationToken))
                    {
                        total++;
                    }
                }
            }
            catch (Exception exception) when (!cancellationToken.IsCancellationRequested)
            {
                BoardFailed(logger, boardId, exception);
            }
        }

        Removed(logger, total);
        return total;
    }

    /// <summary>
    /// One file in one transaction: the row is removed first, which locks it against an upload of the same file until the
    /// object is gone. An object that cannot be deleted rolls the row back, for the next run.
    /// </summary>
    private async Task<bool> RemoveAsync(Guid boardId,
        string fileId,
        DateTimeOffset cutoff,
        CancellationToken cancellationToken)
    {
        using var scope = scopes.CreateScope();
        var files = scope.ServiceProvider.GetRequiredService<IBoardFileRepository>();
        var store = scope.ServiceProvider.GetRequiredService<IFileStore>();
        var unitOfWork = scope.ServiceProvider.GetRequiredService<IUnitOfWork>();
        return await unitOfWork.InTransactionAsync(async token =>
            {
                if (!await files.RemoveExpiredAsync(boardId, fileId, cutoff, token))
                {
                    return false;
                }

                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
                timeout.CancelAfter(StoreTimeout);
                await store.DeleteAsync(FileTypes.Prefix(boardId) + fileId, timeout.Token);
                return true;
            },
            cancellationToken);
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Removed {Count} unused files of boards.")]
    private static partial void Removed(ILogger logger, int count);

    [LoggerMessage(Level = LogLevel.Error,
        Message = "Removing the unused files of board {BoardId} failed; it is tried again tomorrow.")]
    private static partial void BoardFailed(ILogger logger, Guid boardId, Exception exception);

    [LoggerMessage(Level = LogLevel.Error,
        Message = "The removal of the unused files failed; it is tried again tomorrow.")]
    private static partial void Failed(ILogger logger, Exception exception);
}
