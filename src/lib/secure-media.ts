import { supabase } from './supabase'

export interface ProtectedImageAsset {
  id: string
  filename: string
  mime_type: string
  byte_size: number
  created_at: string
}

const projectUrl = (import.meta.env.VITE_SUPABASE_URL || 'http://127.0.0.1:54331').replace(/\/$/, '')
const functionUrl = `${projectUrl}/functions/v1/media-assets`
const publicKey = import.meta.env.VITE_SUPABASE_ANON_KEY || ''

async function ensureSuccess<T>(data: T | null, error: { message: string } | null): Promise<T> {
  if (error) {
    let message = error.message
    const response = (error as unknown as { context?: Response }).context
    if (response instanceof Response) {
      try {
        const body = await response.clone().json() as { error?: string; message?: string }
        message = body.error || body.message || message
      } catch { /* use the SDK error message */ }
    }
    throw new Error(message)
  }
  if (data === null) throw new Error('Server tidak mengembalikan data.')
  return data
}

export async function uploadProtectedImage(file: File, filename: string): Promise<{ asset: ProtectedImageAsset }> {
  const form = new FormData()
  form.set('action', 'upload')
  form.set('filename', filename)
  form.set('file', file, filename)
  const { data, error } = await supabase.functions.invoke('media-assets', { body: form })
  return ensureSuccess(data as { asset: ProtectedImageAsset } | null, error)
}

export async function listProtectedImages(): Promise<ProtectedImageAsset[]> {
  const { data, error } = await supabase.functions.invoke('media-assets', { body: { action: 'list' } })
  const result = await ensureSuccess(data as { assets: ProtectedImageAsset[] } | null, error)
  return result.assets ?? []
}

export async function fetchProtectedImage(assetId: string): Promise<string> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Sesi admin berakhir. Silakan login kembali.')

  const response = await fetch(`${functionUrl}?id=${encodeURIComponent(assetId)}`, {
    headers: { Authorization: `Bearer ${token}`, apikey: publicKey },
  })
  if (!response.ok) {
    const message = await response.text()
    throw new Error(message || `Gagal membuka foto terenkripsi (${response.status}).`)
  }
  return URL.createObjectURL(await response.blob())
}

export function productImageSource(value: string): string {
  if (value.startsWith('ghardecia-asset:')) {
    const assetId = value.slice('ghardecia-asset:'.length)
    return `${functionUrl}?id=${encodeURIComponent(assetId)}`
  }
  return value || 'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=900&q=85'
}
