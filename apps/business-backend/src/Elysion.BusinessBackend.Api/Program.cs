using Elysion.BusinessBackend.Api.Audit;
using Elysion.BusinessBackend.Api.Authorization;
using Elysion.BusinessBackend.Api.Boards;
using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Elements;
using Elysion.BusinessBackend.Api.Endpoints;
using Elysion.BusinessBackend.Api.Endpoints.Admin;
using Elysion.BusinessBackend.Api.Files;
using Elysion.BusinessBackend.Api.Graph;
using Elysion.BusinessBackend.Api.Health;
using Elysion.BusinessBackend.Api.Identity;
using Elysion.BusinessBackend.Api.Invitations;
using Elysion.BusinessBackend.Api.Logging;
using Elysion.BusinessBackend.Api.Members;
using Elysion.BusinessBackend.Api.Observability;
using Elysion.BusinessBackend.Api.Onboarding;
using Elysion.BusinessBackend.Api.Quotas;
using Elysion.BusinessBackend.Api.Snapshots;
using Elysion.BusinessBackend.Api.Voting;
using Elysion.BusinessBackend.Api.Webhooks;

using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);
// No `Server: Kestrel` banner (#781).
builder.WebHost.ConfigureKestrel(options => options.AddServerHeader = false);

// Serilog, JSON lines on stdout, one line per request (ADR 0025).
builder.AddElysionLogging();
// Traces over OTLP, only when an endpoint is set (#891).
builder.AddElysionTracing();

// Add services to the container.

// Learn more about configuring OpenAPI at https://aka.ms/aspnet/openapi
builder.Services.AddOpenApi();
// Keycloak access tokens are the only way in; endpoints that must stay open say so (docs/specs/identity.md).
builder.Services.AddElysionAuthentication();
builder.Services.AddBoardAuthorization();
// The files of boards (images) live in an S3-compatible store, not in the shared document (#702).
builder.Services.AddElysionFileStorage();

// What one person may keep: templates, boards (#777) and rooms (#1110).
builder.Services.AddOptions<OnboardingOptions>()
    .Configure<IConfiguration>((options, configuration) =>
        options.SampleBoardEnabled = configuration.GetValue(OnboardingOptions.SampleBoardEnabledSetting, true));
builder.Services.AddOptions<QuotaOptions>()
    .Configure<IConfiguration>((options, configuration) =>
    {
        options.MaxTemplates =
            configuration.GetValue(QuotaOptions.MaxTemplatesSetting, QuotaOptions.DefaultMaxTemplates);
        options.MaxTemplateCharacters = configuration.GetValue(QuotaOptions.MaxTemplateCharactersSetting,
            QuotaOptions.DefaultMaxTemplateCharacters);
        options.MaxBoards = configuration.GetValue(QuotaOptions.MaxBoardsSetting, QuotaOptions.DefaultMaxBoards);
        options.MaxRooms = configuration.GetValue(QuotaOptions.MaxRoomsSetting, QuotaOptions.DefaultMaxRooms);
    })
    .ValidateDataAnnotations()
    .ValidateOnStart();

builder.Services.AddDbContext<ElysionDbContext>(options =>
    options.UseNpgsql(builder.Configuration.GetConnectionString("Elysion"))
        .AddInterceptors(new CommandCountInterceptor()));

