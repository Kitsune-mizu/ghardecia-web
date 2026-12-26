const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
const PAYLOAD_MAGIC = new Uint8Array([71, 72, 66, 50]) // GHB2
const MAX_IMAGE_PIXELS = 40_000_000

export interface HiddenImageText {
  text: string
  description: string
}

export interface ImageComparison {
  sameDimensions: boolean
  originalWidth: number
  originalHeight: number
  resultWidth: number
  resultHeight: number
  mse: number | null
  psnr: number | null
  mae: number | null
  maxDelta: number | null
  changedPixels: number | null
  totalPixels: number
  changedPixelPercent: number | null
  changedChannels: number | null
}

async function imagePixels(blob: Blob): Promise<{ canvas: HTMLCanvasElement; context: CanvasRenderingContext2D; image: ImageData }> {
  const bitmap = await createImageBitmap(blob)
  if (bitmap.width < 1 || bitmap.height < 1 || bitmap.width * bitmap.height > MAX_IMAGE_PIXELS) {
    bitmap.close()
    throw new Error('Resolusi gambar terlalu besar untuk diproses di browser (maksimum 40 megapiksel).')
  }
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) {
    bitmap.close()
    throw new Error('Canvas 2D tidak tersedia.')
  }
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  return { canvas, context, image: context.getImageData(0, 0, canvas.width, canvas.height) }
}

function writeUint32(target: Uint8Array, offset: number, value: number) {
  target[offset] = (value >>> 24) & 255
  target[offset + 1] = (value >>> 16) & 255
  target[offset + 2] = (value >>> 8) & 255
  target[offset + 3] = value & 255
}

function readUint32(source: Uint8Array, offset: number): number {
  return (((source[offset] * 256 + source[offset + 1]) * 256 + source[offset + 2]) * 256 + source[offset + 3]) >>> 0
}

function setPayloadBit(image: ImageData, bitIndex: number, bit: number) {
  const dataIndex = (Math.floor(bitIndex / 3) * 4) + (bitIndex % 3)
  image.data[dataIndex] = (image.data[dataIndex] & 0xfe) | bit
}

function readPayloadByte(image: ImageData, startBit: number): number {
  let value = 0
  for (let bit = 0; bit < 8; bit += 1) {
    const bitIndex = startBit + bit
    const dataIndex = (Math.floor(bitIndex / 3) * 4) + (bitIndex % 3)
    value = (value << 1) | (image.data[dataIndex] & 1)
  }
  return value
}

export async function embedLsbMessage(
  blob: Blob,
  message: string,
  description = '',
): Promise<{ dataUrl: string; mse: number; psnr: number; bytes: number; descriptionBytes: number }> {
  const { canvas, context, image } = await imagePixels(blob)
  const original = image.data.slice()
  const messageBytes = encoder.encode(message)
  const descriptionBytes = encoder.encode(description)
  if (!messageBytes.length && !descriptionBytes.length) throw new Error('Isi minimal teks atau deskripsi tersembunyi.')
  if (messageBytes.length > 0xffffffff || descriptionBytes.length > 0xffffffff) {
    throw new Error('Teks atau deskripsi terlalu panjang.')
  }

  // Binary structure: magic (4), text length (4), description length (4), UTF-8 text, UTF-8 description.
  const payload = new Uint8Array(12 + messageBytes.length + descriptionBytes.length)
  payload.set(PAYLOAD_MAGIC, 0)
  writeUint32(payload, 4, messageBytes.length)
  writeUint32(payload, 8, descriptionBytes.length)
  payload.set(messageBytes, 12)
  payload.set(descriptionBytes, 12 + messageBytes.length)

  const requiredBits = payload.length * 8
  const availableBits = canvas.width * canvas.height * 3
  if (requiredBits > availableBits) {
    const capacity = Math.max(0, Math.floor(availableBits / 8) - 12)
    throw new Error(`Gambar terlalu kecil. Total teks + deskripsi melebihi kapasitas sekitar ${capacity} byte.`)
  }

  for (let bitIndex = 0; bitIndex < requiredBits; bitIndex += 1) {
    const bit = (payload[Math.floor(bitIndex / 8)] >>> (7 - (bitIndex % 8))) & 1
    setPayloadBit(image, bitIndex, bit)
  }

  context.putImageData(image, 0, 0)
  let squaredError = 0
  let sampleCount = 0
  for (let index = 0; index < image.data.length; index += 4) {
    for (let channel = 0; channel < 3; channel += 1) {
      const difference = original[index + channel] - image.data[index + channel]
      squaredError += difference * difference
      sampleCount += 1
    }
  }
  const mse = sampleCount ? squaredError / sampleCount : 0
  const psnr = mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse)
  return {
    dataUrl: canvas.toDataURL('image/png'),
    mse,
    psnr,
    bytes: messageBytes.length,
    descriptionBytes: descriptionBytes.length,
  }
}

