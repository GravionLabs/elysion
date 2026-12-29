using Elysion.BusinessBackend.Api.Files;

using Shouldly;

namespace Elysion.BusinessBackend.Tests.Files;

[Category("UnitTest")]
public class FileTypesTests
{
    [TestCase(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A }, FileTypes.Png)]
    [TestCase(new byte[] { 0xFF, 0xD8, 0xFF, 0xE0 }, FileTypes.Jpeg)]
    [TestCase(new byte[] { 0x47, 0x49, 0x46, 0x38, 0x37, 0x61 }, FileTypes.Gif)]
    [TestCase(new byte[] { 0x47, 0x49, 0x46, 0x38, 0x39, 0x61 }, FileTypes.Gif)]
    [TestCase(new byte[] { 0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50 }, FileTypes.WebP)]
    [TestCase(new byte[] { 0x3C, 0x73, 0x76, 0x67 }, null)]
    [TestCase(new byte[0], null)]
    public void The_types_are_recognized_by_their_first_bytes(byte[] bytes, string? expected) =>
        FileTypes.Sniff(bytes).ShouldBe(expected);
}
