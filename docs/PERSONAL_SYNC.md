# Sync your devices

Use sync to keep your songs and progress together on your computer, phone or tablet. You can also use Praxiano on one device without setting up sync.

## Connect for the first time

You’ll need your private server address and API token. If you run your own server, follow the [server setup guide](SERVER.md) first. Keep the token private.

1. Start on the device that holds your music. Open **☰ → Settings → Sync**.
2. Enter the server address and token. Give this device a name you’ll recognise.
3. Leave the folder blank for your whole library, or choose one folder such as `Lessons/Classical`.
4. Choose **Preview** to see what will change. Select **Connect and sync** and wait for it to finish.
5. Repeat on your other device using the same address and token. Give it a different name.

## Sync MusicXML scores

Use Praxiano Server 2.2 and update the app on each device. Sync transfers the original score, including compressed MXL files. Each device prepares playback automatically. If you see a message about skipped scores, [update your server](SERVER.md#update-the-server) and choose **Sync now**.

## Switch devices

You can practise offline. When you’re back online, pause playback and keep Praxiano open. Choose **Sync now** before switching devices, then **Sync now** on the other device.

**Progress only** updates songs that are already on both devices. Your keyboard and sound settings, PDFs and note replay recordings stay on each device.

## Folders and the Recycle Bin

Sync includes empty folders. Moving a song to the Recycle Bin or restoring it also updates your other devices on their next sync. Whole-library sync also shares how long to keep removed items. **Progress only** leaves folders and retention unchanged.

**Permanent deletion also applies to synced devices.** When you empty the bin, the next sync removes the deleted songs, their revisions and their practice history from the server. Other devices receive the deletion when they sync. A newer restoration or conflicting local edit needs review.

The server empties the bin after 30 days by default. Choose manual retention to keep deleted songs until you remove them yourself. If two devices change the retention period independently, choose the same value on both and sync again.

## Update a song on all devices

Update Praxiano on each device and sync them before replacing songs. [Import the revised lessons](LIBRARY_TRAINING.md#update-your-lessons) on one device and choose **Sync now**. On the other devices, close the song, turn off **Progress only** and choose **Sync now**. An unchanged copy will update in place.

If two devices edited the same song independently, check **Preview**. Praxiano keeps a separate copy marked **local** when it can safely save both. Compare the two versions before deleting either one.

## If something is missing

- Open **Preview → Pending changes** to see what’s waiting to transfer. On Android, check whether downloads are waiting for Wi-Fi.
- Check the folder selection on both devices. **Storage comparison** counts all folders, so totals can differ.
- Close the song and select **Sync now** to receive changes to it.
- Choose **Verify Sync** to check for missing or damaged songs. This check leaves your files unchanged.
- To download songs you removed on Android, choose **Connection → Restore removed downloads**.

Use **Pause** to stop automatic transfers or **Connection → Disconnect** to forget the server. Your local songs stay on the device. Keep a separate backup in case you need to recover earlier work.

[Player guide](README.md)
