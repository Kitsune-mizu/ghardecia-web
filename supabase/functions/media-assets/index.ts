import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.90.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Expose-Headers': 'X-Original-Filename, X-Encrypted-Size, Content-Disposition',
}
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const MAGIC = new Uint8Array([71, 72, 65, 49]) // GHA1
const MAX_IMAGE_BYTES = 25 * 1024 * 1024

// Only these explicitly selected marketing images may be served publicly.
// All other unlinked protected assets remain admin-only.
const PUBLIC_MARKETING_ASSET_IDS = new Set([
  '19777b64-8a59-4101-8997-1b1eb59be950',
  'b3e40ce6-b6be-412c-b9af-5166e6fef4d7',
])

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function readSecretKey(): string | undefined {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (legacy) return legacy
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS')
  if (!keys) return undefined
  try {
    const parsed = JSON.parse(keys) as Record<string, string>
    return parsed.default ?? Object.values(parsed)[0]
  } catch {
    return undefined
  }
}

const supabaseUrl = Deno.env.get('SUPABASE_URL')
const serviceRoleKey = readSecretKey()
if (!supabaseUrl || !serviceRoleKey) throw new Error('Supabase server environment is incomplete.')
const adminDb = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

let cachedDriveToken = ''
let cachedDriveTokenExpiry = 0

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(buffer).set(bytes)
  return buffer
}

function base64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function base64ToBytes(value: string): Uint8Array {
  const normalized = value.trim()
  if (
    normalized.length === 0 ||
    normalized.length % 4 !== 0 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(normalized)
  ) {
    throw new Error('Invalid Base64 value.')
  }
  const bytes = Uint8Array.from(atob(normalized), (character) => character.charCodeAt(0))
  if (bytesToBase64(bytes) !== normalized) throw new Error('Non-canonical Base64 value.')
  return bytes
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const size = parts.reduce((total, part) => total + part.length, 0)
  const result = new Uint8Array(size)
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}

async function encryptionKey(): Promise<CryptoKey> {
  const secret = Deno.env.get('AES_MASTER_KEY_BASE64')
  if (!secret) throw new HttpError(503, 'AES_MASTER_KEY_BASE64 belum dikonfigurasi di server.')
  let raw: Uint8Array
  try { raw = base64ToBytes(secret) } catch { throw new HttpError(500, 'AES master key bukan Base64 yang valid.') }
  if (raw.length !== 32) throw new HttpError(500, 'AES master key harus berukuran tepat 32 byte (Base64).')
  return crypto.subtle.importKey('raw', toArrayBuffer(raw), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

async function encryptBytes(plain: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await encryptionKey()
  const encrypted = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(plain),
  ))
  return concatBytes(MAGIC, iv, encrypted)
}

async function decryptBytes(envelope: Uint8Array): Promise<Uint8Array> {
  if (envelope.length < 32 || !MAGIC.every((byte, index) => envelope[index] === byte)) {
    throw new HttpError(400, 'Format file terenkripsi tidak dikenali.')
  }
  try {
    const iv = envelope.slice(4, 16)
    const ciphertext = envelope.slice(16)
    const key = await encryptionKey()
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(ciphertext),
    )
    return new Uint8Array(plain)
  } catch (cause) {
    if (cause instanceof HttpError) throw cause
    throw new HttpError(400, 'Dekripsi gagal. File rusak atau kunci server tidak cocok.')
  }
}

async function encryptFilename(filename: string): Promise<string> {
  return bytesToBase64(await encryptBytes(encoder.encode(filename)))
}

async function decryptFilename(ciphertext: string): Promise<string> {
  return decoder.decode(await decryptBytes(base64ToBytes(ciphertext)))
}

async function encryptImage(file: File, filename: string): Promise<Uint8Array> {
  const image = new Uint8Array(await file.arrayBuffer())
  const metadata = encoder.encode(JSON.stringify({ filename, mime_type: 'image/png' }))
  const length = new Uint8Array(4)
  new DataView(length.buffer).setUint32(0, metadata.length, false)
  return encryptBytes(concatBytes(length, metadata, image))
}

