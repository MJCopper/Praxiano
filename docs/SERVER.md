# Praxiano Server

Run `praxiano-server` on your Docker host to keep your MIDI library and practice progress in sync across your devices. One server holds one player’s collection. Every connected device uses the same API token and has full access.

| Setting | Default |
|---|---|
| Image | `ghcr.io/mjcopper/praxiano-server:1` |
| Platform | Linux AMD64 (Intel or AMD 64-bit) |
| Host address | `http://127.0.0.1:8725` |
| SQLite database | `/data/praxiano.sqlite` in the Docker volume `data` |
| API token | `PRAXIANO_API_TOKEN` in `.env` |
| Maximum MIDI file size | 16 MiB |

## 1. Prepare the server

Use Docker with Compose and OpenSSL on your Linux x64 host. After the [first publication](#publish-from-github), download [compose.yaml](../server/compose.yaml) into a dedicated directory. Run the remaining commands there.

```sh
mkdir -p praxiano-server
cd praxiano-server
curl -fsSL https://raw.githubusercontent.com/MJCopper/Praxiano/main/server/compose.yaml -o compose.yaml
```

**Already running Praxiano Server?** Back up first. Keep your existing Compose project name, directory, ports and volume. If you used `secrets/api_token`, copy its existing value into `.env` as `PRAXIANO_API_TOKEN=your-existing-token`. Longer tokens still work. Skip generation and continue to step 2.

**New installation** — generate a random 32-character token in `.env` beside `compose.yaml`. This command refuses to overwrite an existing file.

```sh
(umask 077; set -C; token=$(openssl rand -hex 16) && printf 'PRAXIANO_API_TOKEN=%s\n' "$token" > .env)
```

If you already have a `.env` file, add a line named `PRAXIANO_API_TOKEN` with the output of `openssl rand -hex 16`. Keep the file private with `chmod 600 .env`. Anyone with access to the container environment can read the token.

## 2. Start the container

For a public image you can pull directly. For a private image, run `docker login ghcr.io -u YOUR_GITHUB_USERNAME` first. At the password prompt enter a GitHub personal access token (classic) with `read:packages` and access to the package. The Praxiano API token is only for connecting your devices.

```sh
docker compose pull
docker compose up -d
```

Check that the service is ready.

```sh
docker compose ps
curl -fsS http://127.0.0.1:8725/api/v1/health
```

The expected response is `{"ready":true}`. This is an API service with no web dashboard. To follow activity as it happens, run

```sh
docker compose logs --tail 50 -f praxiano-server
```

The server writes one JSON line per event to stdout. Look for `starting` with the server version, then `ready` with the listening port. Each request shows the route, HTTP status and elapsed milliseconds. Sync requests include relevant counts such as events returned, MIDI bytes, accepted changes, conflicts and rejections. A batch can contain conflicts even when its HTTP status is 200.

Successful health checks and browser preflight requests stay quiet. Logs omit tokens, query strings, device IDs, file hashes and song data. Compose rotates the logs automatically.

All endpoints use `/api/v1`. To test authentication from the Docker host with the token exported in your shell, run

```sh
curl -fsS -H "Authorization: Bearer $PRAXIANO_API_TOKEN" http://localhost:8725/api/v1/info
```

The response includes the server instance, generation, protocol and transfer limits. Compose reads `.env` for the container. Your shell needs its own token value for this command.

## 3. Connect your devices

On the Docker host itself, use `http://127.0.0.1:8725`. **On a phone or another computer, use an HTTPS address.** The supplied Compose configuration publishes port 8725 only on the host’s loopback interface. On your phone, `127.0.0.1` points to the phone.

Configure a reverse proxy on your LAN or VPN with a hostname and certificate your devices trust. For example, a Caddy proxy running directly on the Docker host can use this configuration with your own hostname.

```caddyfile
piano.example.org {
    reverse_proxy 127.0.0.1:8725
}
```

If your proxy runs in Docker, put it on the same private Docker network and use `praxiano-server:8725` as the upstream. Forward the Authorization header and OPTIONS requests, and allow uploads up to 16 MiB.

Open **Settings → Sync** in Praxiano. Enter the base URL, such as `https://piano.example.org` (Praxiano adds `/api/v1` automatically), and paste only the token value after `PRAXIANO_API_TOKEN=`. Choose **Preview**, then **Connect and sync**. Start with the device holding your music. Once it finishes, repeat on your other devices.

Server 1.1 adds the authenticated `GET /api/v1/diagnostics` and `POST /api/v1/blobs/verify` endpoints. The dashboard shows registered devices and their last acknowledged changes. Verification reads MIDI content on the server and returns missing or damaged checksums. Existing databases gain device details automatically when the service starts. Older clients can still sync.

See [Sync your devices](PERSONAL_SYNC.md) for folder selection, progress-only sync and offline practice.

## Back up and restore

MIDI files and practice history share one SQLite database. Create a `backups` directory on the host with `mkdir -p backups` and give the container user (UID 1000) write access. Create a verified snapshot while the server is running. Use a new filename for each backup and copy it to separate storage.

```sh
docker compose run --rm -T --no-deps -v "$PWD/backups:/backup" praxiano-server backup /backup/piano.sqlite
```

To restore, stop the original service to free port 8725 and choose a fresh Compose project name. The original volume stays available until you’ve checked the restored collection.

```sh
docker compose stop
docker compose -p piano-restored run --rm -T --no-deps -v "$PWD/backups:/backup:ro" praxiano-server restore /backup/piano.sqlite
docker compose -p piano-restored up -d --no-build
curl -fsS http://127.0.0.1:8725/api/v1/health
```

Restore checks database integrity and MIDI hashes, refuses to overwrite an existing database and tells clients to fetch a fresh snapshot. Continue using `docker compose -p piano-restored` for that project’s commands. **Avoid `docker compose down -v` because it removes the data volume.**

## Updates and token rotation

- **Update the image** — back up first, then run `docker compose pull` and `docker compose up -d` in the same directory and Compose project. Keep the token and volume.
- **Replace a lost or exposed token** — generate a new value with `openssl rand -hex 16`, replace `PRAXIANO_API_TOKEN` in `.env`, then recreate the container. Enter the new token on each trusted device.

```sh
docker compose up -d --no-build --force-recreate
```

## Custom deployments

The container listens on TCP port 8725. Mount persistent storage at `/data`. The supplied Compose file uses a read-only application filesystem and a writable data volume.

| Environment variable | Purpose |
|---|---|
| `PRAXIANO_API_TOKEN_FILE` | Optional path to a mounted token file. Takes precedence when set. |
| `PRAXIANO_API_TOKEN` | Default for Compose. Use 32–512 printable ASCII characters without spaces. |
| `PRAXIANO_DB` | Optional database path inside the container. Keep it on a persistent volume. |

The [OpenAPI reference](../server/openapi.yaml) describes the versioned endpoints. The health check is public. Data requests require an `Authorization: Bearer …` header.

## Publish from GitHub

The [Publish Praxiano Server workflow](../.github/workflows/publish-server.yml) runs when a push to `main` changes `server/` or the workflow itself. You can also run it manually from **Actions → Publish Praxiano Server → Run workflow** on `main`. The runner builds for Intel and AMD x64, runs the server tests and checks authenticated access through Compose before publishing to GitHub Container Registry (GHCR).

1. Push the workflow to `main` and check the [Actions run](https://github.com/MJCopper/Praxiano/actions/workflows/publish-server.yml). The workflow uses GitHub’s automatic `GITHUB_TOKEN` with package write access.
2. Open the [container package](https://github.com/users/MJCopper/packages/container/package/praxiano-server). New packages default to private. For anonymous pulls, the package owner can change visibility to public in **Package settings**. Otherwise keep it private and sign in on the Docker host.
3. Run the pull and start commands from step 2. Publishing an image leaves running servers on their current version until you update them.

| Tag | When it is published |
|---|---|
| `1` | Default for Compose, tracking the current v1 build on main |
| `latest` | Same tested build from main |
| `sha-<full commit SHA>` | Each published commit |
| `1.0.0` | Example release built by pushing Git tag `server-v1.0.0` |

To choose a specific published version, set `PRAXIANO_IMAGE=ghcr.io/mjcopper/praxiano-server:1.0.0` in the Compose directory’s `.env` file, then pull and start again. See [GitHub’s Container Registry guide](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry) for package access.

### Run without GHCR

If the image hasn’t been published yet, build locally from the repository’s `server/` directory with `docker build --platform linux/amd64 -t praxiano-server:1 .`. Alternatively, load the previous offline archive with `docker load -i praxiano-server-1-linux-amd64.tar.gz`. Set `PRAXIANO_IMAGE=praxiano-server:1` in the Compose directory’s `.env` and run `docker compose up -d --pull never`. Remove that override when switching to GHCR.
