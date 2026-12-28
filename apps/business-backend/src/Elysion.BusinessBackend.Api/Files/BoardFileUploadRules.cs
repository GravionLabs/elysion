using Microsoft.Net.Http.Headers;

namespace Elysion.BusinessBackend.Api.Files;

/// <summary>What is wrong with an upload.</summary>
public enum UploadProblem
{
    Invalid,
    UnsupportedType,
    TooLarge,
    BoardFull,
}

/// <summary>Why an upload is refused; <paramref name="Field"/> names what is wrong in an invalid one.</summary>
public sealed record UploadRefusal(UploadProblem Problem, string Message = "", string Field = "");

/// <summary>
/// What a file of a board must be to be stored (#702, ADR 0039). The checks come in the order of the methods, so that
/// nothing is read or counted for an upload that is refused before.
/// </summary>
public static class BoardFileUploadRules
{
    /// <summary>
    /// What the headers say, before the body is read; returns null when they pass, with the declared image type in
    /// <paramref name="type"/>.
    /// </summary>
    public static UploadRefusal? CheckRequest(string fileId,
        string? contentType,
        long? contentLength,
        long maxFileBytes,
        out string type)
    {
        type = MediaTypeHeaderValue.TryParse(contentType, out var parsed) ? parsed.MediaType.Value ?? "" : "";
        if (!FileTypes.IsValidFileId(fileId))
        {
            return new(UploadProblem.Invalid,
                "The file id must be 8 to 64 letters, digits, '-' or '_'.",
                "fileId");
        }

        if (!FileTypes.IsAllowed(type))
        {
            return new(UploadProblem.UnsupportedType);
        }

        return contentLength > maxFileBytes ? TooLarge(maxFileBytes) : null;
    }

    /// <summary>
    /// The body as read, at most one byte over the limit: that tells a file that fits from one that does not, whatever
    /// the headers said.
    /// </summary>
    public static UploadRefusal? CheckContent(ReadOnlySpan<byte> content, string type, long maxFileBytes)
    {
        if (content.Length > maxFileBytes)
        {
            return TooLarge(maxFileBytes);
        }

        return content.IsEmpty || FileTypes.Sniff(content) != type
            ? new(UploadProblem.Invalid, $"The content is not a {type} image.", "content")
            : null;
    }

    /// <summary>The limit on everything a board stores, used and unused together.</summary>
    public static UploadRefusal? CheckStored(int stored, int maxFilesPerBoard)
    {
        var mostStored = maxFilesPerBoard * FileOptions.StoredFilesPerUsedFile;
        return stored >= mostStored
            ? new(UploadProblem.BoardFull, $"A board stores at most {mostStored} files, used and unused together.")
            : null;
    }

    /// <summary>The limit on what the canvas uses; every stored file counts while the board has no report.</summary>
    public static UploadRefusal? CheckUsed(int used, int maxFilesPerBoard) =>
        used >= maxFilesPerBoard
            ? new(UploadProblem.BoardFull, $"A board holds at most {maxFilesPerBoard} files.")
            : null;

    private static UploadRefusal TooLarge(long limit) =>
        new(UploadProblem.TooLarge, $"A file is at most {limit} bytes.");
}
