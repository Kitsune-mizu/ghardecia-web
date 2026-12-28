import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLenis } from 'lenis/react'
import { AlertTriangle, ArrowUpRight, Leaf, LoaderCircle, LogOut, ShieldCheck, RefreshCw, Sparkles, Store, Sun, UserRound, Wheat, type LucideIcon } from 'lucide-react'
import { productImageSource } from '../lib/secure-media'
import { formatRupiah } from '../lib/format'
import { type Product, type Profile } from '../types'



type GhardeciaTheme = 'warm' | 'green'

function readGhardeciaTheme(): GhardeciaTheme {
  try {
    return window.localStorage.getItem('ghardecia_theme') === 'green' ? 'green' : 'warm'
  } catch {
    return 'warm'
  }
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<GhardeciaTheme>(readGhardeciaTheme)

  useLayoutEffect(() => {
    document.documentElement.dataset.ghardeciaTheme = theme
    document.documentElement.style.colorScheme = theme === 'green' ? 'dark' : 'light'
  }, [theme])

  const toggleTheme = () => {
    const next: GhardeciaTheme = theme === 'green' ? 'warm' : 'green'
    setTheme(next)
    document.documentElement.dataset.ghardeciaTheme = next
    document.documentElement.style.colorScheme = next === 'green' ? 'dark' : 'light'
    try {
      window.localStorage.setItem('ghardecia_theme', next)
    } catch {
      // Tetap gunakan tema ini selama sesi berjalan.
    }
  }

  const nextLabel = theme === 'green' ? 'Ganti ke tema krem-cokelat' : 'Aktifkan tema hijau pastel'
  return (
    <button type="button" className={`theme-toggle ${theme === 'green' ? 'is-green' : ''}`} onClick={toggleTheme} aria-label={nextLabel} title={nextLabel} aria-pressed={theme === 'green'}>
      <span className="theme-toggle-icon">{theme === 'green' ? <Sun size={15} /> : <Leaf size={15} />}</span>
      <span className="theme-toggle-label">{theme === 'green' ? 'Tema krem' : 'Hijau pastel'}</span>
    </button>
  )
}

export function AdminTopbar({ profile, onSignOut, onStorefront, onAdmin, isPreview }: {
  profile: Profile | null
  onSignOut: () => void
  onStorefront: () => void
  onAdmin: () => void
  isPreview: boolean
}) {
  return (
    <header className="admin-topbar">
      <div className="admin-topbar-inner">
        <button type="button" className="admin-topbar-brand admin-topbar-brand-btn" onClick={onAdmin} aria-label="Kembali ke dashboard admin">
          <span className="brand-mark"><Wheat size={22} strokeWidth={1.6} /></span>
          <span className="brand-word"><strong>ghardecia</strong><small>BAKERY</small></span>
          <span className="admin-brand-divider" />
          <span className="admin-brand-context"><strong>ADMIN CONSOLE</strong><small>{isPreview ? 'Tinjau produk' : 'Store operations'}</small></span>
        </button>
        <div className="admin-topbar-actions">
          <ThemeToggle />
          <span className="admin-topbar-state"><span /> {isPreview ? 'Mode tinjau produk' : 'Workspace aktif'}</span>
          <div className="admin-topbar-user">
            <span className="avatar"><UserRound size={15} /></span>
            <span><strong>{profile?.full_name ?? 'Administrator'}</strong><small>Administrator</small></span>
          </div>
          {isPreview ? (
            <button type="button" className="admin-topbar-store" onClick={onAdmin} title="Kembali ke admin" aria-label="Kembali ke admin"><ShieldCheck size={15} /> Kembali ke admin</button>
          ) : (
            <button type="button" className="admin-topbar-store" onClick={onStorefront} title="Lihat toko" aria-label="Lihat toko"><Store size={15} /> Lihat toko</button>
          )}
          <button type="button" className="admin-topbar-logout" onClick={() => void onSignOut()} title="Keluar" aria-label="Keluar"><LogOut size={15} /> Keluar</button>
        </div>
      </div>
    </header>
  )
}

export function ValueItem({ icon: Icon, title, description }: { icon: LucideIcon; title: string; description: string }) {
  return <div className="value-item"><span className="value-icon"><Icon size={19} strokeWidth={1.7} /></span><div><strong>{title}</strong><small>{description}</small></div></div>
}


type ImageLoadingState = 'loading' | 'loaded' | 'error'

