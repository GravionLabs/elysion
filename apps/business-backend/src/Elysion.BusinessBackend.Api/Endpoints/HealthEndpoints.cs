using Elysion.BusinessBackend.Api.Health;

namespace Elysion.BusinessBackend.Api.Endpoints;

public static class HealthEndpoints
{
    public static IEndpointRouteBuilder MapHealthEndpoints(this IEndpointRouteBuilder routes)
    {
        // Liveness: static, so that an outage of a dependency restarts nothing.
        routes.MapGet("/health", () => TypedResults.Ok(new { status = "ok" }))
            .AllowAnonymous() // container health checks carry no token
            .WithName("GetHealth")
            .WithTags("Health");
        // Readiness: 503 while Postgres or the object store cannot be reached. Which one is in the log, not in the answer.
        routes.MapGet("/health/ready",
                async (ReadinessCheck readiness) =>
                    await readiness.IsReadyAsync()
                        ? Results.Ok(new { status = "ok" })
                        : Results.Json(new { status = "unavailable" },
                            statusCode: StatusCodes.Status503ServiceUnavailable))
            .AllowAnonymous()
            .WithName("GetReadiness")
            .WithTags("Health");
        return routes;
    }
}
