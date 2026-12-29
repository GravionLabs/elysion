using System.Net;

using Elysion.BusinessBackend.Api.Files;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

/// <summary>What the store's list says about an object, against a stub.</summary>
[Category("IntegrationTest")]
public class S3FileStoreListTests
{
    [Test]
    public async Task An_object_has_the_time_the_store_names_and_none_when_it_names_none()
    {
        await using var stub = new S3Stub(HttpStatusCode.OK,
            """
            <?xml version="1.0" encoding="UTF-8"?>
            <ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
              <Name>elysion-files-test</Name><Prefix>boards/</Prefix><KeyCount>2</KeyCount><IsTruncated>false</IsTruncated>
              <Contents><Key>boards/a</Key><LastModified>2026-07-01T10:15:30.000Z</LastModified><Size>1</Size></Contents>
              <Contents><Key>boards/b</Key><Size>1</Size></Contents>
            </ListBucketResult>
            """);

        (await stub.Store.ListObjectsAsync("boards/", CancellationToken.None)).ShouldBe([
            new StoredObject("boards/a", new DateTimeOffset(2026, 7, 1, 10, 15, 30, TimeSpan.Zero)),
            new StoredObject("boards/b", null)
        ]);
    }
}
