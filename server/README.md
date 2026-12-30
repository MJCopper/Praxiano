# praxiano-server

One player's private MIDI library and practice progress, shared between Praxiano devices. The service listens on TCP 8725 and stores the collection in one SQLite database at `/data/praxiano.sqlite`. Keep the Docker volume on local disk.

## Start with Docker Compose

From this directory, on a Linux Docker host with Compose installed, run these commands once.

```sh
mkdir -p secrets backups
chmod 700 secrets backups
(umask 077; set -C; openssl rand -hex 32 > secrets/api_token)
docker compose up -d --build
curl -fsS http://127.0.0.1:8725/v1/health
```

The server runs as UID 1000. If your host user differs, grant that UID read access to the token file and write access to the backups directory. Keep the token private. Each client with it has full access. The container also accepts `PRAXIANO_API_TOKEN` when no secret file is configured.

If using the prebuilt Linux AMD64 image archive, run `docker load -i praxiano-server-1-linux-amd64.tar.gz` then `docker compose up -d --no-build` instead of building. The image tag is `praxiano-server:1`.

## Connect

Compose publishes only on the Docker host's loopback address. On that computer use `http://127.0.0.1:8725`. For a phone or another computer, configure an HTTPS reverse proxy reachable over your LAN or VPN. Use a certificate both devices trust. A Caddy example for a proxy on the host follows.

```caddyfile
piano.example.org {
    reverse_proxy 127.0.0.1:8725
}
```

Replace the example name with your hostname. If the proxy runs in Docker, connect it to the same private Docker network and use `praxiano-server:8725` as the upstream. Forward Authorization and OPTIONS. Allow request bodies up to 16 MiB. Keep the token out of URLs and logs.

Open [Settings → Sync](../docs/PERSONAL_SYNC.md). For a lost device, replace the secret file, run `docker compose up -d --force-recreate` and update the token on every remaining device. Rotation leaves offline copies intact.

## Back up and restore

While the server is running, create a verified snapshot with a new filename. Copy it to separate storage.

```sh
docker compose run --rm -T --no-deps -v "$PWD/backups:/backup" praxiano-server backup /backup/piano.sqlite
```

Restore to a fresh Compose project. Keep the original volume until you have checked the restored library. Stop the original first to free port 8725.

```sh
docker compose stop
docker compose -p piano-restored run --rm -T --no-deps -v "$PWD/backups:/backup:ro" praxiano-server restore /backup/piano.sqlite
docker compose -p piano-restored up -d --no-build
```

Use the same project name for future commands. Restore verifies SQLite integrity, references and all MIDI digests, refuses an existing database, and changes the generation so clients fetch a new snapshot. Back up before upgrades. Revision history and operation receipts are retained, so monitor volume space. Unreferenced uploads older than seven days are reclaimed at startup.

## Development

Node 22.18 or later in the Node 22 line runs the TypeScript service directly. It uses only Node built-ins. See [API](openapi.yaml). From the repository root run the following.

```sh
scripts/with-test-stage.sh npm --prefix server test
scripts/with-test-stage.sh node --experimental-strip-types --import ./scripts/ts-esbuild-hooks.mjs --test server/tests/clients.mjs
```

The second test also requires the app's development dependencies. Tests use a disposable database and synthetic MIDI data.
