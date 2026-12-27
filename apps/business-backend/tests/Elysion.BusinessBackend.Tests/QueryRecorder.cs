using System.Data.Common;

using Microsoft.EntityFrameworkCore.Diagnostics;

namespace Elysion.BusinessBackend.Tests;

/// <summary>Records the SQL of every query and how much of its result was read, for a test that looks at what a query costs.</summary>
internal sealed class QueryRecorder : DbCommandInterceptor
{
    public List<string> Commands { get; } = [];

    /// <summary>Per query, the calls of <c>Read()</c>: the rows it returned, plus one when EF read to the end.</summary>
    public List<int> Reads { get; } = [];

    public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(DbCommand command,
        CommandEventData eventData,
        InterceptionResult<DbDataReader> result,
        CancellationToken cancellationToken = default)
    {
        Commands.Add(command.CommandText);
        return ValueTask.FromResult(result);
    }

    public override InterceptionResult DataReaderDisposing(DbCommand command,
        DataReaderDisposingEventData eventData,
        InterceptionResult result)
    {
        Reads.Add(eventData.ReadCount);
        return result;
    }
}
