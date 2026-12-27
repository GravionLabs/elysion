using Ardalis.GuardClauses;

using Elysion.BusinessBackend.Api.Entities;

using Microsoft.EntityFrameworkCore;

namespace Elysion.BusinessBackend.Api.Data.Repositories;

public sealed class WebhookRepository(ElysionDbContext db) : IWebhookRepository
{
    public void Add(WebhookEndpoint endpoint) => db.WebhookEndpoints.Add(Guard.Against.Null(endpoint));

    public void Add(WebhookDelivery delivery) => db.WebhookDeliveries.Add(Guard.Against.Null(delivery));

    public void Remove(WebhookEndpoint endpoint) => db.WebhookEndpoints.Remove(Guard.Against.Null(endpoint));

    public async Task<IReadOnlyList<WebhookEndpoint>> ListAsync(Guid? boardId, CancellationToken cancellationToken) =>
        (await db.WebhookEndpoints.AsNoTracking()
            .Where(e => e.BoardId == boardId)
            .ToListAsync(cancellationToken))
        .OrderBy(e => e.CreatedAt)
        .ThenBy(e => e.Id)
        .ToList();

    public Task<int> CountAsync(Guid? boardId, CancellationToken cancellationToken) =>
        db.WebhookEndpoints.CountAsync(e => e.BoardId == boardId, cancellationToken);

    public Task<WebhookEndpoint?> FindForUpdateAsync(Guid? boardId, Guid id, CancellationToken cancellationToken) =>
        db.WebhookEndpoints.FirstOrDefaultAsync(e => e.Id == id && e.BoardId == boardId, cancellationToken);

    public async Task<IReadOnlyList<WebhookEndpoint>> ListListeningAsync(Guid boardId,
        CancellationToken cancellationToken)
    {
        Guard.Against.Default(boardId);
        return await db.WebhookEndpoints.AsNoTracking()
            .Where(e => (e.BoardId == boardId || e.BoardId == null) && e.DisabledAt == null)
            .ToListAsync(cancellationToken);
    }

    public Task<bool> HasEventSinceAsync(Guid boardId,
        string eventType,
        DateTimeOffset since,
        CancellationToken cancellationToken) =>
        db.WebhookDeliveries.AnyAsync(d => d.BoardId == boardId && d.EventType == eventType && d.CreatedAt > since,
            cancellationToken);

    public async Task<IReadOnlyList<WebhookDelivery>> ListDeliveriesAsync(Guid endpointId,
        int count,
        CancellationToken cancellationToken)
    {
        Guard.Against.NegativeOrZero(count);
        return await db.WebhookDeliveries.AsNoTracking()
            .Where(d => d.EndpointId == endpointId)
            .OrderByDescending(d => d.CreatedAt)
            .ThenByDescending(d => d.Id)
            .Take(count)
            .ToListAsync(cancellationToken);
    }

    public Task<WebhookDelivery?> FindDeliveryAsync(Guid endpointId, Guid id, CancellationToken cancellationToken) =>
        db.WebhookDeliveries.AsNoTracking()
            .FirstOrDefaultAsync(d => d.Id == id && d.EndpointId == endpointId, cancellationToken);

