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
  if (!messageBytes.length) throw new Error('Teks tersembunyi tidak boleh kosong.')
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
  if (textLength < 1 || totalPayloadBytes > 25 * 1024 * 1024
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
  if (!sameDimensions) return { ...base, mse: null, psnr: null }

  let squaredError = 0
  let sampleCount = 0
  for (let index = 0; index < original.image.data.length; index += 4) {
    for (let channel = 0; channel < 3; channel += 1) {
      const difference = original.image.data[index + channel] - result.image.data[index + channel]
      squaredError += difference * difference
      sampleCount += 1
    }
  }
  const mse = sampleCount ? squaredError / sampleCount : 0
  const psnr = mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse)
  return { ...base, mse, psnr }
}