export async function extractLsbPayload(blob: Blob): Promise<HiddenImageText> {
  const { canvas, image } = await imagePixels(blob)
  const availableBits = canvas.width * canvas.height * 3
  if (availableBits < 32) throw new Error('Gambar terlalu kecil atau tidak berisi payload LSB.')

  const readBytes = (startBit: number, length: number) => {
    const payload = new Uint8Array(length)
    for (let index = 0; index < length; index += 1) {
      payload[index] = readPayloadByte(image, startBit + index * 8)
    }
    return payload
  }

  const firstFourBytes = readBytes(0, 4)
  let textLength = 0
  let descriptionLength = 0
  let payloadStartBit = 32

  if (PAYLOAD_MAGIC.every((byte, index) => firstFourBytes[index] === byte)) {
    if (availableBits < 96) throw new Error('Header payload steganografi tidak lengkap.')
    const lengths = readBytes(32, 8)
    textLength = readUint32(lengths, 0)
    descriptionLength = readUint32(lengths, 4)
    payloadStartBit = 96
  } else {
    // Backward compatibility for images created by the first single-message LSB lab.
    textLength = readUint32(firstFourBytes, 0)
  }

  const totalPayloadBytes = textLength + descriptionLength
  if ((textLength + descriptionLength) < 1 || totalPayloadBytes > 25 * 1024 * 1024
    || payloadStartBit + totalPayloadBytes * 8 > availableBits) {
    throw new Error('Tidak ditemukan payload teks/deskripsi LSB yang valid pada gambar ini.')
  }

  const data = readBytes(payloadStartBit, totalPayloadBytes)
  try {
    return {
      text: decoder.decode(data.slice(0, textLength)),
      description: descriptionLength ? decoder.decode(data.slice(textLength)) : '',
    }
  } catch {
    throw new Error('Payload ditemukan, tetapi teks UTF-8 tidak valid.')
  }
}

export async function extractLsbMessage(blob: Blob): Promise<string> {
  return (await extractLsbPayload(blob)).text
}

export async function compareImageQuality(originalBlob: Blob, resultBlob: Blob): Promise<ImageComparison> {
  const [original, result] = await Promise.all([imagePixels(originalBlob), imagePixels(resultBlob)])
  const sameDimensions = original.canvas.width === result.canvas.width
    && original.canvas.height === result.canvas.height
  const base = {
    sameDimensions,
    originalWidth: original.canvas.width,
    originalHeight: original.canvas.height,
    resultWidth: result.canvas.width,
    resultHeight: result.canvas.height,
  }
  if (!sameDimensions) return {
    ...base, mse: null, psnr: null, mae: null, maxDelta: null,
    changedPixels: null, totalPixels: result.canvas.width * result.canvas.height,
    changedPixelPercent: null, changedChannels: null,
  }

  let squaredError = 0
  let absoluteError = 0
  let maxDelta = 0
  let changedPixels = 0
  let changedChannels = 0
  const totalPixels = original.canvas.width * original.canvas.height
  const totalChannels = totalPixels * 3
  for (let index = 0; index < original.image.data.length; index += 4) {
    let pixelChanged = false
    for (let channel = 0; channel < 3; channel += 1) {
      const difference = Math.abs(original.image.data[index + channel] - result.image.data[index + channel])
      squaredError += difference * difference
      absoluteError += difference
      if (difference > 0) {
        changedChannels += 1
        pixelChanged = true
      }
      if (difference > maxDelta) maxDelta = difference
    }
    if (pixelChanged) changedPixels += 1
  }
  const mse = totalChannels ? squaredError / totalChannels : 0
  const mae = totalChannels ? absoluteError / totalChannels : 0
  const psnr = mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse)
  return {
    ...base, mse, psnr, mae, maxDelta, changedPixels, totalPixels,
    changedPixelPercent: totalPixels ? (changedPixels / totalPixels) * 100 : 0,
    changedChannels,
  }
}

export interface ImageDifferenceViews {
  mask: Blob
  overlay: Blob
  width: number
  height: number
  changedPixels: number
  totalPixels: number
  changedPercent: number
}

function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Gagal membuat citra visualisasi perbedaan.'))
    }, 'image/png')
  })
}

/**
 * Builds two visual aids from exact RGB pixel differences:
 * - mask: black means unchanged, white means at least one changed RGB channel.
 * - overlay: keeps the result image and paints changed pixels solid red.
 *
 * This intentionally marks changed pixels, not rectangular areas. LSB changes
 * are typically sparse and dispersed, so region boxes could imply false blocks.
 */
