# Sync your devices

Start the [personal server](SERVER.md) and keep your token private. Sync starts disabled.

1. On the device with your music, open **Settings → Sync**. Enter the server address and API token.
2. Leave the folder blank for your whole library, or enter one folder such as `Lessons/Classical`. Folder names are relative to your library.
3. Choose **Preview** to check matches and transfers. Choose **Connect and sync** when ready.
4. Use the same address and token on your other device. Wait for the first download to finish.

**Stored items** compares this device with the server across all folders. Choose **Preview** to refresh the server totals without transferring files. A dash means the count is unavailable. Totals can differ when you sync one folder or use **Progress only**.

**Progress only** updates songs already matched on both devices. Android can wait for Wi-Fi before transferring MIDI files. Favourites, tags, tempo corrections, lesson grades, checkpoints, scored takes and exercise results travel with your progress. Audio devices, keyboard settings, PDFs and note replay recordings stay local.

You can practise offline. While Praxiano is open and visible, changes sync three seconds after the last edit or save. Praxiano checks for remote changes every minute when idle. Playback and active Wait practice interrupt automatic transfers. Pause or stop practising to let them resume.

The cloud icon opens **Settings → Sync** and shows pending changes, transfers, offline status and errors. Failed connections retry after 5, 10, 20 and 40 seconds, then once a minute. After an authentication error, check the token and choose **Sync now**.

Praxiano gives pending changes up to 2.5 seconds to sync when you close the desktop app or leave the mobile app. Your phone may suspend the app sooner. Changes saved locally are checked again next time you open it.

Choose **Sync now** before switching devices. If a song is open, close it to receive pending changes. Use **Sync now** to resolve conflicting marks and checkpoints. Different versions can appear as separate songs with a local suffix.

**Pause** stops automatic transfers. **Disconnect** forgets this connection and keeps your local songs. Removing a downloaded song on Android leaves the server copy in place. **Restore removed downloads** allows those songs to download again.

Sync can bring back local history you've cleared. Keep separate backups and use the server's restore procedure for recovery.