// Endpoints depend on these, not on the DbContext (ADR 0015). The unit of work is the same scoped context.
builder.Services.AddScoped<IUnitOfWork>(services => services.GetRequiredService<ElysionDbContext>());
builder.Services.AddScoped<IBoardRepository, BoardRepository>();
builder.Services.AddScoped<IBoardDocumentRepository, BoardDocumentRepository>();
builder.Services.AddScoped<IBoardFileRepository, BoardFileRepository>();
// Files that no board or version uses are removed every night (ADR 0039).
builder.Services.AddSingleton<BoardFileCleanupService>();
builder.Services.AddHostedService(services => services.GetRequiredService<BoardFileCleanupService>());
builder.Services.AddScoped<IBoardUserStateRepository, BoardUserStateRepository>();
builder.Services.AddScoped<IBoardSnapshotRepository, BoardSnapshotRepository>();
// Versions of a board (ADR 0032): made on request and on realtime saves, expired every night.
builder.Services.AddScoped<BoardSnapshotService>();
builder.Services.AddSingleton<SnapshotCleanupService>();
builder.Services.AddHostedService(services => services.GetRequiredService<SnapshotCleanupService>());
builder.Services.AddScoped<IVotingRepository, VotingRepository>();
builder.Services.AddScoped<IUserRepository, UserRepository>();
builder.Services.AddScoped<IAccessTokenRepository, AccessTokenRepository>();
builder.Services.AddScoped<IGroupRepository, GroupRepository>();
builder.Services.AddScoped<IGroupSyncRepository, GroupSyncRepository>();
builder.Services.AddScoped<IAdminRepository, AdminRepository>();
builder.Services.AddScoped<IOwnershipRepository, OwnershipRepository>();
builder.Services.AddScoped<UserLifecycleService>();

// Who changed who may see what (#669): entries are staged on the request's unit of work, and the oldest are removed every night.
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<IAuditLog, AuditLog>();
builder.Services.AddScoped<IAuditRepository, AuditRepository>();
builder.Services.AddOptions<AuditOptions>()
    .Configure<IConfiguration>((options, configuration) =>
        options.RetentionDays = configuration.GetValue(AuditOptions.RetentionDaysSetting,
            AuditOptions.DefaultRetentionDays))
    .ValidateDataAnnotations()
    .ValidateOnStart();
builder.Services.AddHostedService<AuditRetentionService>();
builder.Services.AddMemoryCache();
builder.Services.AddScoped<IInvitationRepository, InvitationRepository>();
builder.Services.AddScoped<InvitationService>();
builder.Services.AddScoped<IMembershipRepository, MembershipRepository>();
builder.Services.AddScoped<IRoomRepository, RoomRepository>();
builder.Services.AddScoped<IRoomMembershipRepository, RoomMembershipRepository>();
builder.Services.AddScoped<ITemplateRepository, TemplateRepository>();
builder.Services.AddScoped<BoardMemberService>();
builder.Services.AddScoped<BoardCreationService>();

// Webhooks (ADR 0033, #853): events are staged in the outbox with the change, and a worker on every instance sends them.
builder.Services.AddOptions<WebhookOptions>()
    .Configure<IConfiguration>((options, configuration) =>
    {
        options.AllowHttp = configuration.GetValue(WebhookOptions.AllowHttpSetting, false);
        options.AllowPrivateNetworks = configuration.GetValue(WebhookOptions.AllowPrivateNetworksSetting, false);
        options.WorkerEnabled = configuration.GetValue(WebhookOptions.WorkerEnabledSetting, true);
    });
builder.Services.AddScoped<IWebhookRepository, WebhookRepository>();
builder.Services.AddScoped<IWebhookEvents, WebhookEvents>();
builder.Services.AddSingleton<IWebhookHostResolver, DnsWebhookHostResolver>();
builder.Services.AddHttpClient<IWebhookSender, WebhookSender>(client => client.Timeout = WebhookSender.Timeout)
    .ConfigurePrimaryHttpMessageHandler(services => WebhookHttpHandler.Create(
        services.GetRequiredService<Microsoft.Extensions.Options.IOptions<WebhookOptions>>().Value,
        services.GetRequiredService<IWebhookHostResolver>()));
builder.Services.AddSingleton<WebhookDeliveryService>();
builder.Services.AddHostedService(services => services.GetRequiredService<WebhookDeliveryService>());
builder.Services.AddScoped<RoomMemberService>();

// The caller as a local user, provisioned from the token once per authenticated request.
builder.Services.AddScoped<UserProvisioningService>();
builder.Services.AddScoped<CurrentUserAccessor>();
builder.Services.AddScoped<ICurrentUser>(services => services.GetRequiredService<CurrentUserAccessor>());

builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<ReadinessCheck>();

// The realtime service is told about every change of a voting so the other clients see it at once (ADR 0029).
builder.Services.AddOptions<RealtimeOptions>()
    .Configure<IConfiguration>((options, configuration) =>
        options.Url = configuration[RealtimeOptions.UrlSetting] ?? "");
