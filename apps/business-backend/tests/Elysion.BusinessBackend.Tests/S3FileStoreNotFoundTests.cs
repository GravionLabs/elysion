using System.Net;

using Amazon.S3;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

/// <summary>What a <c>404</c> of the store means, against a stub: a missing object is null, a missing bucket an error.</summary>
public class S3FileStoreNotFoundTests
{
    [TestCase("NoSuchKey", true)]
    [TestCase("NoSuchBucket", false)]
    public async Task Get_is_null_only_for_a_missing_object(string code, bool isNull)
    {
        await using var stub = new S3Stub(HttpStatusCode.NotFound,
            $"<Error><Code>{code}</Code><Message>stub</Message></Error>");
        var store = stub.Store;

        if (isNull)
        {
            (await store.GetAsync("a", CancellationToken.None)).ShouldBeNull();
        }
        else
        {
            await Should.ThrowAsync<AmazonS3Exception>(() => store.GetAsync("a", CancellationToken.None));
        }
    }
}
