using Elysion.BusinessBackend.Api.Entities;

namespace Elysion.BusinessBackend.Api.Data.Repositories;

/// <summary>
/// Templates. A user sees the built-in ones, which come from <see cref="BuiltInTemplates"/>, and their own, which are the
/// only ones in the database that count. <see cref="Add"/> and <see cref="Remove"/> take a user's template and only stage a
/// change, <see cref="IUnitOfWork.SaveChangesAsync"/> commits it.
/// </summary>
public interface ITemplateRepository
{
    /// <summary>
    /// The templates a user can see, built-in first, then by name. A user's own come without their scenes: those can be
    /// large. Only the built-in ones depend on <paramref name="language"/> (<see cref="BuiltInTemplates.In"/>).
    /// </summary>
    Task<IReadOnlyList<Template>> ListVisibleToAsync(Guid userId, string? language, CancellationToken cancellationToken);

    /// <summary>
    /// One template with its scene, a built-in one in <paramref name="language"/>, or null when there is none or the user
    /// cannot see it.
    /// </summary>
    Task<Template?> FindVisibleAsync(Guid id, Guid userId, string? language, CancellationToken cancellationToken);

    /// <summary>How many templates a user has made and how many characters their scenes hold together.</summary>
    Task<(int Count, long Characters)> OwnedUsageAsync(Guid userId, CancellationToken cancellationToken);

    void Add(Template template);

    void Remove(Template template);
}
