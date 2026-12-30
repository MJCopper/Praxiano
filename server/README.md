# praxiano-server

One player's private MIDI library and practice progress, shared between Praxiano devices. The service listens on TCP 8725 and stores the collection in one SQLite database at `/data/praxiano.sqlite`. Keep the Docker volume on local disk.

See the [Docker image and deployment guide](../docs/SERVER.md) for installation, device access, backups and updates.

The [publishing workflow](../.github/workflows/publish-server.yml) tests and publishes `ghcr.io/mjcopper/praxiano-server:1` for Linux AMD64. Use `docker compose pull` followed by `docker compose up -d` to update.

## Development

Node 22.18 or later in the Node 22 line runs the TypeScript service directly. It uses only Node built-ins. See [API](openapi.yaml). From the repository root run the following.

```sh
scripts/with-test-stage.sh npm --prefix server test
scripts/with-test-stage.sh node --experimental-strip-types --import ./scripts/ts-esbuild-hooks.mjs --test server/tests/clients.mjs
```

The second test also requires the app's development dependencies. Tests use a disposable database and synthetic MIDI data.
