using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Elysion.BusinessBackend.Tests.Webhooks;

/// <summary>
/// Checks a payload against one definition of <c>contracts/webhooks.v1.schema.json</c> (#1238). It knows the keywords the file uses
/// and reports any other one. It is stricter than the schema in one point: a field the schema does not name is a finding, although a
/// receiver has to accept it, so that a field is added to the schema before the backend sends it.
/// </summary>
public static partial class PayloadSchema
{
    public static IReadOnlyList<string> Check(JsonElement schema, JsonElement payload)
    {
        var findings = new List<string>();
        CheckKeywords(schema, "", findings);
        if (findings.Count == 0)
        {
            CheckValue(schema, payload, "", findings);
        }

        return findings;
    }

    /// <summary>The whole schema, also the parts a payload does not reach.</summary>
    private static void CheckKeywords(JsonElement schema, string path, List<string> findings)
    {
        foreach (var keyword in schema.EnumerateObject())
        {
            switch (keyword.Name)
            {
                case "type":
                    foreach (var type in Types(keyword.Value))
                    {
                        if (type is not ("object" or "string" or "integer" or "null"))
                            findings.Add($"{At(path)}: type `{type}` is not known to the checker");
                    }

                    break;
                case "format":
                    if (keyword.Value.GetString() is not ("uuid" or "date-time"))
                        findings.Add($"{At(path)}: format `{keyword.Value}` is not known to the checker");
                    break;
                case "properties":
                    foreach (var property in keyword.Value.EnumerateObject())
                        CheckKeywords(property.Value, Child(path, property.Name), findings);
                    break;
                case "required" or "enum" or "description":
                    break;
                default:
                    findings.Add($"{At(path)}: keyword `{keyword.Name}` is not known to the checker");
                    break;
            }
        }
    }

    private static void CheckValue(JsonElement schema, JsonElement value, string path, List<string> findings)
    {
        if (schema.TryGetProperty("type", out var type) && !Types(type).Any(t => IsOfType(value, t)))
        {
            findings.Add($"{At(path)}: {value.GetRawText()} is not of type {type.GetRawText()}");
            return;
        }

        if (schema.TryGetProperty("enum", out var values)
            && !values.EnumerateArray().Any(v => JsonElement.DeepEquals(v, value)))
        {
            findings.Add($"{At(path)}: {value.GetRawText()} is not one of {values.GetRawText()}");
        }

        if (schema.TryGetProperty("format", out var format) && value.ValueKind == JsonValueKind.String
                                                            && !HasFormat(value.GetString()!, format.GetString()!))
        {
            findings.Add($"{At(path)}: {value.GetRawText()} is not a {format.GetString()}");
        }

        if (value.ValueKind != JsonValueKind.Object)
        {
            return;
        }

        if (schema.TryGetProperty("required", out var required))
        {
            foreach (var name in required.EnumerateArray().Select(n => n.GetString()!))
            {
                if (!value.TryGetProperty(name, out _))
                    findings.Add($"{At(Child(path, name))}: required field is missing");
            }
        }

        var named = schema.TryGetProperty("properties", out var properties);
        foreach (var field in value.EnumerateObject())
        {
            if (named && properties.TryGetProperty(field.Name, out var sub))
                CheckValue(sub, field.Value, Child(path, field.Name), findings);
            else
                findings.Add($"{At(Child(path, field.Name))}: field is not named by the schema");
        }
    }

    private static IEnumerable<string> Types(JsonElement type) =>
        type.ValueKind == JsonValueKind.Array
            ? type.EnumerateArray().Select(t => t.GetString()!)
            : [type.GetString()!];

    private static bool IsOfType(JsonElement value, string type) => type switch
    {
        "object" => value.ValueKind == JsonValueKind.Object,
        "string" => value.ValueKind == JsonValueKind.String,
        "integer" => value.ValueKind == JsonValueKind.Number && value.TryGetInt64(out _),
        "null" => value.ValueKind == JsonValueKind.Null,
        _ => false,
    };

    private static bool HasFormat(string text, string format) => format == "uuid"
        ? Guid.TryParseExact(text, "D", out _)
        : DateTime().IsMatch(text)
          && DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.None, out _);

    private static string Child(string path, string name) => path.Length == 0 ? name : $"{path}.{name}";

    private static string At(string path) => path.Length == 0 ? "payload" : $"`{path}`";

    /// <summary>RFC 3339: with a time and an offset.</summary>
    [GeneratedRegex(@"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$")]
    private static partial Regex DateTime();
}
