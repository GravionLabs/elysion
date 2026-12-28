using Ardalis.GuardClauses;

using Elysion.BusinessBackend.Api.Authorization;
using Elysion.BusinessBackend.Api.Entities;

using Microsoft.EntityFrameworkCore;

namespace Elysion.BusinessBackend.Api.Data.Repositories;

public sealed class RoomRepository(ElysionDbContext db) : IRoomRepository
{
    public async Task<IReadOnlyList<RoomWithRole>> ListVisibleToAsync(Guid userId, CancellationToken cancellationToken)
    {
        Guard.Against.Default(userId);
        var rooms = await db.Rooms
            .AsNoTracking()
            .Where(room => room.OwnerId == userId
                           || room.Memberships.Any(m => m.UserId == userId)
                           || db.RoomGroupMemberships.Any(rg => rg.RoomId == room.Id
                                                                && db.GroupMemberships.Any(gm =>
                                                                    gm.GroupId == rg.GroupId
                                                                    && gm.UserId == userId)))
            .OrderBy(room => room.Name)
            .ThenBy(room => room.CreatedAt)
            .Select(room => new
            {
                Room = room,
                Role = room.Memberships.Where(m => m.UserId == userId).Select(m => (BoardRole?)m.Role).FirstOrDefault(),
                GroupRoles = db.RoomGroupMemberships
                    .Where(rg => rg.RoomId == room.Id
                                 && db.GroupMemberships.Any(gm => gm.GroupId == rg.GroupId && gm.UserId == userId))
                    .Select(rg => rg.Role)
                    .ToList()
            })
            .ToListAsync(cancellationToken);
        // Every listed room gives the user a role (the filter above); the fallback only keeps the compiler honest.
        return rooms
            .Select(r => new RoomWithRole(r.Room,
                EffectiveRole(r.Room.OwnerId, userId, r.Role, r.GroupRoles) ?? BoardRole.Viewer))
            .ToList();
    }

    public async Task<BoardRole?> GetRoleAsync(Guid roomId, Guid userId, CancellationToken cancellationToken)
    {
        Guard.Against.Default(roomId);
        Guard.Against.Default(userId);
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
        return room is null ? null : EffectiveRole(room.OwnerId, userId, room.Role, room.GroupRoles);
    }

    public async Task<Room?> FindAsync(Guid id, CancellationToken cancellationToken)
    {
        Guard.Against.Default(id);
        return await db.Rooms.AsNoTracking().FirstOrDefaultAsync(room => room.Id == id, cancellationToken);
    }

    public async Task<Room?> FindForUpdateAsync(Guid id, CancellationToken cancellationToken)
    {
        Guard.Against.Default(id);
        return await db.Rooms.FirstOrDefaultAsync(room => room.Id == id, cancellationToken);
    }

    public async Task<int> CountOwnedAsync(Guid userId, CancellationToken cancellationToken)
    {
        Guard.Against.Default(userId);
        return await db.Rooms.AsNoTracking().CountAsync(room => room.OwnerId == userId, cancellationToken);
    }

    public void Add(Room room) => db.Rooms.Add(Guard.Against.Null(room));

    public void Remove(Room room) => db.Rooms.Remove(Guard.Against.Null(room));

    private static BoardRole? EffectiveRole(Guid? ownerId,
        Guid userId,
        BoardRole? own,
        IEnumerable<BoardRole> groupRoles)
    {
        if (ownerId == userId)
        {
            return BoardRole.Owner;
        }

        // The person's own role and the roles of their groups (ADR 0027): the highest one counts.
        return groupRoles.Aggregate(own,
            (best, role) => best is null || BoardPolicies.Rank(role) > BoardPolicies.Rank(best.Value) ? role : best);
    }
}
