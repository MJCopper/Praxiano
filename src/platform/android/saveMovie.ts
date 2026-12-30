import { Directory, Filesystem } from '@capacitor/filesystem'
import { bytesToBase64 } from '../../utils/foreignFormatImport'

// Keep bridge messages bounded. Publish the completed file only after all
// chunks are on disk, and clean up a partial write if the device runs out of space.
export async function saveMovie(blob: Blob) {
  if (!blob.size) throw Error('Empty video')
  const directory = Directory.External
  const name = 'Movies/Piano-' + Date.now() + '-' + crypto.randomUUID() + '.webm'
  const path = name + '.part'
  try {
    const step = 384 * 1024
    for (let i = 0; i < blob.size; i += step) {
      const data = bytesToBase64(new Uint8Array(await blob.slice(i, i + step).arrayBuffer()))
      if (i === 0) await Filesystem.writeFile({ directory, path, data, recursive: true })
      else await Filesystem.appendFile({ directory, path, data })
    }
    await Filesystem.rename({ directory, from: path, to: name })
    return (await Filesystem.getUri({ directory, path: name })).uri
  } catch (error) {
    await Filesystem.deleteFile({ directory, path }).catch(() => {})
    throw error
  }
}
