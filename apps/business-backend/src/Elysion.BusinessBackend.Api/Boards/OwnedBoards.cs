using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Entities;
using Elysion.BusinessBackend.Api.Identity;
using Elysion.BusinessBackend.Api.Quotas;

namespace Elysion.BusinessBackend.Api.Boards;

/// <summary>What every way to make a board shares: new, a duplicate, a version opened as a new board, the sample board.</summary>
internal static class OwnedBoards
{
    /// <summary>A board owned by <paramref name="owner"/>, with the explicit Owner membership that sharing lists will show.</summary>
    public static Board New(string name, ICurrentUser owner, DateTimeOffset now)
    {
        var board = Board.Create(Guid.CreateVersion7(), name, now, owner.Id);
        board.Memberships.Add(BoardMembership.Create(board.Id, owner.Id, BoardRole.Owner, now));
        return board;
    }

    public static async Task<bool> OverQuotaAsync(IBoardRepository boards,
        QuotaOptions limits,
        ICurrentUser user,
        CancellationToken cancellationToken) =>
        await boards.CountOwnedAsync(user.Id, cancellationToken) >= limits.MaxBoards;

    // Postgres keeps microseconds; without this the response to the create would show more digits than
    // every later read of the same board.
    public static DateTimeOffset TruncateToMicroseconds(DateTimeOffset value) =>
        new(value.Ticks - value.Ticks % 10, value.Offset);
}
