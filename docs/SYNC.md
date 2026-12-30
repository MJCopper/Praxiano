# praxiano-server · Personal sync implementation plan

**Design and acceptance targets** · [Run the server](SERVER.md) · [Connect devices](PERSONAL_SYNC.md)

The current build uses a single-process Node service with SQLite and a versioned event log. It derives pending changes by comparing saved records against the last synchronised versions. It syncs while the app is open. Folder selection accepts one relative subtree or the full library. Device-wide deletions and history resets are not exposed in the app. The sections below include longer-term targets.

Practise on the desktop, close the lesson, then pick up the phone and continue from the last saved bar. Either device can work offline. The server keeps a private copy of the selected music and learning records for one player. Playback, scoring and recording never wait for the server.

## What the player sees

1. Start the server with Docker Compose. Configure one API token for your private server. Every connected device belongs to the same player.
2. On desktop, open **Settings → Sync**, enter the HTTPS address and API token, then choose library folders. Preview the number of files, upload size, existing matches and conflicts before confirming. Start with the Lessons folder if the library is large.
3. Connect Android the same way. Choose **All selected folders** or **Only folders I choose**. Show download size and free space first. Default to Wi-Fi for file transfers. Allow progress to sync separately. A device can upload an existing local collection too.
4. Practise as usual. When a take or checkpoint is saved, queue it locally. Show **Continue on this device** for a compatible checkpoint from the other device. Never jump into another session or start playback because sync arrived.
5. Show **Last successful sync**, pending uploads and downloads, conflicts, **Sync now**, **Pause**, and **Disconnect**. A failed or partial transfer leaves a visible retry. Disconnect keeps local music and history.

Sync is opt-in. No account service, public catalogue, sharing or inbound connections to the phone or desktop.

## What travels

| Data | First release behaviour |
|---|---|
| MIDI library | Two-way sync of selected .mid, .midi and .kar files, including existing lesson versions, folder structure, names and renames. Preserve original bytes and octaves. |
| Practice history | Merge saved sessions and scored takes, including partial takes, hands, Wait, assistance, speed, passage, accuracy counts, timing, waits and bars. Keep keyboard range as historical context. Exclude transient trials. |
| Learning | Sync lesson checkpoints, completed steps, exercise attempts and manually assigned lesson pairings and grades. Recompute charts, totals, streaks and recommendations locally from the merged records. |
| Library marks | Sync favourites and tags by song ID. Sync tempo corrections by exact content revision. |
| Local only | Hardware and MIDI mappings, output and latency, keyboard size, SoundFonts, VST3, screen settings, local paths, caches, current playback, queues, raw played-note replay data, microphone audio, PDFs and video. Keep existing local replay retention. |

Later options include synced practice plans, sheet annotations and recent note replays. Keep these out of the initial transfer. Progress for an undownloaded song can appear in the catalogue, with a download action before practice. Do not generate a fake local file path.

## Docker deployment

Build **praxiano-server** from a self-contained `server/` directory. Use TypeScript, Node’s HTTP and SQLite modules and a pinned slim runtime. Compile in a separate build stage. Exclude Electron, mobile SDKs, the source library, development dependencies and secrets from the runtime image. Use one process, a bounded database worker queue and a single local volume. No external database, message broker, account service or web dashboard.

Proposed `server/compose.yaml` for a reverse proxy running on the Docker host

```yaml
services:
  praxiano-server:
    image: ghcr.io/mjcopper/praxiano-server:1
    platform: linux/amd64
    restart: unless-stopped
    ports:
      - "127.0.0.1:8725:8725"
    environment:
      PRAXIANO_API_TOKEN_FILE: /run/secrets/api_token
    secrets:
      - api_token
    volumes:
      - data:/data
    read_only: true
    security_opt:
      - no-new-privileges:true
    cap_drop: [ALL]
secrets:
  api_token:
    file: ./secrets/api_token
volumes:
  data:
```

- Listen on `0.0.0.0:8725` inside the container. Provide a non-root image user with write access to the volume, a built-in health check and bounded logs. For a proxy container, use a shared private Docker network and the service name on port 8725. Desktop and phone use the proxy’s trusted HTTPS URL. Document LAN/VPN deployment and keep the port off the public internet.
- Provide `Dockerfile`, `.dockerignore`, Compose, an OpenAPI contract, tests and a short setup guide. Show how to generate a random 32-byte token locally, restrict access to the secret file, grant the service user read access and start with `docker compose pull && docker compose up -d`. Exclude secrets and data from Git and Docker build context.
- Measure image size, idle CPU, resident memory and peak usage with 5,000 songs. Initial targets are under 100 MiB idle RAM and under 1% idle CPU on the test host. Record hardware and measured results before setting resource limits. Avoid idle polling and full-library reads.

## Access model

