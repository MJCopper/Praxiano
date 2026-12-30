// Current Chromium/WebKit can convert directly. Older WebViews and Node
// runtimes use the same standard alphabet through atob/btoa.
type Decoder = { fromBase64?(text: string): Uint8Array<ArrayBuffer> }
type Encoder = { toBase64?(): string }

export function base64ToBytes(text: string): Uint8Array<ArrayBuffer> {
  const native = Uint8Array as typeof Uint8Array & Decoder
  if (native.fromBase64) return native.fromBase64(text)
  const raw = atob(text)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

export function bytesToBase64(bytes: Uint8Array): string {
  const native = bytes as Uint8Array & Encoder
  if (native.toBase64) return native.toBase64()
  // Encode complete groups of three so only the final chunk needs padding.
  const chunk = 3 * 8192
  let result = ''
  for (let i = 0; i < bytes.length; i += chunk)
    result += btoa(String.fromCharCode(...bytes.subarray(i, i + chunk)))
  return result
}
