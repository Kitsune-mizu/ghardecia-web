import { useState } from 'react'
import { type FormEvent } from 'react'
import { ArrowRight, Check, Copy, LoaderCircle, LockKeyhole, LogIn, ShieldCheck, UserRound } from 'lucide-react'
import { supabase, isSupabaseConfigured } from '../lib/supabase'
import { type Profile } from '../types'
import { ImageWithPlaceholder } from './shared'
import { productImageSource } from '../lib/secure-media'
import type { ToastState } from '../app-types'

export function LoginPage({ onSuccess, notify }: { onSuccess: (profile: Profile) => void; notify: (message: string, tone?: NonNullable<ToastState>['tone']) => void }) {
  const isDemoEnabled = import.meta.env.DEV
  const [email, setEmail] = useState(isDemoEnabled ? 'customer@ghardecia.test' : '')
  const [password, setPassword] = useState(isDemoEnabled ? 'BakeryUser!2026' : '')
  const [submitting, setSubmitting] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [copiedRole, setCopiedRole] = useState<'admin' | 'customer' | null>(null)

  const copyDemoCredentials = async (role: 'admin' | 'customer', demoEmail: string, demoPassword: string) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard tidak tersedia')
      await navigator.clipboard.writeText(`Email: ${demoEmail}\\nPassword: ${demoPassword}`)
      setCopiedRole(role)
      window.setTimeout(() => setCopiedRole((current) => current === role ? null : current), 1600)
      notify(`Kredensial ${role === 'admin' ? 'Admin' : 'Customer'} berhasil disalin.`, 'success')
    } catch {
      notify('Tidak dapat menyalin otomatis. Periksa izin clipboard browser.', 'error')
    }
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!isSupabaseConfigured) return notify('Hubungkan Supabase lokal terlebih dahulu.', 'error')
    setSubmitting(true)
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error || !data.user) {
      setSubmitting(false)
      return notify(error?.message ?? 'Login gagal.', 'error')
    }
    const { data: profile, error: profileError } = await supabase.from('profiles').select('id, full_name, role').eq('id', data.user.id).single()
    setSubmitting(false)
    if (profileError || !profile) {
      await supabase.auth.signOut()
      return notify('Profil akun tidak ditemukan. Periksa data seed database.', 'error')
    }
    notify(`Selamat datang, ${profile.full_name}!`)
    onSuccess(profile as Profile)
  }

  return <section className="auth-section"><div className="auth-art"><div className="auth-art-image"><ImageWithPlaceholder src={productImageSource("ghardecia-asset:19777b64-8a59-4101-8997-1b1eb59be950")} alt="Aneka roti lembut Ghardecia dengan topping pilihan" loading="eager" fetchPriority="high" fallbackLabel="Foto utama Ghardecia belum tersedia" /></div><div className="auth-art-caption"><span>GHARDECIA BAKERY</span><h2>A little joy<br /><em>in every bite.</em></h2></div><div className="auth-quote">“Made with love, shared with joy.”</div></div><div className="auth-form-wrap"><div className="auth-form-inner"><div className="eyebrow"><span /> WELCOME BACK</div><h1>Senang melihatmu <em>lagi.</em></h1><p className="auth-subtitle">Masuk ke akunmu untuk melanjutkan pesanan favorit.</p><form onSubmit={submit} className="auth-form"><label>Email address</label><div className="input-with-icon"><UserRound size={17} /><input type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="nama@email.com" required /></div><label>Password</label><div className="input-with-icon"><LockKeyhole size={17} /><input type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Masukkan password" required /><button type="button" onClick={() => setShowPassword((value) => !value)}>{showPassword ? 'Hide' : 'Show'}</button></div><button className="button-primary auth-submit" type="submit" disabled={submitting || !isSupabaseConfigured}>{submitting ? <LoaderCircle className="spin" size={17} /> : <LogIn size={17} />} Masuk ke akun <ArrowRight size={16} /></button></form>{isDemoEnabled && <div className="auth-demo-credentials" aria-label="Kredensial akun pengembangan"><div className="auth-demo-credential-row"><strong>Admin</strong><span className="auth-demo-credential-values"><code>admin@ghardecia.test</code><code>BakeryAdmin!2026</code></span><button type="button" onClick={() => void copyDemoCredentials('admin', 'admin@ghardecia.test', 'BakeryAdmin!2026')} aria-label="Salin kredensial Admin" title="Salin email dan password">{copiedRole === 'admin' ? <><Check size={12} /> Tersalin</> : <><Copy size={12} /> Salin</>}</button></div><div className="auth-demo-credential-row"><strong>Customer</strong><span className="auth-demo-credential-values"><code>customer@ghardecia.test</code><code>BakeryUser!2026</code></span><button type="button" onClick={() => void copyDemoCredentials('customer', 'customer@ghardecia.test', 'BakeryUser!2026')} aria-label="Salin kredensial Customer" title="Salin email dan password">{copiedRole === 'customer' ? <><Check size={12} /> Tersalin</> : <><Copy size={12} /> Salin</>}</button></div></div>}<div className="auth-footnote"><ShieldCheck size={15} /> {isDemoEnabled ? 'Mode pengembangan · Login saja, tanpa pendaftaran akun' : 'Web dalam tahap pengembangan · Login saja, tanpa pendaftaran akun'}</div></div></div></section>
}