async function decryptImage(envelope: Uint8Array): Promise<{ filename: string; mime_type: string; image: Uint8Array }> {
  const plain = await decryptBytes(envelope)
  if (plain.length < 5) throw new HttpError(400, 'Isi file terenkripsi tidak lengkap.')
  const metadataLength = new DataView(plain.buffer, plain.byteOffset, 4).getUint32(0, false)
  if (metadataLength < 2 || metadataLength > plain.length - 4) throw new HttpError(400, 'Metadata gambar tidak valid.')
  let metadata: { filename?: string; mime_type?: string }
  try {
    metadata = JSON.parse(decoder.decode(plain.slice(4, 4 + metadataLength)))
  } catch {
    throw new HttpError(400, 'Metadata gambar tidak dapat dibaca.')
  }
  const image = plain.slice(4 + metadataLength)
  if (!metadata.filename || metadata.mime_type !== 'image/png' || image.length === 0) {
    throw new HttpError(400, 'Isi gambar terenkripsi tidak valid.')
  }
  return { filename: metadata.filename, mime_type: metadata.mime_type, image }
}

async function driveAccessToken(): Promise<string> {
  if (cachedDriveToken && Date.now() < cachedDriveTokenExpiry - 60_000) return cachedDriveToken

  const rawAccount = Deno.env.get('GOOGLE_SERVICE_ACCOUNT_JSON')
  if (rawAccount) {
    let account: { client_email?: string; private_key?: string }
    try { account = JSON.parse(rawAccount) } catch { throw new HttpError(500, 'GOOGLE_SERVICE_ACCOUNT_JSON bukan JSON yang valid.') }
    if (!account.client_email || !account.private_key) throw new HttpError(500, 'Service account tidak memiliki client_email/private_key.')

    const pem = account.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '')
    const pkcs8 = base64ToBytes(pem)
    const privateKey = await crypto.subtle.importKey(
      'pkcs8',
      toArrayBuffer(pkcs8),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    )
    const now = Math.floor(Date.now() / 1000)
    const header = base64Url(encoder.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })))
    const claims = base64Url(encoder.encode(JSON.stringify({
      iss: account.client_email,
      scope: 'https://www.googleapis.com/auth/drive',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })))
    const unsigned = `${header}.${claims}`
    const signature = new Uint8Array(await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      privateKey,
      toArrayBuffer(encoder.encode(unsigned)),
    ))
    const assertion = `${unsigned}.${base64Url(signature)}`
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    })
    const result = await response.json()
    if (!response.ok || !result.access_token) throw new HttpError(502, 'Google OAuth gagal memberikan access token untuk Service Account.')
    cachedDriveToken = result.access_token as string
    cachedDriveTokenExpiry = Date.now() + Number(result.expires_in ?? 3600) * 1000
    return cachedDriveToken
  }

  const clientId = Deno.env.get('GOOGLE_CLIENT_ID')
  const clientSecret = Deno.env.get('GOOGLE_CLIENT_SECRET')
  const refreshToken = Deno.env.get('GOOGLE_REFRESH_TOKEN')
  if (!clientId || !clientSecret || !refreshToken) {
    throw new HttpError(503, 'Konfigurasi Google Drive belum lengkap. Atur OAuth Client ID/Secret/Refresh Token atau Service Account untuk Shared Drive.')
  }
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  })
  const result = await response.json()
  if (!response.ok || !result.access_token) throw new HttpError(502, 'Google OAuth gagal memperbarui akses Drive. Periksa refresh token dan izin OAuth.')
  cachedDriveToken = result.access_token as string
  cachedDriveTokenExpiry = Date.now() + Number(result.expires_in ?? 3600) * 1000
  return cachedDriveToken
}

