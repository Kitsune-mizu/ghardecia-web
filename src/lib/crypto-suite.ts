const encoder = new TextEncoder()

export type CipherMode = 'encrypt' | 'decrypt'

export function caesarCipher(value: string, shift: number, mode: CipherMode = 'encrypt'): string {
  if (!Number.isFinite(shift)) throw new Error('Kunci Caesar harus berupa angka.')
  const normalized = ((Math.trunc(shift) % 26) + 26) % 26
  const offset = mode === 'decrypt' ? (26 - normalized) % 26 : normalized
  return value.replace(/[a-z]/gi, (character) => {
    const base = character === character.toUpperCase() ? 65 : 97
    return String.fromCharCode(((character.charCodeAt(0) - base + offset) % 26) + base)
  })
}

export function vigenereCipher(value: string, key: string, mode: CipherMode = 'encrypt'): string {
  const shifts = key.toUpperCase().replace(/[^A-Z]/g, '').split('').map((character) => character.charCodeAt(0) - 65)
  if (!shifts.length) throw new Error('Kunci Vigenère harus memiliki setidaknya satu huruf A–Z.')
  let keyIndex = 0
  return value.replace(/[a-z]/gi, (character) => {
    const base = character === character.toUpperCase() ? 65 : 97
    const offset = shifts[keyIndex % shifts.length]
    keyIndex += 1
    const shift = mode === 'decrypt' ? (26 - offset) : offset
    return String.fromCharCode(((character.charCodeAt(0) - base + shift) % 26) + base)
  })
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  return btoa(binary)
}

function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0))
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(buffer).set(bytes)
  return buffer
}

interface AesPayload {
  version: 1
  algorithm: 'AES-256-GCM'
  kdf: 'PBKDF2-SHA-256'
  iterations: number
  salt: string
  iv: string
  ciphertext: string
}

export async function encryptAesGcm(plaintext: string, passphrase: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Web Crypto API tidak tersedia. Gunakan localhost atau HTTPS.')
  if (passphrase.length < 8) throw new Error('Passphrase minimal 8 karakter.')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 210000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt'])
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, tagLength: 128 }, key, encoder.encode(plaintext))
  const payload: AesPayload = { version: 1, algorithm: 'AES-256-GCM', kdf: 'PBKDF2-SHA-256', iterations: 210000, salt: toBase64(salt), iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(ciphertext)) }
  return JSON.stringify(payload, null, 2)
}

export async function decryptAesGcm(payloadText: string, passphrase: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Web Crypto API tidak tersedia. Gunakan localhost atau HTTPS.')
  if (passphrase.length < 8) throw new Error('Passphrase minimal 8 karakter.')
  let payload: AesPayload
  try { payload = JSON.parse(payloadText) as AesPayload } catch { throw new Error('Payload bukan JSON yang valid.') }
  if (payload.version !== 1 || payload.algorithm !== 'AES-256-GCM' || payload.kdf !== 'PBKDF2-SHA-256') throw new Error('Format payload tidak dikenali.')
  if (!Number.isInteger(payload.iterations) || payload.iterations < 100000 || payload.iterations > 1000000) throw new Error('Parameter iterasi PBKDF2 tidak valid.')
  if (typeof payload.salt !== 'string' || typeof payload.iv !== 'string' || typeof payload.ciphertext !== 'string') throw new Error('Payload AES tidak lengkap.')
  const salt = fromBase64(payload.salt), iv = fromBase64(payload.iv), ciphertext = fromBase64(payload.ciphertext)
  if (salt.length !== 16 || iv.length !== 12 || ciphertext.length < 16) throw new Error('Payload AES rusak.')
  const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: toArrayBuffer(salt), iterations: payload.iterations, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['decrypt'])
  try {
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv), tagLength: 128 }, key, toArrayBuffer(ciphertext))
    return new TextDecoder('utf-8', { fatal: true }).decode(plaintext)
  } catch { throw new Error('Dekripsi gagal. Passphrase salah atau payload telah diubah.') }
}

async function imagePixels(blob: Blob): Promise<{ canvas: HTMLCanvasElement; context: CanvasRenderingContext2D; image: ImageData }> {
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width; canvas.height = bitmap.height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) { bitmap.close(); throw new Error('Canvas 2D tidak tersedia.') }
  context.drawImage(bitmap, 0, 0); bitmap.close()
  return { canvas, context, image: context.getImageData(0, 0, canvas.width, canvas.height) }
}

export async function embedLsbMessage(blob: Blob, message: string): Promise<{ dataUrl: string; mse: number; psnr: number; bytes: number }> {
  const { canvas, context, image } = await imagePixels(blob)
  const original = image.data.slice(), messageBytes = encoder.encode(message)
  if (!messageBytes.length) throw new Error('Pesan steganografi tidak boleh kosong.')
  const payload = new Uint8Array(messageBytes.length + 4)
  payload[0] = (messageBytes.length >>> 24) & 255; payload[1] = (messageBytes.length >>> 16) & 255; payload[2] = (messageBytes.length >>> 8) & 255; payload[3] = messageBytes.length & 255
  payload.set(messageBytes, 4)
  const requiredBits = payload.length * 8, availableBits = canvas.width * canvas.height * 3
  if (requiredBits > availableBits) throw new Error('Gambar terlalu kecil. Kapasitas pesan sekitar ' + Math.max(0, Math.floor(availableBits / 8) - 4) + ' byte.')
  for (let bitIndex = 0; bitIndex < requiredBits; bitIndex += 1) {
    const bit = (payload[Math.floor(bitIndex / 8)] >>> (7 - (bitIndex % 8))) & 1
    const dataIndex = (Math.floor(bitIndex / 3) * 4) + (bitIndex % 3)
    image.data[dataIndex] = (image.data[dataIndex] & 0xfe) | bit
  }
  context.putImageData(image, 0, 0)
  let squaredError = 0, sampleCount = 0
  for (let index = 0; index < image.data.length; index += 4) for (let channel = 0; channel < 3; channel += 1) {
    const difference = original[index + channel] - image.data[index + channel]
    squaredError += difference * difference; sampleCount += 1
  }
  const mse = sampleCount ? squaredError / sampleCount : 0
  const psnr = mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse)
  return { dataUrl: canvas.toDataURL('image/png'), mse, psnr, bytes: messageBytes.length }
}

export async function extractLsbMessage(blob: Blob): Promise<string> {
  const { canvas, image } = await imagePixels(blob)
  const availableBits = canvas.width * canvas.height * 3
  if (availableBits < 32) throw new Error('Gambar terlalu kecil atau tidak berisi payload LSB.')
  const readByte = (startBit: number) => {
    let value = 0
    for (let bit = 0; bit < 8; bit += 1) {
      const bitIndex = startBit + bit
      const dataIndex = (Math.floor(bitIndex / 3) * 4) + (bitIndex % 3)
      value = (value << 1) | (image.data[dataIndex] & 1)
    }
    return value
  }
  let length = 0
  for (let index = 0; index < 4; index += 1) length = (length * 256) + readByte(index * 8)
  if (length < 1 || 32 + length * 8 > availableBits) throw new Error('Tidak ditemukan pesan LSB yang valid pada gambar ini.')
  const payload = new Uint8Array(length)
  for (let index = 0; index < length; index += 1) payload[index] = readByte(32 + index * 8)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(payload) }
  catch { throw new Error('Payload ditemukan, tetapi teks UTF-8 tidak valid.') }
}
