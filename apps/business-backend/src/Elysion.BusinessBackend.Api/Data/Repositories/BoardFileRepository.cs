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

    public Task MarkUsedIfPresentAsync(Guid boardId, string fileId, CancellationToken cancellationToken)
    {
        Guard.Against.Default(boardId);
        Guard.Against.NullOrWhiteSpace(fileId);
        return CommitAsync(async () =>
            {
                var file = await db.BoardFiles.FirstOrDefaultAsync(f => f.BoardId == boardId && f.FileId == fileId,
                    cancellationToken);
                if (file is not null)
                {
                    file.UnusedSince = null;
                }
            },
            cancellationToken);
    }

    public Task ForgetAsync(Guid boardId, string fileId, CancellationToken cancellationToken)
    {
        Guard.Against.Default(boardId);
        Guard.Against.NullOrWhiteSpace(fileId);
        return CommitAsync(async () =>
            {
                var file = await db.BoardFiles.FirstOrDefaultAsync(f => f.BoardId == boardId && f.FileId == fileId,
                    cancellationToken);
                if (file is not null)
                {
                    db.BoardFiles.Remove(file);
                }
            },
            cancellationToken);
    }

    public async Task<IReadOnlyList<Guid>> BoardsWithFilesUnusedSinceAsync(DateTimeOffset cutoff,
        CancellationToken cancellationToken) =>
        await db.BoardFiles
            .Where(f => f.UnusedSince != null && f.UnusedSince <= cutoff)
            .Select(f => f.BoardId)
            .Distinct()
            .ToListAsync(cancellationToken);

    public async Task<ExpiredBoardFiles> FindExpiredAsync(Guid boardId,
        DateTimeOffset cutoff,
        CancellationToken cancellationToken)
    {
        Guard.Against.Default(boardId);
        var report = await db.BoardFileReports.AsNoTracking()
            .Where(r => r.BoardId == boardId)
            .Select(r => new { r.Version, r.ListedFileIds })
            .FirstOrDefaultAsync(cancellationToken);
        if (report?.ListedFileIds is not { } listed)
        {
            return ExpiredBoardFiles.None;
        }

        // Every stored file has a row from the first report on, so a listed id without one has no object. Its entry goes
        // at once, whatever the versions say: there is nothing to keep, and the map would block another upload.
        var rows = await db.BoardFiles.AsNoTracking()
            .Where(f => f.BoardId == boardId)
            .Select(f => new { f.FileId, f.UnusedSince })
            .ToListAsync(cancellationToken);
        var missing = listed.Except(rows.Select(f => f.FileId), StringComparer.Ordinal)
            .Order(StringComparer.Ordinal)
            .ToList();

        var versions = await db.BoardSnapshots.AsNoTracking()
            .Where(s => s.BoardId == boardId)
            .Select(s => s.FileIds)
            .ToListAsync(cancellationToken);
        if (versions.Any(list => list is null))
        {
            return new ExpiredBoardFiles(missing, []);
        }

        var kept = versions.SelectMany(list => list!).ToHashSet(StringComparer.Ordinal);
        var unused = rows.Where(f => f.UnusedSince <= cutoff).Select(f => f.FileId);
        var inMap = listed.ToHashSet(StringComparer.Ordinal);
        var free = unused.Where(id => !kept.Contains(id)).Order(StringComparer.Ordinal).ToList();
        // The report of the last save may be missing or late: then the stored document can use a file the lists do not name.
        // Read last, so that a save that commits during the reads above counts.
        var documentId = boardId.ToString();
        var reported = await db.BoardDocuments.AnyAsync(d => d.BoardId == documentId && d.Version == report.Version,
            cancellationToken);
        return new ExpiredBoardFiles([.. missing, .. free.Where(inMap.Contains)],
            reported ? [.. free.Where(id => !inMap.Contains(id))] : []);
    }

    public async Task<bool> RemoveExpiredAsync(Guid boardId,
        string fileId,
        DateTimeOffset cutoff,
        CancellationToken cancellationToken)
    {
        Guard.Against.NullOrWhiteSpace(fileId);
        // Read first: the delete below only matches the row as it was read here.
        var file = await db.BoardFiles.FirstOrDefaultAsync(f => f.BoardId == boardId && f.FileId == fileId,
            cancellationToken);
        if (file is null || !(await FindExpiredAsync(boardId, cutoff, cancellationToken)).Unlisted.Contains(fileId))
        {
            return false;
        }

        db.BoardFiles.Remove(file);
        try
        {
            await db.SaveChangesAsync(cancellationToken);
            return true;
        }
        catch (DbUpdateConcurrencyException)
        {
            db.ChangeTracker.Clear();
            return false;
        }
    }

    public Task ApplyReportAsync(Guid boardId,
        long version,
        IReadOnlyCollection<string> used,
        IReadOnlyCollection<string> stored,
        DateTimeOffset now,
        CancellationToken cancellationToken,
        IReadOnlyCollection<string>? listed = null)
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
                    db.BoardFileReports.Add(new BoardFileReport
                    {
                        BoardId = boardId,
                        Version = version,
                        ListedFileIds = listed?.ToList(),
                    });
                }
                else if (report.Version >= version)
                {
                    // The same stored document again: only what an older sender left unknown is added.
                    if (report.Version == version)
                    {
                        report.ListedFileIds ??= listed?.ToList();
                    }

                    return;
                }
                else
                {
                    report.Version = version;
                    report.ListedFileIds = listed?.ToList();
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
        for (var attempt = 1; ; attempt++)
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
