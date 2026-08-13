// SHA-256 of a blob using the browser's built-in WebCrypto.
// Same algorithm the mock server uses, so the hex strings are comparable.
export async function sha256(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', buffer)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
