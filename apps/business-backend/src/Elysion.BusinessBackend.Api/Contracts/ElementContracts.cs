using System.Text.Json;

namespace Elysion.BusinessBackend.Api.Contracts;

/// <summary>
/// The body of a write of elements (#961): Excalidraw elements as JSON. The backend checks only the shape; the realtime service
/// checks each element, because it is the one that holds the live document.
/// </summary>
public record WriteElementsRequest(JsonElement Elements);

/// <summary>What a write of elements changed: elements added or changed, live elements deleted.</summary>
public record WriteElementsResponse(int Changed, int Deleted);
