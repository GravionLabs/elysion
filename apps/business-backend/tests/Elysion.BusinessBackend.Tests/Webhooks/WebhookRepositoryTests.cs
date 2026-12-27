using System.Data.Common;

using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Entities;
using Elysion.BusinessBackend.Api.Webhooks;

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

using Shouldly;

namespace Elysion.BusinessBackend.Tests.Webhooks;

/// <summary>The outbox on a relational database (SQLite): a lease is taken by one instance only, and a deleted endpoint takes its deliveries.</summary>
public class WebhookRepositoryTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 5, 12, 0, 0, TimeSpan.Zero);
    private static readonly CancellationToken Ct = CancellationToken.None;

    private SqliteDatabase _database = null!;
    private WebhookEndpoint _endpoint = null!;
    private WebhookDelivery _delivery = null!;

    [SetUp]
    public async Task SetUp()
    {
        _database = new SqliteDatabase();
        _endpoint = WebhookEndpoint.Create(Guid.CreateVersion7(),
            Guid.CreateVersion7(),
            "https://hooks.example.com",
            [],
            WebhookSecrets.Generate(),
            null,
            Now);
        _delivery = new WebhookDelivery
        {
            Id = Guid.CreateVersion7(),
            EndpointId = _endpoint.Id,
            EventId = Guid.CreateVersion7(),
            EventType = WebhookEventTypes.BoardRenamed,
            BoardId = _endpoint.BoardId,
            Payload = "{}",
            Status = WebhookDeliveryStatus.Pending,
            CreatedAt = Now,
            NextAttemptAt = Now,
            LeaseToken = Guid.NewGuid(),
        };
        await using var db = _database.NewContext();
        db.AddRange(_endpoint, _delivery);
        await db.SaveChangesAsync();
    }

    [TearDown]
    public void TearDown() => _database.Dispose();

    [Test]
    public async Task Two_instances_that_see_the_same_due_row_cannot_both_take_it()
    {
        await using var first = _database.NewContext();
        await using var second = _database.NewContext();
        var mine = (await new WebhookRepository(first).ListDueAsync(Now, 10, 5, Ct)).ShouldHaveSingleItem();
        var theirs = (await new WebhookRepository(second).ListDueAsync(Now, 10, 5, Ct)).ShouldHaveSingleItem();

        (await new WebhookRepository(first).TryLeaseAsync(mine, Now.AddMinutes(2), Ct)).ShouldBeTrue();
        (await new WebhookRepository(second).TryLeaseAsync(theirs, Now.AddMinutes(2), Ct)).ShouldBeFalse();

        await using var third = _database.NewContext();
        (await new WebhookRepository(third).ListDueAsync(Now.AddMinutes(1), 10, 5, Ct)).ShouldBeEmpty();
        (await new WebhookRepository(third).ListDueAsync(Now.AddMinutes(3), 10, 5, Ct)).ShouldHaveSingleItem();
    }

    [Test]
    public async Task A_switched_off_endpoint_has_nothing_due()
    {
        await using (var db = _database.NewContext())
        {
            db.Attach(_endpoint);
            _endpoint.DisabledAt = Now;
            await db.SaveChangesAsync();
        }

        await using var read = _database.NewContext();
        (await new WebhookRepository(read).ListDueAsync(Now, 10, 5, Ct)).ShouldBeEmpty();
        (await new WebhookRepository(read).CountPendingAsync(Ct)).ShouldBe(1);
    }

    [Test]
    public async Task Deleting_an_endpoint_deletes_its_deliveries()
    {
        await using (var db = _database.NewContext())
        {
            var repository = new WebhookRepository(db);
            repository.Remove((await repository.FindForUpdateAsync(_endpoint.BoardId, _endpoint.Id, Ct))!);
            await db.SaveChangesAsync();
        }

        await using var read = _database.NewContext();
        (await new WebhookRepository(read).CountPendingAsync(Ct)).ShouldBe(0);
    }

    [Test]
    public async Task An_endpoint_is_found_only_where_it_belongs()
    {
        await using var db = _database.NewContext();
        var repository = new WebhookRepository(db);

        (await repository.FindForUpdateAsync(_endpoint.BoardId, _endpoint.Id, Ct)).ShouldNotBeNull();
        (await repository.FindForUpdateAsync(null, _endpoint.Id, Ct)).ShouldBeNull();
        (await repository.FindForUpdateAsync(Guid.CreateVersion7(), _endpoint.Id, Ct)).ShouldBeNull();
    }

    [Test]
    public async Task Trimming_loads_only_the_rows_it_removes()
    {
        var rows = await AddAsync(_endpoint, 6, WebhookDeliveryStatus.Succeeded);
        var loaded = Watch();

        await using var db = _database.NewContext();
        (await new WebhookRepository(db).TrimAsync(_endpoint.Id, 3, Ct)).ShouldBe(4);

        // The three newest stay without being read: the row of SetUp and the last two added.
        loaded.Ids.ShouldBe(rows.Take(4).Select(d => d.Id), ignoreOrder: true);
    }

    [Test]
    public async Task Trimming_keeps_the_newest_rows_every_pending_one_and_the_other_endpoints()
    {
        var other = await AddEndpointAsync();
        var others = await AddAsync(other, 6, WebhookDeliveryStatus.Succeeded);
        var pending = await AddAsync(_endpoint, 1, WebhookDeliveryStatus.Pending, Now.AddSeconds(1));
        var finished = await AddAsync(_endpoint, 5, WebhookDeliveryStatus.Failed, Now.AddSeconds(2));

        await using (var db = _database.NewContext())
        {
            (await new WebhookRepository(db).TrimAsync(_endpoint.Id, 3, Ct)).ShouldBe(2);
            (await new WebhookRepository(db).TrimAsync(_endpoint.Id, 3, Ct)).ShouldBe(0);
        }

        await using var read = _database.NewContext();
        var repository = new WebhookRepository(read);
        (await repository.ListDeliveriesAsync(_endpoint.Id, 100, Ct)).Select(d => d.Id)
            .ShouldBe([finished[4].Id, finished[3].Id, finished[2].Id, pending[0].Id, _delivery.Id]);
        (await repository.ListDeliveriesAsync(other.Id, 100, Ct)).Count.ShouldBe(others.Count);
    }

    [Test]
    public async Task The_deliveries_of_an_endpoint_are_read_newest_first_and_no_more_than_asked_for()
    {
        var rows = await AddAsync(_endpoint, 5, WebhookDeliveryStatus.Succeeded, Now.AddSeconds(1));
        var loaded = Watch();

        await using var db = _database.NewContext();
        var listed = await new WebhookRepository(db).ListDeliveriesAsync(_endpoint.Id, 2, Ct);

        listed.Select(d => d.Id).ShouldBe([rows[4].Id, rows[3].Id]);
        loaded.Ids.Count.ShouldBe(2);
    }

    private LoadedDeliveries Watch()
    {
        var loaded = new LoadedDeliveries();
        _database.Interceptors.Add(loaded);
        return loaded;
    }

    private async Task<WebhookEndpoint> AddEndpointAsync()
    {
        var endpoint = WebhookEndpoint.Create(Guid.CreateVersion7(),
            _endpoint.BoardId,
            "https://other.example.com",
            [],
            WebhookSecrets.Generate(),
            null,
            Now);
        await using var db = _database.NewContext();
        db.Add(endpoint);
        await db.SaveChangesAsync();
        return endpoint;
    }

    /// <summary>Adds deliveries a second apart, the first created and due at <paramref name="from"/> (default: an hour ago).</summary>
    private async Task<List<WebhookDelivery>> AddAsync(WebhookEndpoint endpoint,
        int count,
        WebhookDeliveryStatus status,
        DateTimeOffset? from = null)
    {
        var start = from ?? Now.AddHours(-1);
        var rows = Enumerable.Range(0, count)
            .Select(i => new WebhookDelivery
            {
                Id = Guid.CreateVersion7(),
                EndpointId = endpoint.Id,
                EventId = Guid.CreateVersion7(),
                EventType = WebhookEventTypes.BoardRenamed,
                BoardId = endpoint.BoardId,
                Payload = "{}",
                Status = status,
                CreatedAt = start.AddSeconds(i),
                NextAttemptAt = start.AddSeconds(i),
                LeaseToken = Guid.NewGuid(),
            })
            .ToList();
        await using var db = _database.NewContext();
        db.AddRange(rows);
        await db.SaveChangesAsync();
        return rows;
    }

    private sealed class LoadedDeliveries : IMaterializationInterceptor
    {
        public List<Guid> Ids { get; } = [];

        public object InitializedInstance(MaterializationInterceptionData materializationData, object instance)
        {
            if (instance is WebhookDelivery delivery)
            {
                Ids.Add(delivery.Id);
            }

            return instance;
        }
    }

    [Test]
    public async Task A_busy_endpoint_takes_only_its_share_of_the_batch_while_others_are_due()
    {
        var other = await AddEndpointAsync();
        var busy = await AddAsync(_endpoint, 30, WebhookDeliveryStatus.Pending);
        var later = await AddAsync(other, 1, WebhookDeliveryStatus.Pending, Now.AddMinutes(-1));

        var due = await DueAsync();

        // The row of SetUp is the newest: the free places go to the oldest rows left, all in the order of their due time.
        due.ShouldBe(busy.Take(19).Select(d => d.Id).Append(later[0].Id));
    }

    [Test]
    public async Task Every_endpoint_gets_a_place_and_the_free_places_go_to_the_oldest_rows_left()
    {
        var first = await AddAsync(_endpoint, 10, WebhookDeliveryStatus.Pending, Now.AddHours(-3));
        var second = await AddAsync(await AddEndpointAsync(), 10, WebhookDeliveryStatus.Pending, Now.AddHours(-2));
        var third = await AddAsync(await AddEndpointAsync(), 10, WebhookDeliveryStatus.Pending, Now.AddHours(-1));

        var due = await DueAsync();

        due.ShouldBe(first.Concat(second.Take(5)).Concat(third.Take(5)).Select(d => d.Id));
    }

    [Test]
    public async Task One_endpoint_alone_gets_a_full_batch_of_its_oldest_rows()
    {
        var rows = await AddAsync(_endpoint, 30, WebhookDeliveryStatus.Pending);

        (await DueAsync()).ShouldBe(rows.Take(WebhookDeliveryService.BatchSize).Select(d => d.Id));
    }

    [Test]
    public async Task A_row_taken_between_the_choice_of_the_batch_and_its_read_is_not_returned()
    {
        _database.Interceptors.Add(new TakenBeforeTheRead(_database, _delivery.Id, Now.AddMinutes(2)));

        (await DueAsync()).ShouldBeEmpty();
    }

    private async Task<List<Guid>> DueAsync()
    {
        await using var db = _database.NewContext();
        var due = await new WebhookRepository(db).ListDueAsync(Now,
            WebhookDeliveryService.BatchSize,
            WebhookDeliveryService.BatchPerEndpoint,
            Ct);
        due.ShouldAllBe(d => d.Endpoint != null);
        return due.Select(d => d.Id).ToList();
    }

    /// <summary>Another instance takes the row just before the query that reads the batch with its endpoints.</summary>
    private sealed class TakenBeforeTheRead(SqliteDatabase database, Guid id, DateTimeOffset until)
        : DbCommandInterceptor
    {
        private bool _taken;

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(DbCommand command,
            CommandEventData eventData,
            InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default)
        {
            if (!_taken && command.CommandText.Contains("\"Secret\"", StringComparison.Ordinal))
            {
                _taken = true;
                await using var other = database.NewContext();
                var row = await other.WebhookDeliveries.SingleAsync(d => d.Id == id, cancellationToken);
                row.LeaseUntil = until;
                row.LeaseToken = Guid.NewGuid();
                await other.SaveChangesAsync(cancellationToken);
            }

            return result;
        }
    }

    [Test]
    public async Task The_once_a_minute_check_looks_at_the_board_and_the_event_type()
    {
        await using var db = _database.NewContext();
        var repository = new WebhookRepository(db);

        (await repository.HasEventSinceAsync(_endpoint.BoardId!.Value,
                WebhookEventTypes.BoardRenamed,
                Now.AddSeconds(-1),
                Ct))
            .ShouldBeTrue();
        (await repository.HasEventSinceAsync(_endpoint.BoardId.Value, WebhookEventTypes.BoardRenamed, Now, Ct))
            .ShouldBeFalse();
        (await repository.HasEventSinceAsync(_endpoint.BoardId.Value,
                WebhookEventTypes.BoardContentChanged,
                Now.AddSeconds(-1),
                Ct))
            .ShouldBeFalse();
    }
}