builder.Services.AddHttpClient<IVotingNotifier, HttpVotingNotifier>();
builder.Services.AddHttpClient<IRealtimeBoardSaver, HttpRealtimeBoardSaver>();
builder.Services.AddHttpClient<IRealtimeBoardRestorer, HttpRealtimeBoardRestorer>();
builder.Services.AddHttpClient<IRealtimeElementWriter, HttpRealtimeElementWriter>();

// The optional second source of group members: Microsoft Graph reads the linked groups (#667). Off unless tenant, client and secret are set.
builder.Services.AddOptions<GraphOptions>()
    .Configure<IConfiguration>((options, configuration) =>
    {
        options.TenantId = configuration[GraphOptions.TenantIdSetting] ?? "";
        options.ClientId = configuration[GraphOptions.ClientIdSetting] ?? "";
        options.ClientSecret = configuration[GraphOptions.ClientSecretSetting] ?? "";
        options.Authority = configuration[GraphOptions.AuthoritySetting] is { Length: > 0 } authority
            ? authority
            : GraphOptions.DefaultAuthority;
        options.BaseUrl = configuration[GraphOptions.BaseUrlSetting] is { Length: > 0 } baseUrl
            ? baseUrl
            : GraphOptions.DefaultBaseUrl;
        options.Interval = GraphOptions.ParseInterval(configuration[GraphOptions.SyncIntervalSetting]);
    });
builder.Services.AddHttpClient<IGraphClient, HttpGraphClient>(client => client.Timeout = TimeSpan.FromSeconds(30));
builder.Services.AddScoped<GraphGroupSync>();
builder.Services.AddHostedService<GraphSyncService>();

var app = builder.Build();

// The containers of the dev stack start against an empty database: with Database:MigrateOnStartup the
// app applies the migrations itself. Off by default; the tests use a provider without migrations.
// `--migrate` applies them and exits without serving: the Helm chart runs it once, as a job before an install or upgrade,
// so that several replicas never migrate at the same time.
var migrateOnly = args.Contains("--migrate");
if (migrateOnly || app.Configuration.GetValue<bool>("Database:MigrateOnStartup"))
{
    using var scope = app.Services.CreateScope();
    scope.ServiceProvider.GetRequiredService<ElysionDbContext>().Database.Migrate();
}

if (migrateOnly)
{
    return;
}

// Configure the HTTP request pipeline.
if (app.Environment.IsDevelopment())
{
    app.MapOpenApi().AllowAnonymous();
}

// The request id first, so that every line of the request carries it; then the one line per request.
app.UseElysionRequestId();

app.UseHttpsRedirection();

// After routing is known (the route pattern is a label), before authentication so refused requests count too.
app.UseElysionHttpMetrics();

// Authentication has to run first: authorization only looks at the user it has established.
app.UseAuthentication();
app.UseMiddleware<UserIdLogMiddleware>();
app.UseMiddleware<UserProvisioningMiddleware>();
app.UseAuthorization();

app.MapHealthEndpoints();
app.MapElysionMetrics();
app.MapBoardEndpoints();
app.MapOnboardingEndpoints();
app.MapBoardMemberEndpoints();
app.MapRoomEndpoints();
app.MapRoomMemberEndpoints();
app.MapRoomGroupEndpoints();
app.MapGroupEndpoints();
app.MapUserEndpoints();
app.MapAccessTokenEndpoints();
app.MapAdminEndpoints();
app.MapHistoryEndpoints();
app.MapBoardDocumentEndpoints();
app.MapBoardCommentEventEndpoints();
app.MapBoardAccessEndpoints();
app.MapBoardFileEndpoints();
app.MapBoardFileReferenceEndpoints();
app.MapBoardThumbnailEndpoints();
app.MapBoardSnapshotEndpoints();
app.MapBoardElementEndpoints();
app.MapBoardUserStateEndpoints();
app.MapVotingEndpoints();
app.MapInvitationEndpoints();
app.MapTemplateEndpoints();
app.MapWebhookEndpoints();

app.Run();

// Lets the test project host the app (WebApplicationFactory<Program>).
public partial class Program;