export async function createImageDifferenceViews(
  originalBlob: Blob,
  resultBlob: Blob,
): Promise<ImageDifferenceViews> {
  const [original, result] = await Promise.all([
    imagePixels(originalBlob),
    imagePixels(resultBlob),
  ])
  const width = original.canvas.width
  const height = original.canvas.height
  if (width !== result.canvas.width || height !== result.canvas.height) {
    throw new Error('Peta perbedaan membutuhkan dua gambar dengan resolusi yang sama.')
  }

  const maskCanvas = document.createElement('canvas')
  maskCanvas.width = width
  maskCanvas.height = height
  const maskContext = maskCanvas.getContext('2d', { willReadFrequently: true })
  if (!maskContext) throw new Error('Canvas untuk peta perbedaan tidak tersedia.')

  const mask = maskContext.createImageData(width, height)
  const overlay = result.image.data.slice()
  let changedPixels = 0
  const totalPixels = width * height

  for (let index = 0; index < result.image.data.length; index += 4) {
    const changed =
      original.image.data[index] !== result.image.data[index] ||
      original.image.data[index + 1] !== result.image.data[index + 1] ||
      original.image.data[index + 2] !== result.image.data[index + 2]

    if (changed) {
      changedPixels += 1
      mask.data[index] = 255
      mask.data[index + 1] = 255
      mask.data[index + 2] = 255
      mask.data[index + 3] = 255

      overlay[index] = 255
      overlay[index + 1] = 36
      overlay[index + 2] = 36
      overlay[index + 3] = 255
    } else {
      mask.data[index] = 0
      mask.data[index + 1] = 0
      mask.data[index + 2] = 0
      mask.data[index + 3] = 255
    }
  }

  maskContext.putImageData(mask, 0, 0)
  const overlayCanvas = document.createElement('canvas')
  overlayCanvas.width = width
  overlayCanvas.height = height
  const overlayContext = overlayCanvas.getContext('2d', { willReadFrequently: true })
  if (!overlayContext) throw new Error('Canvas overlay perbedaan tidak tersedia.')
  const overlayImage = new ImageData(overlay, width, height)
  overlayContext.putImageData(overlayImage, 0, 0)

  const [maskBlob, overlayBlob] = await Promise.all([
    canvasBlob(maskCanvas),
    canvasBlob(overlayCanvas),
  ])
  return {
    mask: maskBlob,
    overlay: overlayBlob,
    width,
    height,
    changedPixels,
    totalPixels,
    changedPercent: totalPixels ? (changedPixels / totalPixels) * 100 : 0,
  }
}

export interface PngTextMetadata {
  title?: string
  description?: string
  author?: string
  source?: string
  copyright?: string
  comment?: string
  [key: string]: string | undefined
}

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = encoder.encode(type)
  const chunk = new Uint8Array(12 + data.length)
  writeUint32(chunk, 0, data.length)
  chunk.set(typeBytes, 4)
  chunk.set(data, 8)
  const crcInput = new Uint8Array(typeBytes.length + data.length)
  crcInput.set(typeBytes, 0)
  crcInput.set(data, typeBytes.length)
  writeUint32(chunk, 8 + data.length, crc32(crcInput))
  return chunk
}

