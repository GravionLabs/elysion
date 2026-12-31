using System.Net;
using System.Net.Http.Json;

using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Files;
using Elysion.BusinessBackend.Api.Health;

using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

public class HealthApiTests
{
    [Test]
    public async Task Health_answers_ok_without_any_setup()
    {
        using var factory = new ApiFactory();
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/health");

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var body = await response.Content.ReadFromJsonAsync<Dictionary<string, string>>();
        body.ShouldNotBeNull().ShouldContainKeyAndValue("status", "ok");
    }

    [Test]
    public async Task Readiness_answers_ok_without_a_token_while_both_dependencies_answer()
    {
        using var factory = new ApiFactory();
        using var client = factory.CreateClient();

        await ShouldAnswer(client, HttpStatusCode.OK, "ok");
    }

    [Test]
    public async Task Readiness_fails_when_Postgres_cannot_be_reached_and_liveness_does_not()
    {
        using var factory = new ApiFactory();
        var outage = new Outage();
        using var broken = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(outage.BreakDatabase));
        using var client = broken.CreateClient();
        outage.Active = true;

        await ShouldAnswer(client, HttpStatusCode.ServiceUnavailable, "unavailable");
        (await client.GetAsync("/health")).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [TestCase(true, TestName = "Readiness_fails_when_the_object_store_cannot_be_reached")]
    [TestCase(false, TestName = "Readiness_gives_up_on_an_object_store_that_does_not_answer")]
    public async Task Readiness_fails_without_the_object_store(bool refuses)
    {
        using var factory = new ApiFactory();
        var files = new SwitchableFileStore();
        using var broken = WithFiles(factory, files);
        using var client = broken.CreateClient();
        files.Check = refuses
            ? () => Task.FromException(new HttpRequestException("refused"))
            : () => new TaskCompletionSource().Task;

        await ShouldAnswer(client, HttpStatusCode.ServiceUnavailable, "unavailable");
    }

    [Test]
    public async Task Readiness_keeps_its_result_for_a_few_seconds()
    {
        var time = new ManualTime();
        using var factory = new ApiFactory(time);
        var files = new SwitchableFileStore();
        using var broken = WithFiles(factory, files);
        using var client = broken.CreateClient();

        await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => ShouldAnswer(client, HttpStatusCode.OK, "ok")));
        files.Check = () => Task.FromException(new HttpRequestException("refused"));
        time.Now += ReadinessCheck.CacheDuration - TimeSpan.FromMilliseconds(1);
        await ShouldAnswer(client, HttpStatusCode.OK, "ok");
        files.Checks.ShouldBe(1);

        time.Now += TimeSpan.FromMilliseconds(1);
        await ShouldAnswer(client, HttpStatusCode.ServiceUnavailable, "unavailable");
        files.Checks.ShouldBe(2);
    }

    /// <summary>The real S3 client against a port nothing listens on.</summary>
    [Test]
    public async Task The_S3_store_fails_its_check_when_nothing_answers()
    {
        using var store = new S3FileStore(
            Options.Create(new Api.Files.FileOptions
            {
                Endpoint = "http://127.0.0.1:1",
                AccessKey = "test",
                SecretKey = "test-secret",
            }),
            NullLogger<S3FileStore>.Instance);
        using var timeout = new CancellationTokenSource(ReadinessCheck.Timeout);

        await Should.ThrowAsync<Exception>(() => store.CheckAsync(timeout.Token));
    }

    private static WebApplicationFactory<Program> WithFiles(ApiFactory factory, IFileStore files) =>
        factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<IFileStore>();
            services.AddSingleton(files);
        }));

    private static async Task ShouldAnswer(HttpClient client, HttpStatusCode status, string word)
    {
        var response = await client.GetAsync("/health/ready");

        response.StatusCode.ShouldBe(status);
        var body = await response.Content.ReadFromJsonAsync<Dictionary<string, string>>();
        body.ShouldNotBeNull().ShouldHaveSingleItem().Value.ShouldBe(word);
    }

    /// <summary>Once active, the database context points at a Postgres that is not there.</summary>
    private sealed class Outage
    {
        public bool Active { get; set; }

        public void BreakDatabase(IServiceCollection services)
        {
            var working = new DbContextOptionsBuilder<ElysionDbContext>()
                .UseInMemoryDatabase(Guid.NewGuid().ToString())
                .Options;
            var broken = new DbContextOptionsBuilder<ElysionDbContext>()
                .UseNpgsql("Host=127.0.0.1;Port=1;Database=elysion;Username=elysion;Password=unused")
                .Options;
            services.RemoveAll<ElysionDbContext>();
            services.AddScoped(_ => new ElysionDbContext(Active ? broken : working));
        }
    }

    private sealed class ManualTime : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = DateTimeOffset.UtcNow;

        public override DateTimeOffset GetUtcNow() => Now;
    }

    /// <summary>The in-memory store, with a check a test can break.</summary>
    private sealed class SwitchableFileStore : IFileStore
    {
        private readonly InMemoryFileStore _inner = new();

        public Func<Task> Check { get; set; } = () => Task.CompletedTask;

        public int Checks { get; private set; }

        public Task CheckAsync(CancellationToken cancellationToken)
        {
            Checks++;
            return Check();
        }

        public Task EnsureReadyAsync(CancellationToken cancellationToken) => _inner.EnsureReadyAsync(cancellationToken);

        public Task PutAsync(string key, Stream content, string contentType, CancellationToken cancellationToken) =>
            _inner.PutAsync(key, content, contentType, cancellationToken);

        public Task<StoredFile?> GetAsync(string key, CancellationToken cancellationToken) =>
            _inner.GetAsync(key, cancellationToken);

        public Task<bool> ExistsAsync(string key, CancellationToken cancellationToken) =>
            _inner.ExistsAsync(key, cancellationToken);

        public Task<int> CountAsync(string prefix, CancellationToken cancellationToken) =>
            _inner.CountAsync(prefix, cancellationToken);

        public Task<IReadOnlyList<string>> ListAsync(string prefix, CancellationToken cancellationToken) =>
            ((IFileStore)_inner).ListAsync(prefix, cancellationToken);

        public Task<IReadOnlyList<StoredObject>> ListObjectsAsync(string prefix, CancellationToken cancellationToken) =>
            _inner.ListObjectsAsync(prefix, cancellationToken);

        public Task DeleteAsync(string key, CancellationToken cancellationToken) =>
            _inner.DeleteAsync(key, cancellationToken);

        public Task DeletePrefixAsync(string prefix, CancellationToken cancellationToken) =>
            _inner.DeletePrefixAsync(prefix, cancellationToken);

        public Task CopyPrefixAsync(string sourcePrefix,
            string targetPrefix,
            CancellationToken cancellationToken) =>
            _inner.CopyPrefixAsync(sourcePrefix, targetPrefix, cancellationToken);
    }
}