    public async Task<IReadOnlyList<WebhookDelivery>> ListDueAsync(DateTimeOffset now,
        int count,
        int perEndpoint,
        CancellationToken cancellationToken)
    {
        Guard.Against.NegativeOrZero(count);
        Guard.Against.NegativeOrZero(perEndpoint);
        var due = db.WebhookDeliveries
            .Where(d => d.Status == WebhookDeliveryStatus.Pending
                        && d.NextAttemptAt <= now
                        && (d.LeaseUntil == null || d.LeaseUntil < now)
                        && d.Endpoint!.DisabledAt == null);

        // First the oldest rows of every endpoint up to the cap, then the places still free for the oldest rows left.
        // Only ids here; the rows themselves are read once, below.
        var ids = await due.Select(d => d.EndpointId)
            .Distinct()
            .SelectMany(endpointId => due.Where(d => d.EndpointId == endpointId)
                .OrderBy(d => d.NextAttemptAt)
                .ThenBy(d => d.Id)
                .Take(perEndpoint))
            .OrderBy(d => d.NextAttemptAt)
            .ThenBy(d => d.Id)
            .Take(count)
            .Select(d => d.Id)
            .ToListAsync(cancellationToken);
        if (ids.Count < count)
        {
            ids.AddRange(await due.Where(d => !ids.Contains(d.Id))
                .OrderBy(d => d.NextAttemptAt)
                .ThenBy(d => d.Id)
                .Take(count - ids.Count)
                .Select(d => d.Id)
                .ToListAsync(cancellationToken));
        }

        // Still only what is due: a row another instance took since its id was read must not come with its new lease token.
        return await due.Include(d => d.Endpoint)
            .Where(d => ids.Contains(d.Id))
            .OrderBy(d => d.NextAttemptAt)
            .ThenBy(d => d.Id)
            .ToListAsync(cancellationToken);
    }

    public async Task<bool> TryLeaseAsync(WebhookDelivery delivery,
        DateTimeOffset until,
        CancellationToken cancellationToken)
    {
        Guard.Against.Null(delivery);
        delivery.LeaseUntil = until;
        delivery.LeaseToken = Guid.NewGuid();
        try
        {
            await db.SaveChangesAsync(cancellationToken);
            return true;
        }
        catch (DbUpdateConcurrencyException)
        {
            db.Entry(delivery).State = EntityState.Detached;
            return false;
        }
    }

    public async Task<IReadOnlyList<WebhookDelivery>> ListPendingForUpdateAsync(Guid endpointId,
        CancellationToken cancellationToken) =>
        await db.WebhookDeliveries
            .Where(d => d.EndpointId == endpointId && d.Status == WebhookDeliveryStatus.Pending)
            .ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<WebhookDelivery>> ListPendingByIdForUpdateAsync(IReadOnlyCollection<Guid> ids,
        CancellationToken cancellationToken) =>
        await db.WebhookDeliveries
            .Include(d => d.Endpoint)
            .Where(d => ids.Contains(d.Id) && d.Status == WebhookDeliveryStatus.Pending)
            .ToListAsync(cancellationToken);

    public Task<int> CountPendingAsync(CancellationToken cancellationToken) =>
        db.WebhookDeliveries.CountAsync(d => d.Status == WebhookDeliveryStatus.Pending, cancellationToken);

    public async Task<int> TrimAsync(Guid endpointId, int keep, CancellationToken cancellationToken)
    {
        Guard.Against.Negative(keep);
        // Only the surplus is read: the rows beyond the newest ones, without those that still wait to be sent.
        var doomed = await db.WebhookDeliveries
            .Where(d => d.EndpointId == endpointId)
            .OrderByDescending(d => d.CreatedAt)
            .ThenByDescending(d => d.Id)
            .Skip(keep)
            .Where(d => d.Status != WebhookDeliveryStatus.Pending)
            .ToListAsync(cancellationToken);
        if (doomed.Count == 0)
        {
            return 0;
        }

        db.WebhookDeliveries.RemoveRange(doomed);
        await db.SaveChangesAsync(cancellationToken);
        return doomed.Count;
    }

    public async Task<int> RemoveOrphansAsync(CancellationToken cancellationToken)
    {
        var orphans = await db.WebhookEndpoints
            .Where(e => e.BoardId != null
                        && !db.Boards.Any(b => b.Id == e.BoardId)
                        && !db.WebhookDeliveries.Any(d =>
                            d.EndpointId == e.Id && d.Status == WebhookDeliveryStatus.Pending))
            .ToListAsync(cancellationToken);
        if (orphans.Count == 0)
        {
            return 0;
        }

        db.WebhookEndpoints.RemoveRange(orphans);
        await db.SaveChangesAsync(cancellationToken);
        return orphans.Count;
    }
}