One operator, one collection and one shared bearer token. No pairing service, sign-up, user IDs or per-device permissions. A device UUID identifies changes for reconciliation only.

- Require `Authorization: Bearer <token>` on every data request. Fail startup with missing or invalid credentials. Compare tokens in constant time. Reject invalid requests before reading uploads. Rate-limit failures and redact secrets, paths, titles and practice payloads from logs.
- Store the client secret with Electron safeStorage using an encrypted backend, Android Keystore or iOS Keychain. Keep it out of preferences, sync payloads and URLs. On authentication failure pause sync and prompt for the replacement token.
- To revoke a lost device, rotate the shared secret, recreate the service and update every remaining device. Local copies remain on disconnected devices.

## One server database

Store the complete collection in **/data/praxiano.sqlite**. SQLite journal files live on the same persistent volume. Keep MIDI bytes as BLOBs, matching the client model in `src/practice/midiLibrarySql.ts`. Never keep a separate permanent file tree. Enable foreign keys, WAL, a busy timeout, transactional migrations and indexed lookups.

| Tables | Purpose |
|---|---|
| schema_migrations, server_state, devices | Schema version, server instance and generation, device labels and acknowledged sequence |
| midi_blobs, songs, song_revisions | SHA-256 primary key, byte length and raw bytes, stable song IDs, relative paths, revision references and deletion markers |
| sessions, takes, checkpoints, training_attempts | Durable IDs, revision links, hand and mode, practice results, resume data and exercises |
| song_marks, lesson_links | Favourites, tags, tempo corrections and lesson relationships |
| changes, operation_receipts | Ordered versioned events and idempotency results indexed by operation ID and request digest |

Use explicit JSON field schemas and typed constraints. Keep blobs out of event payloads and inventory queries. Limit JSON batches initially to 100 operations and 1 MiB, MIDI uploads to 16 MiB each and concurrent uploads to two. Validate actual body sizes, including chunked requests. Return a visible oversize error and retain the local song. Tune limits against real libraries. Remove abandoned uploads after a grace period only if unreferenced. Retain revisions needed by history, deletion recovery and outstanding snapshots.

Provide operator commands for online SQLite backup, integrity and digest checks, and offline restore to a fresh volume. Write snapshots outside the live volume. Back up before migrations. Restore with a fresh generation and reject requests carrying the old generation until clients reconcile. Test restoration with unsent phone edits.

## Identity and local storage

Keep the existing **one SQLite database per installation**. Desktop uses `electron/practiceDatabase.ts` and Android uses `src/platform/android/practiceDatabase.ts` with the native SQLite plugin. Never copy an active database file between devices.

- Add shared tables via `src/practice/syncSql.ts` for device identity, song mappings, revision hashes, record IDs, pending operations, applied events, cursors, pending blob downloads and conflicts. Use additive migrations compatible with the Android plugin's SQL restrictions. Keep credentials outside SQLite.
- Give each library entry a persistent UUID. Map it to a relative library path and local song row. Use SHA-256 of the original bytes for revision identity, transfer verification and deduplication. Two intentional copies may share the blob but have separate progress. Keep `src/utils/songIdentity.ts` for existing local references.
- On first sync, match unique identical relative path and digest pairs. Offer to link identical bytes at different paths. Flag ambiguous duplicates and same-name files with different contents. Preserve both until the player decides. Bind old history only when its song is unambiguous. Keep orphaned history locally for later linking.
- Current `historySql.ts` stores sessions and takes by position. Add durable IDs at creation and persist through `history.ts`, `take.ts` and the SQL round trip. Keep timestamps for display. Replace timestamp-only session matching with ID matching. Backfill legacy records once, before uploading. Compare matching legacy sessions by song revision, start time and ordered take data excluding replay details. Reuse matching IDs, merge identical prefixes, and flag ambiguous records instead of double-counting.
- Translate per-device paths inside library marks and curriculum links to song IDs. Only export explicitly supported fields. Never send raw preferences or local SQL. Rebuild local indexes after applying changes.

## Sync protocol

The server orders accepted operations with an increasing sequence number. Each client keeps its own cursor and durable outbox. Each operation carries a unique ID, entity ID, type, expected version and validated payload. Use the server sequence for delivery, not device time. Use timestamps for practice dates only.

| API | Purpose |
|---|---|
| `GET /v1/health` | Public readiness only, 200 or 503 |
| `GET /v1/info` | Validate token and fetch instance ID, generation, protocol version and limits |
| `PUT /v1/devices/{id}` | Register or update a device label idempotently |
| `GET /v1/snapshot` | Paged initial inventory at a fixed sequence, with continuation token |
| `GET /v1/changes?after=…&limit=…` | Paged changes, including deletions, through a stable high-water mark |
| `POST /v1/operations` | Submit bounded batches. Return per-operation accepted, duplicate, conflict or rejected results and entity versions |
| `POST /v1/blobs/missing` | Check a batch of hashes before uploading bytes |
| `PUT /v1/blobs/{sha256}` and `GET /v1/blobs/{sha256}` | Stream immutable MIDI bytes, verify size and digest, support range downloads |
| `POST /v1/ack` | Record the last fully applied sequence for this device |

