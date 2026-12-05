namespace Elysion.BusinessBackend.Api.Data;

/// <summary>
/// Commits what the repositories staged, in one transaction. A request that changes more than one aggregate
/// (duplicating a board adds a board and a document) stages with each repository and commits once here.
/// </summary>
public interface IUnitOfWork
{
    Task<int> SaveChangesAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// Runs <paramref name="work"/> in one database transaction and commits it when the work returns; an exception rolls it back.
    /// For a request that mixes a conditional update (which commits at once on its own) with staged changes.
    /// </summary>
    Task<T> InTransactionAsync<T>(Func<CancellationToken, Task<T>> work, CancellationToken cancellationToken = default);

    /// <summary>Forgets what was loaded and staged, to start a request's work again after a conflicting commit.</summary>
    void DiscardChanges();
}