export function ImageWithPlaceholder({
  src,
  alt,
  loading = 'lazy',
  fetchPriority = 'auto',
  className = '',
  fallbackLabel = 'Gambar belum tersedia',
  fallbackVariant = 'brand',
}: {
  src: string
  alt: string
  loading?: 'eager' | 'lazy'
  fetchPriority?: 'high' | 'low' | 'auto'
  className?: string
  fallbackLabel?: string
  fallbackVariant?: 'brand' | 'product'
}) {
  const [imageState, setImageState] = useState<{ src: string; status: ImageLoadingState }>(() => ({
    src,
    status: 'loading',
  }))
  const status = !src ? 'error' : imageState.src === src ? imageState.status : 'loading'

  return (
    <div
      className={`image-loading-frame ${className} ${status === 'loaded' ? 'is-loaded' : ''} ${status === 'error' ? 'is-failed' : ''}`}
      aria-busy={status === 'loading'}
    >
      {status === 'loading' && (
        <span className="image-loading-skeleton" aria-hidden="true">
          <span />
        </span>
      )}
      {status === 'error' ? (
        fallbackVariant === 'product' ? (
          <div className="product-image-fallback" role="img" aria-label={fallbackLabel}>
            <span className="product-image-fallback-mark"><Wheat size={31} strokeWidth={1.35} /></span>
            <span className="product-image-fallback-word">ghardecia</span>
            <span className="product-image-fallback-caption">BAKERY</span>
          </div>
        ) : (
          <div className="image-loading-fallback" role="img" aria-label={fallbackLabel}>
            <span className="image-loading-fallback-mark"><Wheat size={30} strokeWidth={1.35} /></span>
            <strong>ghardecia</strong>
            <small>FOTO BELUM TERSEDIA</small>
          </div>
        )
      ) : (
        <img
          src={src}
          alt={alt}
          loading={loading}
          decoding="async"
          fetchPriority={fetchPriority}
          referrerPolicy="no-referrer"
          className={status === 'loaded' ? 'is-image-loaded' : ''}
          onLoad={() => setImageState({ src, status: 'loaded' })}
          onError={() => setImageState({ src, status: 'error' })}
        />
      )}
    </div>
  )
}

export function ProductImage({ value, alt, loading }: { value: string; alt: string; loading?: 'eager' | 'lazy' }) {
  const source = typeof value === 'string' && value.trim() ? productImageSource(value) : ''
  return (
    <ImageWithPlaceholder
      src={source}
      alt={alt}
      loading={loading ?? 'lazy'}
      fallbackVariant="product"
      fallbackLabel={`Foto produk ${alt} tidak tersedia`}
    />
  )
}

export function ProductCard({ product, index, onAdd, onInspect }: { product: Product; index: number; onAdd: (product: Product) => void; onInspect: (product: Product) => void }) {
  return (
    <article className="product-card" style={{ animationDelay: `${Math.min(index, 7) * 45}ms` }}>
      <div
        className="product-image-wrap"
        role="button"
        tabIndex={0}
        aria-label={`Lihat detail ${product.name}`}
        onClick={() => onInspect(product)}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onInspect(product)
          }
        }}
      >
        <ProductImage value={product.image_url} alt={product.name} loading="lazy" />
        {product.is_featured && <span className="product-tag"><Sparkles size={10} /> FAVORITE</span>}
        {product.stock < 1 && <span className="sold-overlay">Sold out</span>}
      </div>
      <div className="product-content"><div className="product-category">{product.category}</div><div className="product-name-row"><button type="button" className="product-title-button" onClick={() => onInspect(product)}><h3>{product.name}</h3></button><span className="product-price">{formatRupiah(product.price)}</span></div><p>{product.description}</p><div className="product-bottom"><span><span className="stock-dot" /> {product.stock > 0 ? `Ready · ${product.stock} left` : 'Out of stock'}</span><button onClick={() => onAdd(product)} disabled={product.stock < 1}>Add to bag <ArrowUpRight size={13} /></button></div></div>
    </article>
  )
}


let activeScrollLocks = 0

