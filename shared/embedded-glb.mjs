// Shared boundary for binary results received from the desktop helper.
export function embeddedGLB(bytes, invalid) {
  if (
    bytes.length < 28 ||
    bytes.toString('ascii', 0, 4) !== 'glTF' ||
    bytes.readUInt32LE(4) !== 2 ||
    bytes.readUInt32LE(8) !== bytes.length ||
    bytes.toString('ascii', 16, 20) !== 'JSON'
  )
    invalid()
  const end = 20 + bytes.readUInt32LE(12)
  if (
    end + 8 > bytes.length ||
    bytes.readUInt32LE(end + 4) !== 0x004e4942 ||
    end + 8 + bytes.readUInt32LE(end) !== bytes.length
  )
    invalid()
  let doc
  try {
    doc = JSON.parse(bytes.toString('utf8', 20, end))
  } catch {
    invalid()
  }
  if (
    doc?.asset?.version !== '2.0' ||
    !Array.isArray(doc.buffers) ||
    !doc.buffers.length ||
    (doc.images !== undefined && !Array.isArray(doc.images)) ||
    !doc.buffers.every(
      (b) => b && Number.isInteger(b.byteLength) && b.byteLength >= 0,
    ) ||
    doc.buffers
      .slice(1)
      .some((b) => !b.extensions?.EXT_meshopt_compression?.fallback) ||
    doc.buffers[0].byteLength > bytes.length - end - 8 ||
    [...doc.buffers, ...(doc.images ?? [])].some(
      (x) => !x || x.uri !== undefined,
    )
  )
    invalid()
  return doc
}
