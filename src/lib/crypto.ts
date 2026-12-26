const encoder = new TextEncoder()

export async function sha256(value: string): Promise<string> {
  const data = encoder.encode(value)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function bitDifference(hexA: string, hexB: string) {
  const a = hexA.match(/.{2}/g) ?? []
  const b = hexB.match(/.{2}/g) ?? []
  let changed = 0
  const total = Math.min(a.length, b.length) * 8
  for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
    changed += (Number.parseInt(a[index], 16) ^ Number.parseInt(b[index], 16)).toString(2).replace(/0/g, '').length
  }
  return { changed, total, percentage: total ? (changed / total) * 100 : 0 }
}
