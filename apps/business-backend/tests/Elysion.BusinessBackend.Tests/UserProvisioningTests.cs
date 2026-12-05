using System.Security.Claims;

using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Entities;
using Elysion.BusinessBackend.Api.Identity;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;

using NSubstitute;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

/// <summary>
/// The provisioning service against SQLite, which enforces the unique index on <c>Subject</c>: the
/// concurrency rule is the point of these tests. Every call gets a new context, like a new request.
/// </summary>
public class UserProvisioningTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 5, 12, 0, 0, TimeSpan.Zero);
    private static readonly CancellationToken Ct = CancellationToken.None;
    private SqliteDatabase _database = null!;

    [SetUp]
    public void SetUp() => _database = new SqliteDatabase();

    [TearDown]
    public void TearDown() => _database.Dispose();

    private static ClaimsPrincipal Principal(params (string Type, string Value)[] claims) =>
        new(new ClaimsIdentity(claims.Select(c => new Claim(c.Type, c.Value)), "test"));

    /// <summary>The service as the app builds it, with the groups claim at its default and a cache of its own.</summary>
    internal static UserProvisioningService Service(ElysionDbContext db,
        IUserRepository users,
        TimeProvider time,
        IMemoryCache? cache = null,
        string groupsClaim = "groups") =>
        new(users,
            new GroupRepository(db),
            new GroupSyncRepository(db),
            TestAudit.For(db),
            db,
            cache ?? new MemoryCache(new MemoryCacheOptions()),
            Options.Create(new OidcOptions { GroupsClaim = groupsClaim }),
            time);

    private async Task<User?> ProvisionAsync(ClaimsPrincipal principal,
        Func<ElysionDbContext, IUserRepository>? repository = null)
    {
        await using var db = _database.NewContext();
        var time = Substitute.For<TimeProvider>();
        time.GetUtcNow().Returns(Now);
        var service = Service(db, repository?.Invoke(db) ?? new UserRepository(db), time);
        return await service.ProvisionAsync(principal, Ct);
    }

    private async Task<List<User>> AllUsersAsync()
    {
        await using var db = _database.NewContext();
        return await db.Users.AsNoTracking().ToListAsync(Ct);
    }

    [Test]
    public async Task A_new_subject_creates_exactly_one_user_with_the_mapped_claims()
    {
        var user = await ProvisionAsync(Principal(("sub", "kc-1"),
            ("email", "ada@example.com"),
            ("preferred_username", "ada")));

        var stored = (await AllUsersAsync()).ShouldHaveSingleItem();
        stored.Id.ShouldBe(user!.Id);
        (stored.Subject, stored.Email, stored.DisplayName, stored.CreatedAt).ShouldBe(("kc-1", "ada@example.com", "ada",
            Now));
        stored.LastSeenAt.ShouldBe(Now);
    }

    [Test]
    public async Task An_address_the_provider_marks_as_unverified_is_not_kept_and_a_verified_one_is()
    {
        // Sign-up from an invitation link takes any address (ADR 0035): until it is verified it must not be found by
        // "add a member by e-mail" or adopt the directory's pending groups of the address's owner (#972).
        await ProvisionAsync(Principal(("sub", "kc-1"),
            ("email", "ceo@example.com"),
            ("email_verified", "false"),
            ("name", "Mallory")));

        var stored = (await AllUsersAsync()).ShouldHaveSingleItem();
        (stored.Email, stored.DisplayName).ShouldBe((null, "Mallory"));

        await ProvisionAsync(Principal(("sub", "kc-1"),
            ("email", "ceo@example.com"),
            ("email_verified", "true"),
            ("name", "Mallory")));

        (await AllUsersAsync()).ShouldHaveSingleItem().Email.ShouldBe("ceo@example.com");
    }

    [Test]
    public async Task The_same_subject_again_is_the_same_user_and_a_changed_email_or_name_updates_it()
    {
        var first = await ProvisionAsync(Principal(("sub", "kc-1"),
            ("email", "old@example.com"),
            ("preferred_username", "ada")));

        var second = await ProvisionAsync(Principal(("sub", "kc-1"),
            ("email", "new@example.com"),
            ("preferred_username", "ada.l")));

        second!.Id.ShouldBe(first!.Id);
        var stored = (await AllUsersAsync()).ShouldHaveSingleItem();
        (stored.Email, stored.DisplayName).ShouldBe(("new@example.com", "ada.l"));
        stored.CreatedAt.ShouldBe(Now);
    }

    [Test]
    public async Task Unchanged_claims_write_nothing()
    {
        var principal = Principal(("sub", "kc-1"), ("email", "ada@example.com"), ("preferred_username", "ada"));
        await ProvisionAsync(principal);
        var unitOfWork = await ProvisionAgainAsync(principal, Now.AddMinutes(4));

        await unitOfWork.DidNotReceive().SaveChangesAsync(Arg.Any<CancellationToken>());
    }

    [Test]
    public async Task The_time_a_person_was_seen_is_written_when_the_last_one_is_five_minutes_old()
    {
        var principal = Principal(("sub", "kc-1"), ("email", "ada@example.com"), ("preferred_username", "ada"));
        await ProvisionAsync(principal);

        var unitOfWork = await ProvisionAgainAsync(principal, Now.AddMinutes(5));

        await unitOfWork.Received(1).SaveChangesAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>A second request of the same person at <paramref name="at"/>, with a unit of work that only counts the saves.</summary>
    private async Task<IUnitOfWork> ProvisionAgainAsync(ClaimsPrincipal principal, DateTimeOffset at)
    {
        await using var db = _database.NewContext();
        var unitOfWork = Substitute.For<IUnitOfWork>();
        var time = Substitute.For<TimeProvider>();
        time.GetUtcNow().Returns(at);
        var service = new UserProvisioningService(new UserRepository(db),
            new GroupRepository(db),
            new GroupSyncRepository(db),
            TestAudit.For(db),
            unitOfWork,
            new MemoryCache(new MemoryCacheOptions()),
            Options.Create(new OidcOptions()),
            time);

        await service.ProvisionAsync(principal, Ct);
        return unitOfWork;
    }

    [TestCase("preferred_username", "ada", "ada")]
    [TestCase("name", "Ada Lovelace", "Ada Lovelace")]
    public async Task The_display_name_comes_from_preferred_username_then_name(string claim,
        string value,
        string expected)
    {
        await ProvisionAsync(Principal(("sub", "kc-1"), (claim, value)));

        (await AllUsersAsync()).Single().DisplayName.ShouldBe(expected);
    }

    [TestCase("ada", "Ada Lovelace", "ada@example.com", "kc-1", "ada")]
    [TestCase("ada@contoso.com", "Ada Lovelace", null, "kc-1", "Ada Lovelace")]
    [TestCase("6f9619ff-8b86-d011-b42d-00c04fc964ff", "Ada Lovelace", null, "kc-1", "Ada Lovelace")]
    [TestCase("ada@contoso.com", null, "ada@example.com", "kc-1", "ada@contoso.com")]
    [TestCase(null, null, "ada@example.com", "kc-1", "ada@example.com")]
    [TestCase(null, null, null, "kc-1", "kc-1")]
    public void The_display_name_prefers_a_name_over_a_brokered_username(string? username,
        string? name,
        string? email,
        string subject,
        string expected) =>
        UserProvisioningService.DisplayNameOf(username, name, email, subject).ShouldBe(expected);

    [Test]
    public async Task Preferred_username_wins_over_name()
    {
        await ProvisionAsync(Principal(("sub", "kc-1"), ("name", "Ada Lovelace"), ("preferred_username", "ada")));

        (await AllUsersAsync()).Single().DisplayName.ShouldBe("ada");
    }

    [Test]
    public async Task Missing_optional_claims_do_not_throw_and_the_display_name_falls_back_to_email_then_subject()
    {
        await ProvisionAsync(Principal(("sub", "kc-1"), ("email", "ada@example.com")));
        await ProvisionAsync(Principal(("sub", "kc-2")));

        var users = (await AllUsersAsync()).ToDictionary(u => u.Subject);
        users["kc-1"].DisplayName.ShouldBe("ada@example.com");
        users["kc-2"].DisplayName.ShouldBe("kc-2");
        users["kc-2"].Email.ShouldBeNull();
    }

    [Test]
    public async Task A_principal_without_a_subject_is_not_provisioned()
    {
        (await ProvisionAsync(Principal(("email", "ada@example.com")))).ShouldBeNull();
        (await ProvisionAsync(Principal(("sub", "  ")))).ShouldBeNull();

        (await AllUsersAsync()).ShouldBeEmpty();
    }

    [Test]
    public async Task A_subject_longer_than_the_model_keeps_is_refused_and_not_stored_cut()
    {
        (await ProvisionAsync(Principal(("sub", new string('s', User.MaxSubjectLength + 1))))).ShouldBeNull();

        (await AllUsersAsync()).ShouldBeEmpty();
    }

    [Test]
    public async Task Overlong_names_and_emails_are_cut_to_what_the_model_keeps()
    {
        await ProvisionAsync(Principal(
            ("sub", "kc-1"),
            ("preferred_username", new string('n', User.MaxDisplayNameLength + 50)),
            ("email", new string('e', User.MaxEmailLength + 50))));

        var stored = (await AllUsersAsync()).Single();
        stored.DisplayName.Length.ShouldBe(User.MaxDisplayNameLength);
        stored.Email!.Length.ShouldBe(User.MaxEmailLength);
    }

    /// <summary>The lookup of a request that did not see the row another request inserted a moment earlier.</summary>
    private sealed class StaleLookupRepository(IUserRepository inner) : IUserRepository
    {
        public Task<User?> FindBySubjectForUpdateAsync(string subject, CancellationToken cancellationToken) =>
            Task.FromResult<User?>(null);

        public Task<User?> FindBySubjectAsync(string subject, CancellationToken cancellationToken) =>
            inner.FindBySubjectAsync(subject, cancellationToken);

        public Task<User?> FindForUpdateAsync(Guid id, CancellationToken cancellationToken) =>
            inner.FindForUpdateAsync(id, cancellationToken);

        public Task<bool> TryMarkOnboardedAsync(Guid id, DateTimeOffset at, CancellationToken cancellationToken) =>
            inner.TryMarkOnboardedAsync(id, at, cancellationToken);

        public Task<User?> FindAsync(Guid id, CancellationToken cancellationToken) =>
            inner.FindAsync(id, cancellationToken);

        public Task<IReadOnlyList<User>> FindByEmailAsync(string email, CancellationToken cancellationToken) =>
            inner.FindByEmailAsync(email, cancellationToken);

        public Task<IReadOnlyList<User>> SearchAsync(string text, int max, CancellationToken cancellationToken) =>
            inner.SearchAsync(text, max, cancellationToken);

        public Task<User> GetOrAddAsync(User user, CancellationToken cancellationToken) =>
            inner.GetOrAddAsync(user, cancellationToken);
    }

    [Test]
    public async Task Two_first_requests_of_the_same_person_resolve_to_one_row()
    {
        var winner = await ProvisionAsync(Principal(("sub", "kc-1"), ("preferred_username", "ada")));

        // The second request looked before the first one inserted, so it tries to insert too and loses on the unique index.
        var loser = await ProvisionAsync(
            Principal(("sub", "kc-1"), ("preferred_username", "ada")),
            db => new StaleLookupRepository(new UserRepository(db)));

        loser!.Id.ShouldBe(winner!.Id);
        (await AllUsersAsync()).ShouldHaveSingleItem();
    }

    [Test]
    public async Task The_loser_of_the_race_still_updates_the_claims_of_the_winners_row()
    {
        await ProvisionAsync(Principal(("sub", "kc-1"), ("email", "old@example.com")));

        await ProvisionAsync(
            Principal(("sub", "kc-1"), ("email", "new@example.com")),
            db => new StaleLookupRepository(new UserRepository(db)));

        (await AllUsersAsync()).Single().Email.ShouldBe("new@example.com");
    }

    [Test]
    public async Task Real_parallel_first_requests_end_with_one_row()
    {
        // Every request gets a connection of its own: a SQLite connection is not safe to share between threads.
        using var database = new SqliteDatabase(concurrent: true);

        async Task<User?> Request()
        {
            await using var db = database.NewContext();
            var time = Substitute.For<TimeProvider>();
            time.GetUtcNow().Returns(Now);
            return await Service(db, new UserRepository(db), time)
                .ProvisionAsync(Principal(("sub", "kc-1"), ("preferred_username", "ada")), Ct);
        }

        var results = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => Task.Run(Request)));

        results.Select(u => u!.Id).Distinct().Count().ShouldBe(1);
        await using var read = database.NewContext();
        (await read.Users.CountAsync(Ct)).ShouldBe(1);
    }

    [Test]
    public async Task A_failed_insert_that_is_not_the_race_is_not_swallowed()
    {
        await using var db = _database.NewContext();
        var repository = new UserRepository(db);
        // A subject over the column limit is not enforced by SQLite; a duplicate primary key fails differently.
        var user = User.Create(Guid.CreateVersion7(), "kc-1", "ada", null, Now);
        await repository.GetOrAddAsync(user, Ct);

        await using var other = _database.NewContext();
        var clash = User.Create(user.Id, "kc-other", "bob", null, Now); // same Id, different subject

        await Should.ThrowAsync<DbUpdateException>(() => new UserRepository(other).GetOrAddAsync(clash, Ct));
    }
}
