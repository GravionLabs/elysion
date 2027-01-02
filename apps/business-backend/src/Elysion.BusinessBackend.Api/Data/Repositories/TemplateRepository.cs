using Ardalis.GuardClauses;

using Elysion.BusinessBackend.Api.Entities;

using Microsoft.EntityFrameworkCore;

namespace Elysion.BusinessBackend.Api.Data.Repositories;

public sealed class TemplateRepository(ElysionDbContext db) : ITemplateRepository
{
    public async Task<IReadOnlyList<Template>> ListVisibleToAsync(Guid userId,
        string? language,
        CancellationToken cancellationToken)
    {
        Guard.Against.Default(userId);
        var owned = await OwnedBy(userId)
            .AsNoTracking()
            .OrderBy(t => t.Name) // by the database's collation
            .Select(t => new Template
            {
                Id = t.Id,
                Name = t.Name,
                Description = t.Description,
                Scene = string.Empty, // not loaded
                IsBuiltIn = t.IsBuiltIn,
                CreatedAt = t.CreatedAt,
                OwnerId = t.OwnerId,
            })
            .ToListAsync(cancellationToken);
        return [.. BuiltInTemplates.In(language), .. owned];
    }

    public async Task<Template?> FindVisibleAsync(Guid id,
        Guid userId,
        string? language,
        CancellationToken cancellationToken)
    {
        Guard.Against.Default(userId);
        // Tracked: Remove after it needs the entity the context knows.
        return BuiltInTemplates.Find(id, language)
               ?? await OwnedBy(userId).FirstOrDefaultAsync(t => t.Id == id, cancellationToken);
    }

    public async Task<(int Count, long Characters)> OwnedUsageAsync(Guid userId, CancellationToken cancellationToken)
    {
        Guard.Against.Default(userId);
        var owned = OwnedBy(userId).AsNoTracking();
        var count = await owned.CountAsync(cancellationToken);
        var characters = count == 0 ? 0L : await owned.SumAsync(t => (long)t.Scene.Length, cancellationToken);
        return (count, characters);
    }

    public void Add(Template template)
    {
        GuardUserTemplate(template);
        db.Templates.Add(template);
    }

    public void Remove(Template template)
    {
        GuardUserTemplate(template);
        db.Templates.Remove(template);
    }

    /// <summary>
    /// The one query on the table. It leaves out the built-in rows that releases before #1365 seeded: they stay for an
    /// instance of such a release, and the catalog has these templates already.
    /// </summary>
    private IQueryable<Template> OwnedBy(Guid userId) =>
        db.Templates.Where(t => !t.IsBuiltIn && t.OwnerId == userId);

    private static void GuardUserTemplate(Template template)
    {
        Guard.Against.Null(template);
        Guard.Against.InvalidInput(template,
            nameof(template),
            t => !t.IsBuiltIn && BuiltInTemplates.Find(t.Id) is null,
            "A built-in template is neither stored nor removed.");
    }
}
