using Ardalis.GuardClauses;

using Elysion.BusinessBackend.Api.Authorization;
using Elysion.BusinessBackend.Api.Entities;

using Microsoft.EntityFrameworkCore;

namespace Elysion.BusinessBackend.Api.Data.Repositories;

public sealed class BoardRepository(ElysionDbContext db) : IBoardRepository
{
    public Task<IReadOnlyList<Board>> ListVisibleToAsync(Guid userId, CancellationToken cancellationToken) =>
        ListVisibleToAsync(userId, null, cancellationToken);

    public async Task<IReadOnlyList<Board>> ListVisibleToAsync(
        Guid userId,
        string? query,
        CancellationToken cancellationToken)
    {
        Guard.Against.Default(userId);
        var needle = query?.Trim().ToLowerInvariant();
        // Visible: the user's own and shared boards, and the boards of the rooms they are in (ADR 0019).
        return await db.Boards
            .AsNoTracking()
            .Where(board => board.OwnerId == userId
                            || board.Memberships.Any(m => m.UserId == userId)
                            || (board.RoomId != null
                                && db.Rooms.Any(room => room.Id == board.RoomId
                                                        && (room.OwnerId == userId
                                                            || room.Memberships.Any(m => m.UserId == userId)
                                                            // A group of the person's has a role in the room (ADR 0027): the same query.
                                                            || db.RoomGroupMemberships.Any(rg => rg.RoomId == room.Id
                                                                && db.GroupMemberships.Any(gm =>
                                                                    gm.GroupId == rg.GroupId
                                                                    && gm.UserId == userId))))))
#pragma warning disable CA1862 // `string.Contains(string, StringComparison)` is not translated by EF Core; this form is
            .Where(board => string.IsNullOrEmpty(needle) || board.Name.ToLower().Contains(needle))
#pragma warning restore CA1862
            .OrderByDescending(board => board.CreatedAt)
            .ToListAsync(cancellationToken);
    }

    public async Task<BoardRole?> GetRoleAsync(Guid boardId, Guid userId, CancellationToken cancellationToken)
    {
        Guard.Against.Default(boardId);
        Guard.Against.Default(userId);
        var board = await db.Boards
            .AsNoTracking()
            .Where(b => b.Id == boardId)
            .Select(b => new
            {
                b.OwnerId,
                b.RoomId,
                Role = b.Memberships.Where(m => m.UserId == userId).Select(m => (BoardRole?)m.Role).FirstOrDefault()
            })
            .FirstOrDefaultAsync(cancellationToken);
        if (board is null)
        {
            return null;
        }

        var own = board.OwnerId == userId ? BoardRole.Owner : board.Role;
        if (board.RoomId is not { } roomId)
        {
            return own;
        }

        // The room's role adds to the board's own; the higher one counts. Leaving a room never takes away a role
        // the person was given on the board itself.
        var room = await db.Rooms
            .AsNoTracking()
            .Where(r => r.Id == roomId)
            .Select(r => new
            {
                r.OwnerId,
                Role = r.Memberships.Where(m => m.UserId == userId).Select(m => (BoardRole?)m.Role).FirstOrDefault(),
                GroupRoles = db.RoomGroupMemberships
                    .Where(rg => rg.RoomId == r.Id
                                 && db.GroupMemberships.Any(gm => gm.GroupId == rg.GroupId && gm.UserId == userId))
                    .Select(rg => rg.Role)
                    .ToList()
            })
            .FirstOrDefaultAsync(cancellationToken);
        var viaRoom = room is null ? null : room.OwnerId == userId ? BoardRole.Owner : room.Role;
        if (room is not null)
        {
            // The roles of the person's groups in the room count like the room's own: the highest of all wins.
            viaRoom = room.GroupRoles.Aggregate(viaRoom, (best, role) => Higher(best, role));
        }

        return Higher(own, viaRoom);
    }

    private static BoardRole? Higher(BoardRole? first, BoardRole? second)
    {
        if (first is null)
        {
            return second;
        }

        return second is { } other && BoardPolicies.Rank(other) > BoardPolicies.Rank(first.Value) ? other : first;
    }

    public async Task<Board?> FindAsync(Guid id, CancellationToken cancellationToken)
    {
        Guard.Against.Default(id);
        return await db.Boards.AsNoTracking().FirstOrDefaultAsync(board => board.Id == id, cancellationToken);
    }

    public async Task<int> CountOwnedAsync(Guid userId, CancellationToken cancellationToken)
    {
        Guard.Against.Default(userId);
        return await db.Boards.AsNoTracking().CountAsync(board => board.OwnerId == userId, cancellationToken);
    }

    public async Task<bool> ExistsAsync(Guid id, CancellationToken cancellationToken)
    {
        Guard.Against.Default(id);
        return await db.Boards.AnyAsync(board => board.Id == id, cancellationToken);
    }

    public async Task<IReadOnlySet<Guid>> AllIdsAsync(CancellationToken cancellationToken) =>
        await db.Boards.AsNoTracking().Select(board => board.Id).ToHashSetAsync(cancellationToken);

    public async Task<Board?> FindForUpdateAsync(Guid id, CancellationToken cancellationToken)
    {
        Guard.Against.Default(id);
        return await db.Boards.FirstOrDefaultAsync(board => board.Id == id, cancellationToken);
    }

    public async Task<bool> TryTakeStarterTemplateAsync(Guid id, Guid templateId, CancellationToken cancellationToken)
    {
        Guard.Against.Default(id);
        var changed = await db.Boards
            .Where(board => board.Id == id && board.StarterTemplateId == templateId)
            .ExecuteUpdateAsync(set => set.SetProperty(board => board.StarterTemplateId, (Guid?)null),
                cancellationToken);
        return changed == 1;
    }

    public async Task<bool> TryRenameAsync(Guid id,
        string? expectedName,
        Guid? expectedRoomId,
        string name,
        CancellationToken cancellationToken)
    {
        Guard.Against.Default(id);
        Guard.Against.NullOrWhiteSpace(name);
        var changed = await db.Boards
            .Where(board => board.Id == id && board.Name == expectedName && board.RoomId == expectedRoomId)
            .ExecuteUpdateAsync(set => set.SetProperty(board => board.Name, name), cancellationToken);
        return changed == 1;
    }

    public async Task<IReadOnlyList<Board>> ListInRoomForUpdateAsync(Guid roomId, CancellationToken cancellationToken)
    {
        Guard.Against.Default(roomId);
        return await db.Boards.Where(board => board.RoomId == roomId).ToListAsync(cancellationToken);
    }

    public void Add(Board board) => db.Boards.Add(Guard.Against.Null(board));

    public void Remove(Board board) => db.Boards.Remove(Guard.Against.Null(board));
}
