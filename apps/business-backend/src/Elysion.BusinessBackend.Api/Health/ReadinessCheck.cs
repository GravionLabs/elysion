using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Files;

namespace Elysion.BusinessBackend.Api.Health;

/// <summary>
/// Whether this instance can serve (#1092): Postgres and the object store answer. One check at a time, shared by
/// everybody who asks meanwhile, with a short timeout, and its result kept for a few seconds, so probes add no load.
/// </summary>
public sealed partial class ReadinessCheck(
    IServiceScopeFactory scopes,
    IFileStore files,
    TimeProvider time,
    ILogger<ReadinessCheck> logger)
{
    public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(2);
    public static readonly TimeSpan CacheDuration = TimeSpan.FromSeconds(5);

    private readonly Lock _gate = new();
    private Task<bool>? _current;
    private DateTimeOffset _expiresAt;
    private bool _ready = true;

    public Task<bool> IsReadyAsync()
    {
        lock (_gate)
        {
            if (_current is null || (_current.IsCompleted && time.GetUtcNow() >= _expiresAt))
            {
                // Not the caller's token: a probe that gives up must not spoil the result the next one gets.
                _current = Task.Run(CheckAsync);
            }

            return _current;
        }
    }

    private async Task<bool> CheckAsync()
    {
        var results = await Task.WhenAll(
            AnswersAsync("Postgres", CheckDatabaseAsync),
            AnswersAsync("the object store", files.CheckAsync));
        var ready = results.All(answered => answered);

        // One line per change, not one per probe.
        if (ready && !_ready)
        {
            Recovered(logger);
        }

        _ready = ready;
        _expiresAt = time.GetUtcNow() + CacheDuration;
        return ready;
    }

    private async Task<bool> AnswersAsync(string dependency, Func<CancellationToken, Task> check)
    {
        using var timeout = new CancellationTokenSource(Timeout);
        try
        {
            // WaitAsync: the bound holds also for a client that does not look at its token.
            await check(timeout.Token).WaitAsync(timeout.Token);
            return true;
        }
#pragma warning disable CA1031 // whatever a dependency throws, it did not answer
        catch (Exception e)
#pragma warning restore CA1031
        {
            if (_ready)
            {
                // The type only: a message may name a host or a connection string (ADR 0025).
                Unreachable(logger, dependency, e.GetType().Name);
            }

            return false;
        }
    }

    private async Task CheckDatabaseAsync(CancellationToken cancellationToken)
    {
        await using var scope = scopes.CreateAsyncScope();
        var database = scope.ServiceProvider.GetRequiredService<ElysionDbContext>().Database;
        if (!await database.CanConnectAsync(cancellationToken))
        {
            throw new InvalidOperationException("The database refused the connection.");
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Not ready: {Dependency} cannot be reached ({Reason})")]
    private static partial void Unreachable(ILogger logger, string dependency, string reason);

    [LoggerMessage(Level = LogLevel.Information, Message = "Ready again")]
    private static partial void Recovered(ILogger logger);
}
