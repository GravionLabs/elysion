using Elysion.BusinessBackend.Api.Files;

using Shouldly;

namespace Elysion.BusinessBackend.Tests.Files;

/// <summary>Which objects of the store belong to no board any more (#1102).</summary>
[Category("UnitTest")]
public class BoardObjectOrphansTests
{
    private const string Id = "0198c0de-0000-7000-8000-00000000000a";
    private const string File = $"boards/{Id}/0123456789abcdef";
    private const string Thumbnail = $"thumbnails/{Id}.png";

    private static readonly DateTimeOffset Now = new(2026, 12, 28, 3, 41, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset Old = Now.AddDays(-2);

    private static IReadOnlyList<string> Choose(string key, DateTimeOffset? lastModified, params string[] boards) =>
        BoardObjectOrphans.Choose([new StoredObject(key, lastModified)], boards.Select(Guid.Parse).ToHashSet(), Now);

    [TestCase(File)]
    [TestCase(Thumbnail)]
    public void An_old_object_of_a_board_that_does_not_exist_goes(string key) =>
        Choose(key, Old, "0198c0de-0000-7000-8000-00000000000b").ShouldBe([key]);

    [TestCase(File)]
    [TestCase(Thumbnail)]
    public void An_object_of_an_existing_board_stays(string key) => Choose(key, Old, Id).ShouldBeEmpty();

    [TestCase(File)]
    [TestCase(Thumbnail)]
    public void An_object_goes_only_when_it_is_older_than_24_hours(string key)
    {
        Choose(key, new DateTimeOffset(2026, 12, 27, 3, 41, 0, TimeSpan.Zero)).ShouldBeEmpty();
        Choose(key, new DateTimeOffset(2026, 12, 27, 3, 40, 59, TimeSpan.Zero)).ShouldBe([key]);
    }

    [Test]
    public void An_object_of_unknown_age_stays() => Choose(File, null).ShouldBeEmpty();

    [TestCase("")]
    [TestCase("boards/")]
    [TestCase("boards/readme.txt")]
    [TestCase("boards/not-a-board/0123456789abcdef")]
    [TestCase($"boards/{Id}")]
    [TestCase($"boards/{Id}/")]
    [TestCase($"boards/{Id}/short")]
    [TestCase($"boards/{Id}/0123456789abcdef.png")]
    [TestCase($"boards/{Id}/more/0123456789abcdef")]
    [TestCase("boards/0198C0DE-0000-7000-8000-00000000000A/0123456789abcdef")]
    [TestCase("boards/0198c0de000070008000000000000000a/0123456789abcdef")]
    [TestCase("boards/{0198c0de-0000-7000-8000-00000000000a}/0123456789abcdef")]
    [TestCase("thumbnails/")]
    [TestCase("thumbnails/default.png")]
    [TestCase($"thumbnails/{Id}")]
    [TestCase($"thumbnails/{Id}.jpg")]
    [TestCase($"thumbnails/{Id}/{Id}.png")]
    [TestCase("thumbnails/0198C0DE-0000-7000-8000-00000000000A.png")]
    [TestCase($"snapshots/{Id}/{Id}.yjs.gz")]
    [TestCase($"other/{Id}/0123456789abcdef")]
    public void A_key_of_another_form_stays(string key) => Choose(key, Old).ShouldBeEmpty();
}
