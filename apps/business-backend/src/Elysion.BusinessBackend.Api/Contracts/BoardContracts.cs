using Elysion.BusinessBackend.Api.Entities;

namespace Elysion.BusinessBackend.Api.Contracts;

/// <summary>A board as the API returns it. The entity itself is never exposed.</summary>
public sealed record BoardDto(
    Guid Id,
    string Name,
    DateTimeOffset CreatedAt,
    Guid? RoomId,
    DateTimeOffset? ThumbnailUpdatedAt = null,
    DateTimeOffset? LastOpenedAt = null,
    bool IsFavorite = false,
    Guid? StarterTemplateId = null,
    DateTimeOffset? ContentUpdatedAt = null)
{
    /// <summary>Whether the board has a preview picture (<c>GET /boards/{id}/thumbnail</c>).</summary>
    public bool HasThumbnail => ThumbnailUpdatedAt is not null;

    public static BoardDto From(Board board) =>
        new(board.Id,
            board.Name,
            board.CreatedAt,
            board.RoomId,
            board.ThumbnailUpdatedAt,
            StarterTemplateId: board.StarterTemplateId);

    /// <summary>The board as one person sees it: with when they last opened it (<c>LastOpenedAt</c>) and their star (<c>IsFavorite</c>).</summary>
    public static BoardDto From(Board board, BoardUserState state) =>
        From(board) with { LastOpenedAt = state.LastOpenedAt, IsFavorite = state.IsFavorite };
}

/// <summary>
/// Body for creating a board. The name is checked and trimmed by the endpoint. Optional: the template whose content it gets, the
/// language of a built-in template (<c>en</c>, the default, or <c>de</c>), and the room it is made in.
/// </summary>
public sealed record CreateBoardRequest(
    string? Name,
    Guid? TemplateId = null,
    string? Language = null,
    Guid? RoomId = null);

/// <summary>
/// Body for renaming a board. With <paramref name="Expected"/>, the board is renamed only while it still has that state;
/// without it, whatever it is called now.
/// </summary>
public sealed record RenameBoardRequest(string? Name, ExpectedBoardState? Expected = null);

/// <summary>The name and the room (null: none) a board must still have for a rename, as the caller read them.</summary>
public sealed record ExpectedBoardState(string? Name, Guid? RoomId);

/// <summary>Body of <c>POST /boards/sample</c>: the interface language (<c>en</c> or <c>de</c>), which names the board.</summary>
public sealed record SampleBoardRequest(string? Language);

/// <summary>The template a board's canvas is to start with (<c>DELETE /boards/{id}/starter-template</c>).</summary>
public sealed record StarterTemplateDto(Guid TemplateId);