async function driveUpload(assetId: string, encrypted: Uint8Array): Promise<string> {
  const folderId = Deno.env.get('GOOGLE_DRIVE_FOLDER_ID')
  if (!folderId) throw new HttpError(503, 'GOOGLE_DRIVE_FOLDER_ID belum dikonfigurasi di server.')
  const token = await driveAccessToken()
  const boundary = `ghardecia_${crypto.randomUUID()}`
  const metadata = encoder.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({
      name: `${assetId}.enc`,
      mimeType: 'application/octet-stream',
      parents: [folderId],
    })}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`,
  )
  const ending = encoder.encode(`\r\n--${boundary}--`)
  const response = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
    body: new Blob([toArrayBuffer(metadata), toArrayBuffer(encrypted), toArrayBuffer(ending)]),
  })
  const result = await response.json()
  if (!response.ok || !result.id) throw new HttpError(502, 'Gagal menyimpan file terenkripsi ke Google Drive.')
  return result.id as string
}

async function driveDownload(fileId: string): Promise<Uint8Array> {
  const token = await driveAccessToken()
  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!response.ok) throw new HttpError(502, 'Tidak dapat mengambil file dari Google Drive.')
  return new Uint8Array(await response.arrayBuffer())
}

async function driveDelete(fileId: string): Promise<void> {
  const token = await driveAccessToken()
  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!response.ok && response.status !== 404) throw new HttpError(502, 'Gagal menghapus file dari Google Drive.')
}

async function requireAdmin(request: Request) {
  const authorization = request.headers.get('Authorization') ?? ''
  const token = authorization.replace(/^Bearer\s+/i, '')
  if (!token || token === authorization) throw new HttpError(401, 'Login admin diperlukan.')
  const { data, error } = await adminDb.auth.getUser(token)
  if (error || !data.user) throw new HttpError(401, 'Sesi login tidak valid atau sudah berakhir.')
  const { data: profile, error: profileError } = await adminDb
    .from('profiles').select('role').eq('id', data.user.id).maybeSingle()
  if (profileError || profile?.role !== 'admin') throw new HttpError(403, 'Hanya admin yang dapat mengelola foto produk.')
  return data.user
}

async function getAsset(assetId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(assetId)) {
    throw new HttpError(400, 'ID foto tidak valid.')
  }
  const { data, error } = await adminDb.from('product_image_assets').select('id, drive_file_id').eq('id', assetId).maybeSingle()
  if (error) throw new HttpError(500, 'Gagal membaca metadata foto.')
  if (!data) throw new HttpError(404, 'Foto terenkripsi tidak ditemukan.')
  return data
}

async function handleImageRequest(request: Request): Promise<Response> {
  const assetId = new URL(request.url).searchParams.get('id') ?? ''
  const [asset, productResult] = await Promise.all([
    getAsset(assetId),
    adminDb.from('products').select('id')
      .eq('image_url', `ghardecia-asset:${assetId}`)
      .eq('is_available', true)
      .limit(1)
      .maybeSingle(),
  ])
  if (productResult.error) throw new HttpError(500, 'Gagal memeriksa akses foto.')
  const product = productResult.data
  const isPublicMarketingAsset = PUBLIC_MARKETING_ASSET_IDS.has(asset.id)
  const isPublicAsset = Boolean(product) || isPublicMarketingAsset

  let adminAllowed = false
  if (!isPublicAsset && request.headers.has('Authorization')) {
    try { await requireAdmin(request); adminAllowed = true } catch { adminAllowed = false }
  }
  if (!isPublicAsset && !adminAllowed) throw new HttpError(404, 'Foto belum dipublikasikan atau tidak tersedia.')

  const etag = `"${asset.id}"`
  const cacheHeaders = {
    ...corsHeaders,
    ETag: etag,
    Vary: 'Authorization',
    'Cache-Control': isPublicAsset ? 'public, max-age=300' : 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  }
  const suppliedEtags = request.headers.get('If-None-Match')?.split(',').map((value) => value.trim()) ?? []
  if (isPublicAsset && suppliedEtags.includes(etag)) {
    return new Response(null, { status: 304, headers: cacheHeaders })
  }

  const decrypted = await decryptImage(await driveDownload(asset.drive_file_id))
  return new Response(toArrayBuffer(decrypted.image), {
    headers: {
      ...cacheHeaders,
      'Content-Type': decrypted.mime_type,
      'Content-Length': String(decrypted.image.length),
      'Content-Disposition': 'inline',
    },
  })
}

async function handlePost(request: Request): Promise<Response> {
  const contentType = request.headers.get('Content-Type') ?? ''
  if (contentType.includes('multipart/form-data')) {
    const user = await requireAdmin(request)
    const form = await request.formData()
    const action = String(form.get('action') ?? 'upload')
    const file = form.get('file')
    const filename = String(form.get('filename') ?? '').trim()

    if (action === 'encrypt') {
      if (!(file instanceof File) || file.type !== 'image/png' || !filename) {
        throw new HttpError(400, 'Pilih PNG dan nama file asli sebelum enkripsi.')
      }
      if (file.size < 1 || file.size > MAX_IMAGE_BYTES) {
        throw new HttpError(413, 'Ukuran PNG maksimal 25 MB.')
      }
      const safeFilename = filename.slice(0, 240)
      const encrypted = await encryptImage(file, safeFilename)
      return new Response(toArrayBuffer(encrypted), {
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(encrypted.length),
          'Content-Disposition': 'attachment; filename="encrypted-image.enc"',
          'X-Encrypted-Size': String(encrypted.length),
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    }

    if (action === 'decrypt') {
      if (!(file instanceof File) || file.size < 32 || file.size > MAX_IMAGE_BYTES + 1024) {
        throw new HttpError(400, 'Pilih file .enc yang valid untuk didekripsi.')
      }
      const decrypted = await decryptImage(new Uint8Array(await file.arrayBuffer()))
      return new Response(toArrayBuffer(decrypted.image), {
        headers: {
          ...corsHeaders,
          'Content-Type': decrypted.mime_type,
          'Content-Length': String(decrypted.image.length),
          'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(decrypted.filename),
          'X-Original-Filename': encodeURIComponent(decrypted.filename),
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    }

    if (action === 'store') {
      if (!(file instanceof File) || !filename || file.size < 32 || file.size > MAX_IMAGE_BYTES + 1024) {
        throw new HttpError(400, 'File .enc dan nama file asli wajib diisi.')
      }
      const encrypted = new Uint8Array(await file.arrayBuffer())
      const verified = await decryptImage(encrypted)
      if (verified.filename !== filename.slice(0, 240)) {
        throw new HttpError(400, 'Nama file tidak cocok dengan metadata terenkripsi.')
      }
      const assetId = crypto.randomUUID()
      const driveFileId = await driveUpload(assetId, encrypted)
      const filenameCiphertext = await encryptFilename(verified.filename)
      const { error } = await adminDb.from('product_image_assets').insert({
        id: assetId,
        drive_file_id: driveFileId,
        filename_ciphertext: filenameCiphertext,
        mime_type: verified.mime_type,
        byte_size: verified.image.length,
        created_by: user.id,
      })
      if (error) {
        try { await driveDelete(driveFileId) } catch { /* keep the database error as the primary failure */ }
        throw new HttpError(500, 'File sudah diunggah tetapi metadata gagal disimpan. Periksa log Edge Function.')
      }
      return json({
        asset: {
          id: assetId,
          filename: verified.filename,
          mime_type: verified.mime_type,
          byte_size: verified.image.length,
          created_at: new Date().toISOString(),
        },
      }, 201)
    }

    // Backward-compatible one-step upload for older clients.
    if (action === 'upload') {
      if (!(file instanceof File) || !filename) throw new HttpError(400, 'File dan nama file wajib dikirim.')
      if (file.type !== 'image/png') throw new HttpError(415, 'File hasil watermark harus PNG.')
      if (file.size < 1 || file.size > MAX_IMAGE_BYTES) throw new HttpError(413, 'Ukuran gambar maksimal 25 MB.')
      const assetId = crypto.randomUUID()
      const encrypted = await encryptImage(file, filename.slice(0, 240))
      const driveFileId = await driveUpload(assetId, encrypted)
      const filenameCiphertext = await encryptFilename(filename.slice(0, 240))
      const { error } = await adminDb.from('product_image_assets').insert({
        id: assetId,
        drive_file_id: driveFileId,
        filename_ciphertext: filenameCiphertext,
        mime_type: 'image/png',
        byte_size: file.size,
        created_by: user.id,
      })
      if (error) {
        try { await driveDelete(driveFileId) } catch { /* keep the database error as the primary failure */ }
        throw new HttpError(500, 'File sudah diunggah tetapi metadata gagal disimpan. Periksa log Edge Function.')
      }
      return json({ asset: { id: assetId, filename, mime_type: 'image/png', byte_size: file.size, created_at: new Date().toISOString() } }, 201)
    }

    throw new HttpError(400, 'Aksi multipart tidak dikenali.')
  }

  const body = await request.json().catch(() => ({}))
  await requireAdmin(request)

  if (body.action === 'list') {
    const requestedLimit = Number(body.limit)
    const requestedOffset = Number(body.offset)
    const limit = Number.isInteger(requestedLimit) ? Math.min(100, Math.max(1, requestedLimit)) : 100
    const offset = Number.isInteger(requestedOffset) ? Math.min(10000, Math.max(0, requestedOffset)) : 0
    const { data, error } = await adminDb.from('product_image_assets')
      .select('id, filename_ciphertext, mime_type, byte_size, created_at')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + limit - 1)
    if (error) throw new HttpError(500, 'Gagal memuat galeri foto terenkripsi.')
    const rows = data ?? []
    const imageRefs = rows.map((asset) => `ghardecia-asset:${asset.id}`)
    let linkedRefs = new Set<string>()
    if (imageRefs.length) {
      const { data: linkedProducts, error: linkedError } = await adminDb
        .from('products')
        .select('image_url')
        .in('image_url', imageRefs)
      if (linkedError) throw new HttpError(500, 'Gagal memeriksa aset yang sedang digunakan produk.')
      linkedRefs = new Set((linkedProducts ?? []).map((product) => product.image_url))
    }
    const assets = await Promise.all(rows.map(async (asset) => {
      const isMarketingAsset = PUBLIC_MARKETING_ASSET_IDS.has(asset.id)
      const isProductAsset = linkedRefs.has(`ghardecia-asset:${asset.id}`)
      return {
        id: asset.id,
        filename: await decryptFilename(asset.filename_ciphertext),
        mime_type: asset.mime_type,
        byte_size: asset.byte_size,
        created_at: asset.created_at,
        is_deletable: !isMarketingAsset && !isProductAsset,
        delete_block_reason: isMarketingAsset
          ? 'Sedang digunakan pada gambar website.'
          : isProductAsset ? 'Sedang digunakan sebagai foto produk.' : undefined,
      }
    }))
    return json({ assets })
  }

  if (body.action === 'delete') {
    const assetId = String(body.asset_id ?? '')
    const asset = await getAsset(assetId)

    if (PUBLIC_MARKETING_ASSET_IDS.has(assetId)) {
      throw new HttpError(409, 'Aset ini sedang digunakan pada gambar Hero atau Cerita Kami. Ganti aset di website terlebih dahulu sebelum menghapusnya.')
    }

    const { data: linkedProduct, error: productError } = await adminDb
      .from('products')
      .select('id')
      .eq('image_url', `ghardecia-asset:${assetId}`)
      .limit(1)
      .maybeSingle()
    if (productError) throw new HttpError(500, 'Gagal memeriksa penggunaan aset pada produk.')
    if (linkedProduct) {
      throw new HttpError(409, 'Aset ini masih digunakan oleh produk. Ganti foto produk tersebut terlebih dahulu sebelum menghapus aset.')
    }

    // Drive deletion is idempotent (404 is treated as already deleted).
    // Keep the metadata row if Drive deletion fails so the admin can retry.
    await driveDelete(asset.drive_file_id)
    const { error } = await adminDb.from('product_image_assets').delete().eq('id', assetId)
    if (error) throw new HttpError(500, 'File Drive sudah terhapus, tetapi metadata database gagal dihapus. Muat ulang galeri dan coba sinkronkan kembali.')
    return json({ success: true })
  }

  throw new HttpError(400, 'Action tidak dikenali.')
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    if (request.method === 'GET') return await handleImageRequest(request)
    if (request.method === 'POST') return await handlePost(request)
    return json({ error: 'Method tidak didukung.' }, 405)
  } catch (cause) {
    const error = cause instanceof HttpError ? cause : new HttpError(500, 'Terjadi kesalahan internal pada layanan foto.')
    if (error.status >= 500) console.error(cause)
    return json({ error: error.message }, error.status)
  }
})
