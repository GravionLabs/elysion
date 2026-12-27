using Ardalis.GuardClauses;

using Elysion.BusinessBackend.Api.Entities;

using Microsoft.EntityFrameworkCore;

namespace Elysion.BusinessBackend.Api.Data.Repositories;

public sealed class BoardFileRepository(ElysionDbContext db) : IBoardFileRepository
{
    private const int Attempts = 3;

    public async Task<int?> CountUsedAsync(Guid boardId, CancellationToken cancellationToken)
    {
        Guard.Against.Default(boardId);
        return await HasReportAsync(boardId, cancellationToken)
            ? await db.BoardFiles.CountAsync(f => f.BoardId == boardId && f.UnusedSince == null, cancellationToken)
            : null;
    }

    public Task<bool> HasReportAsync(Guid boardId, CancellationToken cancellationToken) =>
        db.BoardFileReports.AnyAsync(r => r.BoardId == boardId, cancellationToken);

    public Task MarkUsedAsync(Guid boardId, string fileId, CancellationToken cancellationToken)
    {
        Guard.Against.Default(boardId);
        Guard.Against.NullOrWhiteSpace(fileId);
        return CommitAsync(async () =>
            {
                var file = await db.BoardFiles.FirstOrDefaultAsync(f => f.BoardId == boardId && f.FileId == fileId,
                    cancellationToken);
                if (file is null)
                {
                    db.BoardFiles.Add(new BoardFile { BoardId = boardId, FileId = fileId });
                }
                else
                {
                    file.UnusedSince = null;
                }
            },
            cancellationToken);
    }

    public Task ApplyReportAsync(Guid boardId,
        long version,
        IReadOnlyCollection<string> used,
        IReadOnlyCollection<string> stored,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        Guard.Against.Default(boardId);
        Guard.Against.NegativeOrZero(version);
        Guard.Against.Null(used);
        Guard.Against.Null(stored);
        var named = used.ToHashSet(StringComparer.Ordinal);
        return CommitAsync(async () =>
            {
                var report =
                    await db.BoardFileReports.FirstOrDefaultAsync(r => r.BoardId == boardId, cancellationToken);
                if (report is null)
                {
                    db.BoardFileReports.Add(new BoardFileReport { BoardId = boardId, Version = version });
                }
                else if (report.Version >= version)
                {
                    return;
                }
                else
                {
                    report.Version = version;
                }

                var files = await db.BoardFiles.Where(f => f.BoardId == boardId).ToListAsync(cancellationToken);
                var known = files.Select(f => f.FileId).ToHashSet(StringComparer.Ordinal);
                foreach (var fileId in stored.Where(id => !known.Contains(id)))
                {
                    var file = new BoardFile { BoardId = boardId, FileId = fileId };
                    db.BoardFiles.Add(file);
                    files.Add(file);
                }

                foreach (var file in files)
                {
                    file.UnusedSince = named.Contains(file.FileId) ? null : file.UnusedSince ?? now;
                }
            },
            cancellationToken);
    }

    /// <summary>Stages and commits; when another writer got in between (a changed version, a row added), starts over.</summary>
    private async Task CommitAsync(Func<Task> stage, CancellationToken cancellationToken)
    {
        for (var attempt = 1;; attempt++)
        {
            await stage();
            try
            {
                await db.SaveChangesAsync(cancellationToken);
                return;
            }
            catch (DbUpdateException) when (attempt < Attempts)
            {
                db.ChangeTracker.Clear();
            }
        }
    }
}