function makeInternationalTextChunk(keyword: string, value: string): Uint8Array {
  const key = encoder.encode(keyword)
  const text = encoder.encode(value)
  const data = new Uint8Array(key.length + 5 + text.length)
  let offset = 0
  data.set(key, offset); offset += key.length
  data[offset++] = 0
  data[offset++] = 0
  data[offset++] = 0
  data[offset++] = 0
  data[offset++] = 0
  data.set(text, offset)
  return makePngChunk('iTXt', data)
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

function xmpPacket(metadata: PngTextMetadata): string {
  const title = escapeXml(metadata.title ?? '')
  const description = escapeXml(metadata.description ?? '')
  const author = escapeXml(metadata.author ?? '')
  const source = escapeXml(metadata.source ?? '')
  const copyright = escapeXml(metadata.copyright ?? '')
  return '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/">' +
    '<dc:title><rdf:Alt><rdf:li xml:lang="x-default">' + title + '</rdf:li></rdf:Alt></dc:title>' +
    '<dc:description><rdf:Alt><rdf:li xml:lang="x-default">' + description + '</rdf:li></rdf:Alt></dc:description>' +
    '<dc:creator><rdf:Seq><rdf:li>' + author + '</rdf:li></rdf:Seq></dc:creator>' +
    '<dc:rights><rdf:Alt><rdf:li xml:lang="x-default">' + copyright + '</rdf:li></rdf:Alt></dc:rights>' +
    '<photoshop:Source>' + source + '</photoshop:Source></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>'
}

export async function addPngTextMetadata(blob: Blob, metadata: PngTextMetadata): Promise<Blob> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  if (bytes.length < 20 || !PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) {
    throw new Error('Metadata gambar hanya dapat ditulis ke PNG.')
  }
  const fields: Array<[string, string]> = [
    ['Title', metadata.title ?? ''],
    ['Description', metadata.description ?? ''],
    ['Author', metadata.author ?? ''],
    ['Source', metadata.source ?? ''],
    ['Copyright', metadata.copyright ?? ''],
    ['Comment', metadata.comment ?? ''],
  ]
  const chunks = fields.filter(([, value]) => value.trim())
    .map(([key, value]) => makeInternationalTextChunk(key, value))
  if (fields.some(([, value]) => value.trim())) {
    chunks.push(makeInternationalTextChunk('XML:com.adobe.xmp', xmpPacket(metadata)))
  }

  const kept: Uint8Array[] = [bytes.slice(0, 8)]
  let offset = 8
  let foundEnd = false
  while (offset + 12 <= bytes.length) {
    const length = readUint32(bytes, offset)
    const chunkEnd = offset + 12 + length
    if (chunkEnd > bytes.length) throw new Error('Struktur PNG tidak lengkap.')
    const chunkType = decoder.decode(bytes.slice(offset + 4, offset + 8))
    if (chunkType === 'IEND') {
      kept.push(...chunks, bytes.slice(offset, chunkEnd))
      foundEnd = true
      offset = chunkEnd
      break
    }
    if (chunkType !== 'iTXt') kept.push(bytes.slice(offset, chunkEnd))
    else {
      const data = bytes.slice(offset + 8, offset + 8 + length)
      const zero = data.indexOf(0)
      const keyword = zero >= 0 ? decoder.decode(data.slice(0, zero)) : ''
      if (!fields.some(([key]) => key === keyword) && keyword !== 'XML:com.adobe.xmp') {
        kept.push(bytes.slice(offset, chunkEnd))
      }
    }
    offset = chunkEnd
  }
  if (!foundEnd) throw new Error('Chunk akhir PNG (IEND) tidak ditemukan.')
  if (offset < bytes.length) kept.push(bytes.slice(offset))
  const size = kept.reduce((sum, part) => sum + part.length, 0)
  const output = new Uint8Array(size)
  let cursor = 0
  for (const part of kept) { output.set(part, cursor); cursor += part.length }
  return new Blob([output], { type: 'image/png' })
}

export async function readPngTextMetadata(blob: Blob): Promise<PngTextMetadata> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  if (bytes.length < 20 || !PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) return {}
  const metadata: PngTextMetadata = {}
  const decoderLoose = new TextDecoder('utf-8')
  let offset = 8
  while (offset + 12 <= bytes.length) {
    const length = readUint32(bytes, offset)
    const chunkEnd = offset + 12 + length
    if (chunkEnd > bytes.length) break
    const type = decoder.decode(bytes.slice(offset + 4, offset + 8))
    const data = bytes.slice(offset + 8, offset + 8 + length)
    if (type === 'iTXt') {
      const keyEnd = data.indexOf(0)
      if (keyEnd > 0 && data.length > keyEnd + 4) {
        const keyword = decoderLoose.decode(data.slice(0, keyEnd))
        const compressed = data[keyEnd + 1]
        const langEnd = data.indexOf(0, keyEnd + 3)
        const translatedEnd = langEnd >= 0 ? data.indexOf(0, langEnd + 1) : -1
        const textStart = translatedEnd >= 0 ? translatedEnd + 1 : data.length
        if (!compressed && textStart <= data.length) {
          const value = decoderLoose.decode(data.slice(textStart))
          const keyMap: Record<string, string> = {
            Title: 'title', Description: 'description', Author: 'author',
            Source: 'source', Copyright: 'copyright', Comment: 'comment',
          }
          const mapped = keyMap[keyword]
          if (mapped) metadata[mapped] = value
          else if (keyword === 'XML:com.adobe.xmp') metadata.xmp = value
          else metadata[keyword] = value
        }
      }
    } else if (type === 'tEXt') {
      const keyEnd = data.indexOf(0)
      if (keyEnd > 0) {
        const keyword = decoderLoose.decode(data.slice(0, keyEnd))
        const value = decoderLoose.decode(data.slice(keyEnd + 1))
        const keyMap: Record<string, string> = {
          Title: 'title', Description: 'description', Author: 'author',
          Source: 'source', Copyright: 'copyright', Comment: 'comment',
        }
        const mapped = keyMap[keyword]
        if (mapped && !metadata[mapped]) metadata[mapped] = value
      }
    }
    offset = chunkEnd
    if (type === 'IEND') break
  }
  return metadata
}

export async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
