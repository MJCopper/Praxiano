import { analyse } from './analyseLesson'
import { base64ToBytes } from '../utils/foreignFormatImport'
self.onmessage = ({ data }) => {
  try {
    self.postMessage(analyse(base64ToBytes(data.base64).slice().buffer, data.path, data.options))
  } catch {
    self.postMessage(null)
  }
}
