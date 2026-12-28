using Elysion.BusinessBackend.Api.Entities;

namespace Elysion.BusinessBackend.Api.Data.Repositories;

/// <summary>
/// Boards. Reads return detached copies unless the name says otherwise; <see cref="Add"/> and
/// <see cref="Remove"/> only stage a change, <see cref="IUnitOfWork.SaveChangesAsync"/> commits it.
/// </summary>
public interface IBoardRepository
{
    /// <summary>
    /// The boards a user is a member of or owns, and the boards of the rooms they are in, the most recently
    /// created first. A board without an owner and without that user's membership or room is not in the list.
    /// </summary>
    Task<IReadOnlyList<Board>> ListVisibleToAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>The same, only boards whose name contains <paramref name="query"/> (compared without regard to case); no query is all of them.</summary>
    Task<IReadOnlyList<Board>> ListVisibleToAsync(Guid userId, string? query, CancellationToken cancellationToken);

    /// <summary>
    /// The user's role on a board, or null when they have none (not a member, or no such board). The board's
    /// owner is an Owner even without a membership row, so a board is usable before anybody was invited. When
    /// the board is in a room, the user's role in the room counts too, and the higher of the two wins.
    /// </summary>
    Task<BoardRole?> GetRoleAsync(Guid boardId, Guid userId, CancellationToken cancellationToken);

    /// <summary>
    /// The roles on a board of the people with these identity-provider subjects, by the rules of <see cref="GetRoleAsync"/>, in a
    /// fixed number of queries. A subject that is not in the answer has none: no role, unknown, deactivated (#668), or no such board.
    /// </summary>
    Task<IReadOnlyDictionary<string, BoardRole>> GetRolesBySubjectAsync(Guid boardId,
        IReadOnlyCollection<string> subjects,
        CancellationToken cancellationToken);

    /// <summary>One board, or null. A copy that is not tracked: changes to it are not saved.</summary>
    Task<Board?> FindAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>How many boards a user owns (boards shared with them do not count).</summary>
    Task<int> CountOwnedAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>Whether a board with this id exists.</summary>
    Task<bool> ExistsAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>The ids of all boards: what the cleanup of the object store compares its keys with.</summary>
    Task<IReadOnlySet<Guid>> AllIdsAsync(CancellationToken cancellationToken);

    /// <summary>One board, or null, tracked: a change to it is saved by the next commit.</summary>
    Task<Board?> FindForUpdateAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>
    /// Takes the starter template <paramref name="templateId"/> off the board (#960) in one conditional update that commits at once:
    /// <c>true</c> for exactly one of two calls that arrive together, <c>false</c> when it is gone already.
    /// </summary>
    Task<bool> TryTakeStarterTemplateAsync(Guid id, Guid templateId, CancellationToken cancellationToken);

    /// <summary>
    /// Renames the board in one conditional update, only while it is still called <paramref name="expectedName"/> and is in
    /// <paramref name="expectedRoomId"/> (null: in no room): <c>false</c> when it has another state or is gone. Commits at
    /// once unless the caller has a transaction open.
    /// </summary>
    Task<bool> TryRenameAsync(Guid id,
        string? expectedName,
        Guid? expectedRoomId,
        string name,
        CancellationToken cancellationToken);

    /// <summary>The boards in a room, tracked: used to take them out of the room before it is deleted.</summary>
    Task<IReadOnlyList<Board>> ListInRoomForUpdateAsync(Guid roomId, CancellationToken cancellationToken);

    void Add(Board board);

    void Remove(Board board);
}