Authenticate all endpoints except minimal health. Reject incompatible versions explicitly. Enforce supported file types, MIDI structure and length bounds. Treat all paths as untrusted. Reject traversal, absolute paths, symlink escapes, reserved names and case collisions. Resolve bytes by digest only. Return structured errors for invalid credentials (401), conflicts or generation mismatch (409), expired cursors (410), size limits (413), invalid records (422), throttling (429) and insufficient storage (507).

1. Save local changes and their pending operations in one SQL transaction. Seed the initial inventory from SQLite metadata. Capture imports, moves, edits and practice saves at their database write sites. Never infer deletion from missing source files.
2. Pull changes first. Page a snapshot at a fixed sequence using immutable event versions. Persist downloaded work, conflicts and the new cursor together. Verify the SHA-256 before committing bytes, song mapping and index in a local transaction. Defer updates to an open editor or active song. Reject reuse of an operation ID with different content.
3. Push progress independently of large file transfers. Upload missing blobs before publishing file revisions. Apply each mutation, operation receipt and change event atomically on the server. Retried requests return the original result. Remove local pending entries only after acknowledgement.
4. Pull again to convergence. Avoid echoing remote writes. Resume interrupted work on reconnect with backoff. An expired cursor triggers a new snapshot reconciled with pending local changes. A folder selection change must fetch previously skipped content.
5. Run on first connection, launch, foreground, reconnect, after saved edits or practice, and on manual request. Debounce bursts, pause bulk work during playback and use Android WorkManager for best-effort background retries. Never rely on app shutdown to save a take.

## Conflict and deletion rules

| Situation | Result |
|---|---|
| Both devices practised offline | Union immutable takes and training attempts by ID. Upsert session metadata without replacing the other device's takes. Count each take once. |
| Both changed the same lesson | Merge compatible completed marks by step and passage. Keep both resume points when they diverge and offer a choice showing device, bar and speed. Validate with `validCheckpoint` before resuming. |
| Same entry renamed on one device | Keep its UUID and history. Propagate the new relative path. Resolve two competing renames explicitly. |
| Concurrent edits or changed MIDI contents | Preserve both revisions. Keep progress tied to the revision practised. Never apply an old checkpoint to different bytes. Offer a separate conflict copy for divergent edits. |
| Tags, favourites or tempo changed | Merge independent edits. Compare the base version for changes to the same field. Store incompatible changes for review. |
| Remove from phone | Default to **Remove download**. Keep the server copy and history, mark it unpinned and avoid automatic redownload. |
| Delete everywhere | Require explicit confirmation. Record a deletion marker and retain recoverable data for 30 days. Preserve practice history separately. Reject stale updates to deleted IDs. A missing folder, offline drive or failed scan never means delete. |
| Clear practice history | Offer an explicit synced reset with its own generation. Older takes cannot silently reappear from an offline device. Preserve conflicting unsent work for review. |

## Implementation order and acceptance

1. **Server first.** Freeze the API contract with synthetic fixtures. Build the image, token middleware, database migrations, blob transfer, snapshot, changes, operation receipts, acknowledgement and backup. Use two independent API clients to verify cross-device convergence, failed authentication, token rotation, malformed MIDI, duplicate requests, interrupted transfers, disk limits, container recreation and restore. This milestone must run without the desktop app.
2. **Client foundations.** Base the integration on the SQLite MIDI library changes once committed. Back up both data stores. Add stable IDs, migrations, outbox and import/export adapters. Verify legacy history, replay retention, repeated migrations and identical timestamps. Keep sync disabled by default.
3. **Desktop and Android library.** Add Settings → Sync, folder selection, preview, SQLite library adapters and download management. Test a small library, then 5,000 files and a large inventory with duplicate content. Confirm the second unchanged sync transfers no MIDI bytes.
4. **Learning progress.** Integrate history saves, checkpoints, exercise attempts, tags and curriculum metadata. Test phone and desktop practising the same piece offline with different hands, Wait settings and keyboard ranges. Verify both histories, counts and resume points after reconnect and restart.
5. **Recovery and release.** Exercise interrupted transactions, delete versus edit, expired cursors, server outage, Android background restrictions and restoring onto a new phone. Verify sync introduces no audio dropouts or UI stalls. Deliver Compose deployment, a Windows x64 installer, Android APK and a short setup and recovery guide.

**First end-to-end milestone:** Connect the two devices, sync one lesson, practise the right hand on desktop and the left hand offline on Android, reconnect and see both takes exactly once on both devices. Rename the song and verify the history still follows it. Repeating sync must create no extra files or takes.
