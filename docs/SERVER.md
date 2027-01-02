# Set up Praxiano Server

Already have a server address and token? [Connect your devices](PERSONAL_SYNC.md).

These steps are for a new installation on a 64-bit Intel or AMD Linux computer with Docker Compose. Each server holds one person’s music. Everyone with the token can access the whole collection.

## Start the server

1. Open a terminal on the server. Create a folder and download the setup file.

   ```sh
   mkdir -p praxiano-server
   cd praxiano-server
   curl -fsSL https://raw.githubusercontent.com/MJCopper/Praxiano/main/server/compose.yaml -o compose.yaml
   ```

2. Create a private token. Skip this step if you already have a token in `.env`.

   ```sh
   (umask 077; set -C; token=$(openssl rand -hex 16) && printf 'PRAXIANO_API_TOKEN=%s\n' "$token" > .env)
   ```

3. Start the server and check that it’s ready.

   ```sh
   docker compose pull
   docker compose up -d
   docker compose ps
   ```

   Wait for **healthy**. If the server fails to start, run `docker compose logs --tail 50` to see recent messages.

## Connect Praxiano

Open `.env` and copy the value after `PRAXIANO_API_TOKEN=`. Keep it private.

- **On the server computer**, use `http://127.0.0.1:8725`.
- **On a phone or another computer**, use a private HTTPS address such as `https://piano.example.org`. The setup above only allows connections from the server computer. If you use Caddy on that computer, add the following to your Caddyfile, replace the example name with your own and reload Caddy.

  ```caddyfile
  piano.example.org {
      reverse_proxy 127.0.0.1:8725
  }
  ```

Follow [Sync your devices](PERSONAL_SYNC.md) to finish setup.

## Back up your music and progress

Run these commands in the original setup folder. Use a new filename for each backup. Make sure the server can write to the backups folder.

```sh
mkdir -p backups
docker compose run --rm -T --no-deps -v "$PWD/backups:/backup" praxiano-server backup /backup/piano.sqlite
```

Copy the backup to a separate drive. **Keep the Docker data volume** when updating or stopping the server. Removing it deletes the server’s copy of your collection.

## Update the server

**Back up before upgrading.** The server now enforces your Recycle Bin retention period, including for previously deleted songs. The default is 30 days. Expired songs, their revisions and associated practice history are removed permanently.

Version 2.2.0 upgrades the existing collection automatically. Keep your data volume and allow room for a backup and the new tables. The server saves a copy named `praxiano.sqlite.before-v5-….sqlite` in the data volume before upgrading. Keep a separate backup as well.

After updating the server, update the app on each device and choose **Sync now**. The first sync refreshes the catalogue and progress. You don’t need to empty your library or reimport songs.

The updated app requires Praxiano Server 2.2. If your Compose file pins the image to `:1`, change it to `ghcr.io/mjcopper/praxiano-server:2` before pulling. Check the version in the startup log with `docker compose logs --tail 50`.

Back up first. In the same folder, keep your existing token and run the following commands.

```sh
docker compose pull
docker compose up -d
docker compose ps
```

## Restore a backup

Pause sync on your devices. Use a fresh project name such as `piano-restored` to keep the old collection intact. Replace `piano.sqlite` with your backup filename.

```sh
docker compose stop
docker compose -p piano-restored run --rm -T --no-deps -v "$PWD/backups:/backup:ro" praxiano-server restore /backup/piano.sqlite
docker compose -p piano-restored up -d --no-build
```

Choose **Preview** in Praxiano and check the songs before resuming sync. For future commands on this restored server, use `docker compose -p piano-restored` in place of `docker compose`.
