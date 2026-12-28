using Elysion.BusinessBackend.Api.Files;

using Shouldly;

namespace Elysion.BusinessBackend.Tests.Files;

/// <summary>What a file of a board must be to be stored (#702, ADR 0039).</summary>
[Category("UnitTest")]
public class BoardFileUploadRulesTests
{
    private const string FileId = "0123456789abcdef";
    private const long Limit = 12;

    private static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4];

    private static UploadRefusal? CheckRequest(string fileId = FileId,
        string? contentType = "image/png",
        long? contentLength = Limit) =>
        BoardFileUploadRules.CheckRequest(fileId, contentType, contentLength, Limit, out _);

    [TestCase("image/png", "image/png")]
    [TestCase("image/jpeg; charset=binary", "image/jpeg")]
    public void The_declared_type_is_read_without_its_parameters(string contentType, string expected)
    {
        BoardFileUploadRules.CheckRequest(FileId, contentType, 1, Limit, out var type).ShouldBeNull();

        type.ShouldBe(expected);
    }

    [TestCase("")]
    [TestCase("short")]
    [TestCase("has.dot.in.it.0000")]
    [TestCase("space space space")]
    [TestCase("a123456789b123456789c123456789d123456789e123456789f123456789g1234")]
    public void A_file_id_that_is_not_an_id_is_invalid(string fileId) =>
        CheckRequest(fileId, "text/html", Limit + 1)
            .ShouldBe(new UploadRefusal(UploadProblem.Invalid,
                "The file id must be 8 to 64 letters, digits, '-' or '_'.",
                "fileId"));

    [TestCase(null)]
    [TestCase("")]
    [TestCase("not a type")]
    [TestCase("image/svg+xml")]
    [TestCase("text/html")]
    [TestCase("application/octet-stream")]
    public void A_type_that_is_not_allowed_is_unsupported(string? contentType) =>
        CheckRequest(contentType: contentType, contentLength: Limit + 1)
            .ShouldBe(new UploadRefusal(UploadProblem.UnsupportedType));

    [TestCase(null)]
    [TestCase(0L)]
    [TestCase(Limit)]
    public void A_declared_length_up_to_the_limit_or_none_passes(long? length) =>
        CheckRequest(contentLength: length).ShouldBeNull();

    [Test]
    public void A_declared_length_above_the_limit_is_too_large() =>
        CheckRequest(contentLength: Limit + 1)
            .ShouldBe(new UploadRefusal(UploadProblem.TooLarge, "A file is at most 12 bytes."));

    [Test]
    public void Content_of_exactly_the_limit_passes() =>
        BoardFileUploadRules.CheckContent(Png, "image/png", Png.Length).ShouldBeNull();

    [Test]
    public void Content_above_the_limit_is_too_large() =>
        BoardFileUploadRules.CheckContent(Png, "image/png", Png.Length - 1)
            .ShouldBe(new UploadRefusal(UploadProblem.TooLarge, "A file is at most 11 bytes."));

    [TestCase(new byte[0], "image/png")]
    [TestCase(new byte[] { 0x3C, 0x73, 0x76, 0x67 }, "image/png")]
    [TestCase(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A }, "image/jpeg")]
    public void Content_that_is_not_the_declared_image_is_invalid(byte[] content, string type) =>
        BoardFileUploadRules.CheckContent(content, type, Limit)
            .ShouldBe(new UploadRefusal(UploadProblem.Invalid, $"The content is not a {type} image.", "content"));

    [Test]
    public void A_board_stores_up_to_five_times_the_limit()
    {
        BoardFileUploadRules.CheckStored(14, 3).ShouldBeNull();
        BoardFileUploadRules.CheckStored(15, 3)
            .ShouldBe(new UploadRefusal(UploadProblem.BoardFull,
                "A board stores at most 15 files, used and unused together."));
    }

    [Test]
    public void A_board_uses_up_to_the_limit()
    {
        BoardFileUploadRules.CheckUsed(2, 3).ShouldBeNull();
        BoardFileUploadRules.CheckUsed(3, 3)
            .ShouldBe(new UploadRefusal(UploadProblem.BoardFull, "A board holds at most 3 files."));
    }
}
