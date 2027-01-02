using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Elysion.BusinessBackend.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class RemoveBuiltInTemplateSeed : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Edited by hand (#1365): EF Core generated a DeleteData for each built-in template. The rows stay, so that an
            // instance of the release before, which reads the built-in templates from here, keeps working during an update and
            // after a way back. This release ignores rows with IsBuiltIn. What is left of the migration is its model snapshot.
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Edited by hand (#1365): the generated InsertData is gone too. Up left the rows in place, so inserting them again
            // would violate the primary key.
        }
    }
}
