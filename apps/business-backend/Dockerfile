FROM mcr.microsoft.com/dotnet/sdk:10.0@sha256:20ea3ff66cb468380b277c332b64cf816a385e44179a11f43fbd9385de4b0f60 AS build
WORKDIR /src
COPY Directory.Build.props Directory.Packages.props Elysion.BusinessBackend.slnx ./
COPY src/Elysion.BusinessBackend.Api/Elysion.BusinessBackend.Api.csproj src/Elysion.BusinessBackend.Api/
RUN dotnet restore src/Elysion.BusinessBackend.Api/Elysion.BusinessBackend.Api.csproj
COPY src/Elysion.BusinessBackend.Api/ src/Elysion.BusinessBackend.Api/
RUN dotnet publish src/Elysion.BusinessBackend.Api/Elysion.BusinessBackend.Api.csproj -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0@sha256:482bca7e7729e4a3231f67968b91a9ae167943e8d9f1c9b3e8f4ec0216c3afeb AS runtime
WORKDIR /app
COPY --from=build /app .
# The `app` user of the image (uid 1654), by number so that Kubernetes can check runAsNonRoot.
USER 1654
EXPOSE 8080
ENTRYPOINT ["dotnet", "Elysion.BusinessBackend.Api.dll"]
