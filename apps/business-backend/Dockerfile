FROM mcr.microsoft.com/dotnet/sdk:11.0@sha256:d50f6bd1a60bcc7a16eb0ea542e5663a7ddba5308a35f106c53e5c4465873831 AS build
WORKDIR /src
COPY Directory.Build.props Directory.Packages.props Elysion.BusinessBackend.slnx ./
COPY src/Elysion.BusinessBackend.Api/Elysion.BusinessBackend.Api.csproj src/Elysion.BusinessBackend.Api/
RUN dotnet restore src/Elysion.BusinessBackend.Api/Elysion.BusinessBackend.Api.csproj
COPY src/Elysion.BusinessBackend.Api/ src/Elysion.BusinessBackend.Api/
RUN dotnet publish src/Elysion.BusinessBackend.Api/Elysion.BusinessBackend.Api.csproj -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:11.0@sha256:7307feb1b08419ff3d001b9f0280fbc090f5ec31f8de3caddac5b460e9e284a9 AS runtime
WORKDIR /app
COPY --from=build /app .
# The `app` user of the image (uid 1654), by number so that Kubernetes can check runAsNonRoot.
USER 1654
EXPOSE 8080
ENTRYPOINT ["dotnet", "Elysion.BusinessBackend.Api.dll"]
