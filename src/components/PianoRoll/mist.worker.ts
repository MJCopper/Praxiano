import { MIST_WIDTH, MIST_HEIGHT, paintMist } from './mistField'

const pixels = new Uint8ClampedArray(MIST_WIDTH * MIST_HEIGHT * 4)
self.onmessage = ({ data: frame }: MessageEvent<number>) => {
  paintMist(pixels, frame)
  const alpha = new Uint8Array(pixels.length / 4)
  for (let i = 0; i < alpha.length; i++) alpha[i] = pixels[4 * i + 3]
  self.postMessage({ frame, alpha }, { transfer: [alpha.buffer] })
}
