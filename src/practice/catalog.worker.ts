import { analyse } from './analyseLesson'
import { base64ToBytes } from '../utils/base64'
self.onmessage = ({ data }) => {
  try {
    self.postMessage(analyse(base64ToBytes(data.base64).buffer, data.path, data.options))
  } catch {
    self.postMessage(null)
  }
}
