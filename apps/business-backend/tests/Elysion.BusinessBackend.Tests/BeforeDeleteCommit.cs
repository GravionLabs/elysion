using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace Elysion.BusinessBackend.Tests;

/// <summary>
/// Runs <paramref name="competitor"/> between the read and the commit of a request that deletes a
/// <typeparamref name="TEntity"/>, in the first <paramref name="times"/> commits of that kind.
/// </summary>
public sealed class BeforeDeleteCommit<TEntity>(Func<Task> competitor, int times = 1) : SaveChangesInterceptor
    where TEntity : class
{
    private int _commits;

    /// <summary>How many commits that delete a <typeparamref name="TEntity"/> were tried.</summary>
    public int Commits => _commits;

    public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(
        DbContextEventData eventData,
        InterceptionResult<int> result,
        CancellationToken cancellationToken = default)
    {
        if (eventData.Context!.ChangeTracker.Entries<TEntity>().Any(e => e.State == EntityState.Deleted)
            && Interlocked.Increment(ref _commits) <= times)
        {
            await competitor();
        }

        return result;
    }
}
