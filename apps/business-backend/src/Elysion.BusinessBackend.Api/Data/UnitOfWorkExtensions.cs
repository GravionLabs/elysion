using Microsoft.EntityFrameworkCore;

namespace Elysion.BusinessBackend.Api.Data;

public static class UnitOfWorkExtensions
{
    private const int Attempts = 3;

    /// <summary>
    /// Runs <paramref name="work"/>, which reads, stages and commits, and runs it again from its reads when another commit changed
    /// a row in between. After the third failed try the <see cref="DbUpdateConcurrencyException"/> is passed on. What must happen
    /// once (deleting files) belongs after this call, not into the work.
    /// </summary>
    public static async Task<T> RetryOnConflictAsync<T>(this IUnitOfWork unitOfWork,
        Func<CancellationToken, Task<T>> work,
        CancellationToken cancellationToken)
    {
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                return await work(cancellationToken);
            }
            catch (DbUpdateConcurrencyException) when (attempt < Attempts)
            {
                // Also drops the staged audit entry and webhook deliveries: the next try stages its own.
                unitOfWork.DiscardChanges();
            }
        }
    }
}