export function usePresence(open: boolean, duration = 220) {
  const [isMounted, setIsMounted] = useState(open)
  const [isVisible, setIsVisible] = useState(open)

  useEffect(() => {
    let timeoutId: number | undefined
    let frameId: number | undefined

    if (open) {
      setIsMounted(true)
      frameId = window.requestAnimationFrame(() => setIsVisible(true))
    } else {
      setIsVisible(false)
      timeoutId = window.setTimeout(() => setIsMounted(false), duration)
    }

    return () => {
      if (frameId !== undefined) window.cancelAnimationFrame(frameId)
      if (timeoutId !== undefined) window.clearTimeout(timeoutId)
    }
  }, [open, duration])

  return { isMounted, isVisible }
}

export function useScrollLock(active: boolean) {
  const lenis = useLenis()
  useLayoutEffect(() => {
    if (!active) return
    activeScrollLocks += 1
    document.documentElement.classList.add('modal-open')
    lenis?.stop()
    return () => {
      activeScrollLocks = Math.max(0, activeScrollLocks - 1)
      if (activeScrollLocks === 0) {
        document.documentElement.classList.remove('modal-open')
        lenis?.start()
      }
    }
  }, [active, lenis])
}


export function RefreshButton({
  onClick,
  loading = false,
  label = 'Refresh',
  className = 'button-outline',
  size = 15,
  disabled = false,
}: {
  onClick: () => void | Promise<unknown>
  loading?: boolean
  label?: string
  className?: string
  size?: number
  disabled?: boolean
}) {
  const [animating, setAnimating] = useState(false)
  const loadingRef = useRef(loading)
  const minDoneRef = useRef(true)
  const timerRef = useRef<number | null>(null)
  const shouldSpin = loading || animating

  useEffect(() => {
    loadingRef.current = loading
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      if (!loading) setAnimating(false)
      return
    }
    if (loading) setAnimating(true)
  }, [loading])

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  const handleClick = () => {
    if (disabled || loading) return
    if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      minDoneRef.current = false
      setAnimating(true)
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => {
        minDoneRef.current = true
        timerRef.current = null
      }, 450)
    }
    void onClick()
  }

  const handleIteration = () => {
    if (!loadingRef.current && minDoneRef.current) {
      setAnimating(false)
    }
  }

  return (
    <button
      type="button"
      className={`${className} refresh-button ${shouldSpin ? 'is-refreshing' : ''}`}
      onClick={handleClick}
      disabled={disabled}
      aria-busy={shouldSpin}
    >
      <span className="refresh-icon-wrap" aria-hidden="true">
        <RefreshCw
          size={size}
          className={`refresh-icon ${shouldSpin ? 'refresh-spinning' : ''}`}
          onAnimationIteration={handleIteration}
        />
      </span>
      <span>{label}</span>
    </button>
  )
}



type ConfirmDialogProps = {
  open: boolean
  title: string
  description: string
  confirmLabel: string
  busyLabel?: string
  busy?: boolean
  variant?: 'danger' | 'neutral'
  icon?: LucideIcon
  onConfirm: () => void | Promise<void>
  onCancel: () => void
}

export function ConfirmDialog({
  open, title, description, confirmLabel, busyLabel = 'Memproses...',
  busy = false, variant = 'neutral', icon: Icon = AlertTriangle, onConfirm, onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return
    const previousOverflow = document.body.style.overflow
    const previousOverscroll = document.body.style.overscrollBehavior
    document.body.style.overflow = 'hidden'
    document.body.style.overscrollBehavior = 'none'

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) { event.preventDefault(); onCancel() }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      document.body.style.overscrollBehavior = previousOverscroll
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, busy, onCancel])

  if (!open || typeof document === 'undefined') return null

  return createPortal(
    <div className="confirm-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onCancel() }}>
      <section className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-dialog-title" aria-describedby="confirm-dialog-description">
        <div className="confirm-dialog-heading">
          <span className={'confirm-dialog-icon ' + variant}><Icon size={20} strokeWidth={1.8} /></span>
          <span className="eyebrow-mini">GHARDECIA · KONFIRMASI</span>
        </div>
        <h2 id="confirm-dialog-title">{title}</h2>
        <p id="confirm-dialog-description">{description}</p>
        <div className="confirm-dialog-actions">
          <button type="button" className="confirm-dialog-cancel" onClick={onCancel} disabled={busy}>Batal</button>
          <button type="button" className={'confirm-dialog-confirm ' + variant} onClick={() => void onConfirm()} disabled={busy}>
            {busy ? <LoaderCircle size={15} className="spin" /> : <Icon size={15} />}
            <span>{busy ? busyLabel : confirmLabel}</span>
          </button>
        </div>
      </section>
    </div>,
    document.body,
  )
}