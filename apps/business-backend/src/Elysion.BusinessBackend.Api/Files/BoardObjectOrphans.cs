namespace Elysion.BusinessBackend.Api.Files;

/// <summary>Which files and thumbnails in the object store belong to no board any more (#1102).</summary>
public static class BoardObjectOrphans
{
    /// <summary>
    /// How old an object must be to count: duplicating a board writes the thumbnail of the copy before the row of the board.
    /// </summary>
    public static readonly TimeSpan GracePeriod = TimeSpan.FromHours(24);

    /// <summary>
    /// The keys of the objects that are older than <see cref="GracePeriod"/> and whose board is not in
    /// <paramref name="boards"/>. An object of unknown age and a key this service does not write are never among them.
    /// </summary>
    public static IReadOnlyList<string> Choose(IEnumerable<StoredObject> objects,
        IReadOnlySet<Guid> boards,
        DateTimeOffset now) =>
        objects.Where(o => o.LastModified < now - GracePeriod
                           && BoardOf(o.Key) is { } board
                           && !boards.Contains(board))
            .Select(o => o.Key)
            .ToList();

    /// <summary>The board of a file or thumbnail, or <c>null</c> when the key is not exactly one this service writes.</summary>
    private static Guid? BoardOf(string key)
    {
        var parts = key.Split('/');
        var id = parts switch
        {
            ["boards", var board, _] => board,
            ["thumbnails", var picture] => Path.GetFileNameWithoutExtension(picture),
            _ => null,
        };
        if (!Guid.TryParse(id, out var boardId))
        {
            return null;
        }

        // Built again from what was read: another spelling of the id or another ending is another key.
        var isOurs = parts.Length == 3
            ? FileTypes.IsValidFileId(parts[2]) && key == FileTypes.Prefix(boardId) + parts[2]
            : key == FileTypes.ThumbnailKey(boardId);
        return isOurs ? boardId : null;
    }
}
