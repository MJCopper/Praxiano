# Praxiano Server

Run `praxiano-server` on your Docker host to keep your MIDI library and practice progress in sync across your devices. One server holds one player’s collection. Every connected device uses the same API token and has full access.

| Setting | Default |
|---|---|
| Image | `praxiano-server:1` |
| Host address | `http://127.0.0.1:8725` |
| SQLite database | `/data/praxiano.sqlite` in the Docker volume `data` |
| API token | `./secrets/api_token` on the host |
| Maximum MIDI file size | 16 MiB |

## 1. Prepare the server

You’ll need Docker with Compose, OpenSSL and a Linux host. Choose one installation method and run the remaining commands from the directory containing [compose.yaml](../server/compose.yaml).

- **Prebuilt image for Linux x64** — copy `compose.yaml` and `praxiano-server-1-linux-amd64.tar.gz` from `release/Praxiano-Sync/` into a dedicated directory on your server. If you also copied `server.sha256`, run `sha256sum -c server.sha256` to verify both files.
- **Build from source** — open the repository’s `server/` directory. The [Dockerfile](../server/Dockerfile) builds independently of the Praxiano app.

Create the token once. This command refuses to overwrite an existing token.

```sh
mkdir -p secrets backups
chmod 700 secrets backups
(umask 077; set -C; openssl rand -hex 32 > secrets/api_token)
```

The image runs as UID 1000. If your host user has a different UID, give the container user read access to the token file and write access to the backups directory. Keep the data volume on local disk.

## 2. Start the container

**With the prebuilt image**, run

```sh
docker load -i praxiano-server-1-linux-amd64.tar.gz
docker compose up -d --no-build
```

**With the source files**, run

```sh
docker compose up -d --build
```

Check that the service is ready.

```sh
docker compose ps
curl -fsS http://127.0.0.1:8725/v1/health
```

The expected response is `{"ready":true}`. This is an API service with no web dashboard. For startup errors, run `docker compose logs --tail 50 praxiano-server`.

## 3. Connect your devices

On the Docker host itself, use `http://127.0.0.1:8725`. **On a phone or another computer, use an HTTPS address.** The supplied Compose configuration publishes port 8725 only on the host’s loopback interface. On your phone, `127.0.0.1` points to the phone.

Configure a reverse proxy on your LAN or VPN with a hostname and certificate your devices trust. For example, a Caddy proxy running directly on the Docker host can use this configuration with your own hostname.

```caddyfile
piano.example.org {
    reverse_proxy 127.0.0.1:8725
}
```

If your proxy runs in Docker, put it on the same private Docker network and use `praxiano-server:8725` as the upstream. Forward the Authorization header and OPTIONS requests, and allow uploads up to 16 MiB.

Open **Settings → Sync** in Praxiano. Enter the base URL, such as `https://piano.example.org`, and paste the contents of `secrets/api_token`. Choose **Preview**, then **Connect and sync**. Start with the device holding your music. Once it finishes, repeat on your other devices.

See [Sync your devices](PERSONAL_SYNC.md) for folder selection, progress-only sync and offline practice.

## Back up and restore

MIDI files and practice history share one SQLite database. Create a verified snapshot while the server is running. Use a new filename for each backup and copy it to separate storage.

```sh
docker compose run --rm -T --no-deps -v "$PWD/backups:/backup" praxiano-server backup /backup/piano.sqlite
```

To restore, stop the original service to free port 8725 and choose a fresh Compose project name. The original volume stays available until you’ve checked the restored collection.

```sh
docker compose stop
docker compose -p piano-restored run --rm -T --no-deps -v "$PWD/backups:/backup:ro" praxiano-server restore /backup/piano.sqlite
docker compose -p piano-restored up -d --no-build
curl -fsS http://127.0.0.1:8725/v1/health
```

Restore checks database integrity and MIDI hashes, refuses to overwrite an existing database and tells clients to fetch a fresh snapshot. Continue using `docker compose -p piano-restored` for that project’s commands. **Avoid `docker compose down -v` because it removes the data volume.**

## Updates and token rotation

- **Update the image** — back up first, then repeat the start commands for your installation method in the same directory and Compose project. Keep the token and volume.
- **Replace a lost or exposed token** — run the commands below, then enter the new token on each trusted device. Previously downloaded copies remain on disconnected devices.

```sh
(umask 077; openssl rand -hex 32 > secrets/api_token.new) &&
  mv secrets/api_token.new secrets/api_token
```

If you granted UID 1000 special access to the old file, grant it again on the replacement. Then restart the service.

```sh
docker compose up -d --no-build --force-recreate
```

## Custom deployments

The container listens on TCP port 8725. Mount persistent storage at `/data`. The supplied Compose file uses a read-only application filesystem and a writable data volume.

| Environment variable | Purpose |
|---|---|
| `PRAXIANO_API_TOKEN_FILE` | Path inside the container to the token file. Compose sets this to `/run/secrets/api_token`. |
| `PRAXIANO_API_TOKEN` | Alternative token when no token file is configured. Use 32–512 printable ASCII characters without spaces. |
| `PRAXIANO_DB` | Optional database path inside the container. Keep it on a persistent volume. |

The [OpenAPI reference](../server/openapi.yaml) describes the versioned endpoints. The health check is public. Data requests require an `Authorization: Bearer …` header.
