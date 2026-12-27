import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type FormEvent } from 'react'
import { ArrowRight, Banknote, CakeSlice, Check, CheckCircle2, ChevronDown, ChevronRight, Clock3, FileCheck2, LoaderCircle, LockKeyhole, Package, Plus, Search, ShieldCheck, ShoppingBag, SlidersHorizontal, Sparkles, Trash2, Eye, ImagePlus, X, type LucideIcon } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { fetchProtectedImage, listProtectedImages, type ProtectedImageAsset } from '../lib/secure-media'
import { formatDate, formatRupiah, shortOrderId } from '../lib/format'
import { type Order, type OrderStatus, type Product } from '../types'
import { ConfirmDialog, ProductImage, RefreshButton, usePresence, useScrollLock } from './shared'
import { StatusBadge, OrderStatusDropdown, OrderDetailModal } from './orders'
import { CryptoLab } from './crypto'
import { slugify } from '../lib/slugify'
import type { ToastState } from '../app-types'
import { categories } from '../constants'

let cachedAdminOrders: Order[] | null = null

export function AdminPage({ products, reloadProducts, notify }: { products: Product[]; reloadProducts: () => Promise<void>; notify: (message: string, tone?: NonNullable<ToastState>['tone']) => void }) {
  const [tab, setTab] = useState<'overview' | 'products' | 'orders' | 'crypto'>(() => {
    if (typeof window === 'undefined') return 'overview'
    try {
      const saved = window.sessionStorage.getItem('ghardecia_admin_tab')
      if (saved === 'overview' || saved === 'products' || saved === 'orders' || saved === 'crypto') return saved
    } catch {
      // Abaikan jika sessionStorage dibatasi
    }
    return 'overview'
  })

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      window.sessionStorage.setItem('ghardecia_admin_tab', tab)
    } catch {
      // Abaikan jika sessionStorage dibatasi
    }
  }, [tab])
  const [orders, setOrders] = useState<Order[]>(() => cachedAdminOrders ?? [])
  const [productSearch, setProductSearch] = useState('')
  const [ordersLoading, setOrdersLoading] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [verified, setVerified] = useState<Record<string, boolean>>({})
  const [verifyBusy, setVerifyBusy] = useState<string | null>(null)
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null)
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [cancelOrderTarget, setCancelOrderTarget] = useState<Order | null>(null)

  const loadOrders = useCallback(async () => {
    setOrdersLoading(true)
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('*, order_items(*)')
        .order('created_at', { ascending: false })
        .limit(100)

      if (error) {
        // Retain the last successful snapshot if a temporary request fails.
        notify(error.message, 'error')
        return
      }

      const nextOrders = (data ?? []) as Order[]
      cachedAdminOrders = nextOrders
      setOrders(nextOrders)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Gagal memuat data pesanan.', 'error')
    } finally {
      setOrdersLoading(false)
    }
  }, [notify])
  useEffect(() => { if (tab === 'overview' || tab === 'orders') void loadOrders() }, [tab, loadOrders])

  const saveProduct = async (form: { id?: string; name: string; category: string; description: string; price: number; stock: number; image_url: string; is_featured: boolean; is_available: boolean }) => {
    setSaving(true)
    const payload = { ...form, slug: form.id ? undefined : slugify(form.name) }
    const result = form.id
      ? await supabase.from('products').update(payload).eq('id', form.id)
      : await supabase.from('products').insert(payload)
    setSaving(false)
    if (result.error) return notify(result.error.message, 'error')
    notify(form.id ? 'Produk berhasil diperbarui.' : 'Produk baru berhasil ditambahkan.')
    setEditing(null); setCreateOpen(false); await reloadProducts()
  }

  const confirmDeleteProduct = async () => {
    if (!deleteTarget || deleteBusy) return
    setDeleteBusy(true)
    try {
      const { error } = await supabase.from('products').delete().eq('id', deleteTarget.id)
      if (error) { notify(error.message, 'error'); return }
      setDeleteTarget(null)
      notify('Produk berhasil dihapus.')
      await reloadProducts()
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : 'Gagal menghapus produk.', 'error')
    } finally {
      setDeleteBusy(false)
    }
  }

  const updateStatus = async (orderId: string, status: OrderStatus) => {
    setStatusBusyId(orderId)
    const { error } = await supabase.from('orders').update({ status, updated_at: new Date().toISOString() }).eq('id', orderId)
    setStatusBusyId(null)
    if (error) notify(error.message, 'error')
    else { notify('Status pesanan diperbarui.'); await loadOrders() }
  }

  const requestStatusUpdate = (orderId: string, status: OrderStatus) => {
    if (status === 'cancelled') {
      const target = orders.find((order) => order.id === orderId) ?? (selectedOrder?.id === orderId ? selectedOrder : null)
      if (target) setCancelOrderTarget(target)
      return
    }
    void updateStatus(orderId, status)
  }

  const confirmCancelOrder = async () => {
    if (!cancelOrderTarget || statusBusyId) return
    await updateStatus(cancelOrderTarget.id, 'cancelled')
    setCancelOrderTarget(null)
  }

  const verifyOrder = async (orderId: string) => {
    setVerifyBusy(orderId)
    const { data, error } = await supabase.rpc('verify_order_integrity', { p_order_id: orderId })
    setVerifyBusy(null)
    if (error) notify(error.message, 'error')
    else { setVerified((current) => ({ ...current, [orderId]: Boolean(data) })); notify(data ? 'SHA-256 cocok. Integritas valid.' : 'SHA-256 tidak cocok.', data ? 'success' : 'error') }
  }

  const totalRevenue = orders.filter((order) => order.status !== 'cancelled').reduce((sum, order) => sum + order.total, 0)
  const activeOrders = orders.filter((order) => !['completed', 'cancelled'].includes(order.status)).length
  const activeOrder = selectedOrder ? (orders.find((order) => order.id === selectedOrder.id) ?? selectedOrder) : null
  const visibleProducts = useMemo(() => {
    const query = productSearch.trim().toLocaleLowerCase('id-ID')
    return [...products]
      .filter((product) => {
        if (!query) return true
        return product.name.toLocaleLowerCase('id-ID').includes(query)
          || product.category.toLocaleLowerCase('id-ID').includes(query)
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'id-ID', { sensitivity: 'base', numeric: true }))
  }, [products, productSearch])
  const navItems: { key: typeof tab; label: string; icon: LucideIcon }[] = [
    { key: 'overview', label: 'Overview', icon: SlidersHorizontal },
    { key: 'products', label: 'Produk', icon: CakeSlice },
    { key: 'orders', label: 'Pesanan', icon: ShoppingBag },
    { key: 'crypto', label: 'Crypto Lab', icon: ShieldCheck },
  ]

  return <section className="admin-section section-wrap"><div className="admin-layout"><aside className="admin-sidebar" data-lenis-prevent><div className="admin-side-label">WORKSPACE</div>{navItems.map(({ key, label, icon: Icon }) => <button key={key} className={tab === key ? 'admin-nav active' : 'admin-nav'} onClick={() => setTab(key)}><Icon size={17} />{label}{key === 'orders' && activeOrders > 0 && <span className="admin-nav-count">{activeOrders}</span>}</button>)}<div className="admin-side-bottom"><div className="admin-side-avatar"><ShieldCheck size={17} /></div><div><strong>Ghardecia Admin</strong><small>Administrator</small></div></div></aside><div className="admin-content" data-lenis-prevent>
    {tab === 'overview' && <div className="admin-pane"><div className="admin-pane-title"><div><span className="eyebrow-mini">GOOD DAY, ADMIN</span><h2>Store overview</h2><p>Ringkasan performa toko saat ini.</p></div><RefreshButton onClick={() => { void reloadProducts(); void loadOrders() }} loading={ordersLoading} label="Refresh data" /></div><div className="stats-grid"><StatCard icon={ShoppingBag} label="Total pesanan" value={String(orders.length)} note="Semua transaksi" /><StatCard icon={Clock3} label="Perlu diproses" value={String(activeOrders)} note="Pesanan aktif" /><StatCard icon={CakeSlice} label="Produk aktif" value={String(products.filter((product) => product.is_available).length)} note="Di katalog" /><StatCard icon={Banknote} label="Total nilai pesanan" value={formatRupiah(totalRevenue)} note="Tidak termasuk pembatalan" /></div><div className="admin-lower-grid"><div className="admin-panel-card"><div className="panel-card-head"><div><h3>Pesanan terbaru</h3><p>Aktivitas transaksi terakhir</p></div><button className="text-link small" onClick={() => setTab('orders')}>Lihat semua <ArrowRight size={14} /></button></div>{orders.slice(0, 5).map((order) => <div className="mini-order-row" key={order.id}><div className="mini-order-icon"><ShoppingBag size={16} /></div><div className="mini-order-info"><strong>{shortOrderId(order.id)}</strong><small>{order.customer_name} · {formatDate(order.created_at)}</small></div><div className="mini-order-right"><strong>{formatRupiah(order.total)}</strong><StatusBadge status={order.status} /></div></div>)}{!orders.length && <div className="compact-empty">Belum ada pesanan masuk.</div>}</div><div className="admin-panel-card admin-shortcut-card"><div className="panel-card-head"><div><h3>Quick actions</h3><p>Akses cepat untuk operasional</p></div><Sparkles size={18} /></div><button onClick={() => { setEditing(null); setCreateOpen(true) }}><span><Plus size={16} /></span><div><strong>Tambah produk</strong><small>Masukkan menu baru ke katalog</small></div><ChevronRight size={17} /></button><button onClick={() => setTab('orders')}><span><Package size={16} /></span><div><strong>Kelola pesanan</strong><small>Perbarui status pesanan pelanggan</small></div><ChevronRight size={17} /></button><button onClick={() => setTab('crypto')}><span><ShieldCheck size={16} /></span><div><strong>Jalankan Crypto Lab</strong><small>Lindungi foto dengan AES dan steganografi</small></div><ChevronRight size={17} /></button></div></div></div>}
    {tab === 'products' && <div className="admin-pane"><div className="admin-pane-title"><div><span className="eyebrow-mini">YOUR PRODUCT COLLECTION</span><h2>Kelola produk</h2><p>Atur menu, harga, stok, dan visibilitas produk.</p></div><button className="button-primary" onClick={() => { setEditing(null); setCreateOpen(true) }}><Plus size={16} /> Tambah produk</button></div><div className="admin-product-toolbar"><label className="admin-product-search"><Search size={16} aria-hidden="true" /><input type="search" value={productSearch} onChange={(event) => setProductSearch(event.target.value)} placeholder="Cari nama atau kategori produk..." aria-label="Cari nama atau kategori produk" /><button type="button" onClick={() => setProductSearch('')} disabled={!productSearch} aria-label="Hapus pencarian" title="Hapus pencarian"><X size={15} /></button></label><span className="admin-product-result-count">{visibleProducts.length} dari {products.length} produk · Urut A–Z</span></div><div className="admin-product-list">{visibleProducts.length ? visibleProducts.map((product) => <div className="admin-product-row" key={product.id}><ProductImage value={product.image_url} alt={product.name} /><div className="admin-product-info"><strong>{product.name}</strong><small>{product.category} · {formatRupiah(product.price)}</small><span className={product.is_available ? 'availability available' : 'availability'}>{product.is_available ? '● Tampil di katalog' : '● Disembunyikan'} · Stok {product.stock}</span></div><div className="admin-product-actions"><button className="button-outline compact" onClick={() => { setEditing(product); setCreateOpen(true) }}>Edit</button><button className="icon-button danger-icon" onClick={() => setDeleteTarget(product)} title="Hapus"><Trash2 size={16} /></button></div></div>) : <div className="admin-product-empty"><Search size={22} /><strong>Produk tidak ditemukan</strong><span>Coba kata kunci atau kategori lain.</span><button type="button" className="text-link small" onClick={() => setProductSearch('')}>Hapus pencarian</button></div>}</div></div>}
    {tab === 'orders' && <div className="admin-pane"><div className="admin-pane-title"><div><span className="eyebrow-mini">ORDER MANAGEMENT</span><h2>Kelola pesanan</h2><p>Konfirmasi pembayaran, ubah status, dan periksa detail pesanan.</p></div><RefreshButton onClick={loadOrders} loading={ordersLoading} label="Refresh" /></div>{ordersLoading ? <div className="page-loading"><LoaderCircle size={20} className="spin" /> Memuat...</div> : <div className="admin-orders-table"><div className="table-header"><span>ORDER / CUSTOMER</span><span>DATE</span><span>TOTAL</span><span>STATUS</span><span>ACTION</span></div>{orders.map((order) => {
      const verifyState = verified[order.id]
      const verifyClass = verifyState === true ? 'is-valid' : verifyState === false ? 'is-invalid' : ''
      const itemsSummary = order.order_items?.map((item) => `${item.quantity}${'\u00d7'} ${item.product_name}`).join(', ')
      return <div className="table-row" key={order.id}><div className="table-order-cell"><button type="button" className="table-order-id-btn" onClick={() => setSelectedOrder(order)} title="Lihat detail pesanan">{shortOrderId(order.id)}</button><small className="table-customer-meta"><strong>{order.customer_name}</strong> {'\u00b7'} {order.phone}</small>{itemsSummary && <small className="table-items-preview">{itemsSummary}</small>}<small className="table-payment-note">{order.payment_method === 'cod' ? 'COD' : 'Transfer bank'}{order.notes.trim() ? ` ${'\u00b7'} Ada catatan` : ''}</small></div><span className="table-date">{formatDate(order.created_at)}</span><strong className="table-total">{formatRupiah(order.total)}</strong><div className="table-status"><OrderStatusDropdown value={order.status} busy={statusBusyId === order.id} ariaLabel={`Ubah status pesanan ${shortOrderId(order.id)}`} onChange={(nextStatus) => requestStatusUpdate(order.id, nextStatus)} /></div><div className="table-order-actions"><button type="button" className="order-action-btn" onClick={() => setSelectedOrder(order)}><Eye size={13} /><span>Detail</span></button><button type="button" className={`verify-mini ${verifyClass}`} onClick={() => void verifyOrder(order.id)} disabled={verifyBusy === order.id}>{verifyBusy === order.id ? <LoaderCircle size={13} className="spin" /> : verifyState === true ? <CheckCircle2 size={13} /> : <FileCheck2 size={13} />}<small>{verifyState === true ? 'Valid' : verifyState === false ? 'Tidak cocok' : 'Verify hash'}</small></button></div></div>
    })}{!orders.length && <div className="compact-empty">Belum ada pesanan untuk ditampilkan.</div>}</div>}</div>}
    {tab === 'crypto' && <CryptoLab notify={notify} />}
    </div></div>{createOpen && <ProductModal product={editing} saving={saving} onClose={() => { setCreateOpen(false); setEditing(null) }} onSave={saveProduct} />}{activeOrder && <OrderDetailModal order={activeOrder} statusBusy={statusBusyId === activeOrder.id} verifyBusy={verifyBusy === activeOrder.id} verifyResult={verified[activeOrder.id]} onStatusChange={(status) => requestStatusUpdate(activeOrder.id, status)} onVerify={() => void verifyOrder(activeOrder.id)} onClose={() => setSelectedOrder(null)} notify={notify} />}<ConfirmDialog open={Boolean(deleteTarget)} title="Hapus produk?" description={deleteTarget ? 'Produk “' + deleteTarget.name + '” akan dihapus dari katalog. Tindakan ini tidak dapat dibatalkan.' : ''} confirmLabel="Ya, hapus produk" busyLabel="Menghapus produk..." busy={deleteBusy} variant="danger" icon={Trash2} onConfirm={confirmDeleteProduct} onCancel={() => { if (!deleteBusy) setDeleteTarget(null) }} /><ConfirmDialog open={Boolean(cancelOrderTarget)} title="Batalkan pesanan?" description={cancelOrderTarget ? `Pesanan ${shortOrderId(cancelOrderTarget.id)} atas nama ${cancelOrderTarget.customer_name} akan diubah menjadi Dibatalkan. Pesanan tetap tersimpan di riwayat.` : ''} confirmLabel="Ya, batalkan pesanan" busyLabel="Membatalkan pesanan..." busy={Boolean(cancelOrderTarget && statusBusyId === cancelOrderTarget.id)} variant="danger" icon={X} onConfirm={confirmCancelOrder} onCancel={() => { if (!statusBusyId) setCancelOrderTarget(null) }} /></section>
}

export function StatCard({ icon: Icon, label, value, note }: { icon: LucideIcon; label: string; value: string; note: string }) {
  return <div className="stat-card"><div className="stat-top"><span>{label}</span><Icon size={17} /></div><strong>{value}</strong><small>{note}</small></div>
}

// === GHARDECIA PRODUCT CATEGORY DROPDOWN V1 START ===
const productModalCategories = categories.filter((categoryItem) => categoryItem !== 'Semua')

export function ProductCategoryDropdown({ id, value, onChange }: {
  id?: string
  value: string
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const { isMounted, isVisible } = usePresence(open)
  const [activeIndex, setActiveIndex] = useState(() => Math.max(0, productModalCategories.indexOf(value)))
  const wrapRef = useRef<HTMLDivElement>(null)
  const current = productModalCategories.includes(value) ? value : (productModalCategories[0] ?? value)

  useEffect(() => {
    if (!open) return
    setActiveIndex(Math.max(0, productModalCategories.indexOf(current)))
    const onPointerDown = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open, current])

  const selectOption = (next: string) => {
    onChange(next)
    setOpen(false)
  }

  return (
    <div className={`catalog-sort-wrap product-category-dropdown ${open ? 'open' : ''}`} ref={wrapRef}>
      <button
        id={id}
        type="button"
        className={`catalog-sort-trigger product-category-trigger ${open ? 'open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            if (!open) {
              setOpen(true)
            } else {
              setActiveIndex((idx) => (idx + 1) % productModalCategories.length)
            }
          } else if (event.key === 'ArrowUp') {
            event.preventDefault()
            if (!open) {
              setOpen(true)
            } else {
              setActiveIndex((idx) => (idx - 1 + productModalCategories.length) % productModalCategories.length)
            }
          } else if ((event.key === 'Enter' || event.key === ' ') && open) {
            event.preventDefault()
            if (productModalCategories[activeIndex]) {
              selectOption(productModalCategories[activeIndex])
            }
          } else if (event.key === 'Tab' && open) {
            setOpen(false)
          }
        }}
      >
        <span className="product-category-value">{current}</span>
        <ChevronDown size={15} className={`catalog-sort-chevron ${open ? 'open' : ''}`} />
      </button>
      {isMounted && (
        <ul
          className="catalog-sort-menu product-category-menu"
          role="listbox"
          aria-label="Pilih kategori produk"
          data-state={isVisible ? 'open' : 'closed'}
          aria-hidden={!isVisible}
          inert={!isVisible}
          data-lenis-prevent
        >
          {productModalCategories.map((option, index) => {
            const selected = option === current
            const active = index === activeIndex
            return (
              <li key={option} role="none">
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`catalog-sort-option ${selected ? 'selected' : ''} ${active ? 'active' : ''}`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => selectOption(option)}
                >
                  <span>{option}</span>
                  {selected && <Check size={14} />}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
// === GHARDECIA PRODUCT CATEGORY DROPDOWN V1 END ===
function ProtectedAssetThumbnail({
  asset,
  cachedUrl,
  onLoaded,
}: {
  asset: ProtectedImageAsset
  cachedUrl?: string
  onLoaded: (assetId: string, url: string) => void
}) {
  const targetRef = useRef<HTMLSpanElement | null>(null)
  const [previewUrl, setPreviewUrl] = useState(cachedUrl ?? '')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (cachedUrl) setPreviewUrl(cachedUrl)
  }, [cachedUrl])

  useEffect(() => {
    if (cachedUrl) return
    const target = targetRef.current
    if (!target) return

    let active = true
    let requested = false
    let observer: IntersectionObserver | null = null

    const loadPreview = async () => {
      if (requested) return
      requested = true
      setLoading(true)
      try {
        const url = await fetchProtectedImage(asset.id)
        if (!active) {
          URL.revokeObjectURL(url)
          return
        }
        setPreviewUrl(url)
        onLoaded(asset.id, url)
      } catch {
        // Keep the protected placeholder; selecting the file remains possible.
      } finally {
        if (active) setLoading(false)
      }
    }

    if (typeof IntersectionObserver === 'undefined') {
      void loadPreview()
    } else {
      observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer?.disconnect()
          void loadPreview()
        }
      }, { rootMargin: '140px' })
      observer.observe(target)
    }

    return () => {
      active = false
      observer?.disconnect()
    }
  }, [asset.id, cachedUrl, onLoaded])

  return (
    <span className="secure-picker-image" ref={targetRef}>
      {previewUrl
        ? <img src={previewUrl} alt={asset.filename} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
        : loading
          ? <LoaderCircle size={18} className="spin" />
          : <LockKeyhole size={20} />}
    </span>
  )
}

export function ProductModal({ product, saving, onClose, onSave }: { product: Product | null; saving: boolean; onClose: () => void; onSave: (form: { id?: string; name: string; category: string; description: string; price: number; stock: number; image_url: string; is_featured: boolean; is_available: boolean }) => void }) {
  const [name, setName] = useState(product?.name ?? '')
  const [category, setCategory] = useState(product?.category ?? 'Roti')
  const [description, setDescription] = useState(product?.description ?? '')
  const [price, setPrice] = useState(String(product?.price ?? ''))
  const [stock, setStock] = useState(String(product?.stock ?? '10'))
  const [imageUrl, setImageUrl] = useState(product?.image_url ?? '')
  const [featured, setFeatured] = useState(product?.is_featured ?? false)
  const [available, setAvailable] = useState(product?.is_available ?? true)
  const [assetPickerOpen, setAssetPickerOpen] = useState(false)
  const [assets, setAssets] = useState<ProtectedImageAsset[]>([])
  const [assetLoading, setAssetLoading] = useState(false)
  const [assetError, setAssetError] = useState('')
  const [assetPreview, setAssetPreview] = useState('')
  const [assetPreviews, setAssetPreviews] = useState<Record<string, string>>({})
  const assetPreviewUrlsRef = useRef<Record<string, string>>({})
  const [imageError, setImageError] = useState('')

  const handleAssetPreviewLoaded = useCallback((assetId: string, url: string) => {
    assetPreviewUrlsRef.current[assetId] = url
    setAssetPreviews((current) => current[assetId] ? current : { ...current, [assetId]: url })
  }, [])

  useEffect(() => () => {
    Object.values(assetPreviewUrlsRef.current).forEach((url) => URL.revokeObjectURL(url))
    assetPreviewUrlsRef.current = {}
  }, [])

  const openAssetPicker = async () => {
    setAssetPickerOpen(true)
    setAssetLoading(true)
    setAssetError('')
    try {
      const gallery = await listProtectedImages(12)
      setAssets(gallery)
    } catch (cause) {
      setAssetError(cause instanceof Error ? cause.message : 'Gagal memuat foto dari Google Drive.')
    } finally { setAssetLoading(false) }
  }

  const chooseAsset = (asset: ProtectedImageAsset) => {
    setImageUrl('ghardecia-asset:' + asset.id)
    setAssetPreview(assetPreviews[asset.id] ?? assetPreviewUrlsRef.current[asset.id] ?? '')
    setAssetPickerOpen(false)
    setAssetError('')
    setImageError('')
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const value = imageUrl.trim()
    const isAsset = /^ghardecia-asset:[0-9a-f-]{36}$/i.test(value)
    let isUrl = false
    try {
      const parsed = new URL(value)
      isUrl = parsed.protocol === 'https:' || parsed.protocol === 'http:'
    } catch { isUrl = false }
    if (!isAsset && !isUrl) {
      setImageError('Masukkan URL gambar HTTP/HTTPS yang valid atau pilih gambar dari galeri Drive terenkripsi.')
      return
    }
    setImageError('')
    onSave({ ...(product ? { id: product.id } : {}), name: name.trim(), category, description: description.trim(), price: Number(price), stock: Number(stock), image_url: value, is_featured: featured, is_available: available })
  }

  useScrollLock(true)
  const selectedAssetName = assets.find((asset) => imageUrl === 'ghardecia-asset:' + asset.id)?.filename

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="product-modal product-editor-modal" data-lenis-prevent role="dialog" aria-modal="true" aria-label="Editor produk">
        <div className="modal-title-row">
          <div>
            <span className="eyebrow-mini">PRODUCT EDITOR</span>
            <h2>{product ? 'Edit product' : 'Add a new treat'}</h2>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Tutup editor produk">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={submit} className="product-edit-form">
          <div className="product-edit-body" data-lenis-prevent>
            <div className="form-grid product-form-grid">
              <div className="full">
                <label htmlFor="product-name">Nama produk</label>
                <input
                  id="product-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  required
                  minLength={2}
                  placeholder="Contoh: Roti Sobek Cokelat"
                />
              </div>

              <div className="full product-meta-row">
                <div>
                  <label htmlFor="product-category-select">Kategori</label>
                  <ProductCategoryDropdown
                    id="product-category-select"
                    value={category}
                    onChange={setCategory}
                  />
                </div>
                <div>
                  <label htmlFor="product-price">Harga (Rupiah)</label>
                  <input
                    id="product-price"
                    type="number"
                    min="0"
                    value={price}
                    onChange={(event) => setPrice(event.target.value)}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="product-stock">Stok</label>
                  <input
                    id="product-stock"
                    type="number"
                    min="0"
                    value={stock}
                    onChange={(event) => setStock(event.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="full secure-product-image-field">
                <label htmlFor="product-image-url">Foto produk (URL HTTP/HTTPS atau galeri Drive)</label>
                <input
                  id="product-image-url"
                  type="url"
                  value={imageUrl.startsWith('ghardecia-asset:') ? '' : imageUrl}
                  onChange={(event) => { setImageUrl(event.target.value); setAssetPreview(''); setImageError('') }}
                  placeholder="https://alamat-gambar.jpg"
                />
                <small className="crypto-file-note">Foto produk hanya boleh memakai URL gambar atau aset terenkripsi dari Drive. Upload file lokal dinonaktifkan pada form produk.</small>
                <div className="crypto-actions">
                  <button type="button" className="button-outline" onClick={() => void openAssetPicker()}>
                    <ImagePlus size={15} /> Buka galeri foto Drive
                  </button>
                  <span>Nama file ditampilkan otomatis setelah didekripsi.</span>
                </div>
                {selectedAssetName && <p className="crypto-file-note"><LockKeyhole size={14} /> Dipilih dari Drive: {selectedAssetName}</p>}
                {assetPreview && <img className="secure-product-preview" src={assetPreview} alt="Pratinjau foto produk yang sudah didekripsi" />}
                {assetError && <p className="crypto-error">{assetError}</p>}
                {imageError && <p className="crypto-error">{imageError}</p>}
                {assetPickerOpen && (
                  <div className="secure-asset-picker" data-lenis-prevent>
                    <div className="secure-picker-heading">
                      <strong>Galeri Drive {'\u00b7'} {assetLoading ? 'Memuat...' : assets.length ? `${assets.length} foto terbaru` : '0 foto tersimpan'}</strong>
                      <button type="button" className="text-link small" onClick={() => setAssetPickerOpen(false)}>Tutup</button>
                    </div>
                    {assetLoading ? (
                      <span className="crypto-file-note"><LoaderCircle size={14} className="spin" /> Memuat daftar aset Drive...</span>
                    ) : assets.length ? (
                      <div className="secure-picker-gallery">
                        {assets.map((asset) => (
                          <button type="button" className="secure-picker-card" key={asset.id} onClick={() => chooseAsset(asset)}>
                            <ProtectedAssetThumbnail asset={asset} cachedUrl={assetPreviews[asset.id]} onLoaded={handleAssetPreviewLoaded} />
                            <strong>{asset.filename}</strong>
                            <small>{(asset.byte_size / 1024).toFixed(1)} KB {'\u00b7'} AES-256-GCM</small>
                          </button>
                        ))}
                      </div>
                    ) : !assetError ? (
                      <div className="secure-picker-empty">
                        <span className="secure-picker-empty-icon"><LockKeyhole size={18} /></span>
                        <strong>Galeri masih kosong</strong>
                        <p>Foto yang tampil di sini harus disimpan dari Crypto Lab dengan tombol <b>Simpan file terenkripsi ke Drive</b>. Mengunduh file .enc ke perangkat atau mengunggah file secara manual ke Google Drive tidak otomatis menambahkannya ke galeri ini.</p>
                        <button type="button" className="text-link small" onClick={() => void openAssetPicker()} disabled={assetLoading}>Muat ulang galeri</button>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>

              <div className="full">
                <label htmlFor="product-description">Deskripsi</label>
                <textarea
                  id="product-description"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={3}
                  placeholder="Ceritakan rasa dan keunikan produk..."
                />
              </div>
            </div>

            <div className="toggle-row">
              <label>
                <input type="checkbox" checked={featured} onChange={(event) => setFeatured(event.target.checked)} />
                <span>Produk favorit</span>
              </label>
              <label>
                <input type="checkbox" checked={available} onChange={(event) => setAvailable(event.target.checked)} />
                <span>Tampilkan di katalog</span>
              </label>
            </div>
          </div>

          <div className="modal-actions">
            <button type="button" className="button-outline" onClick={onClose}>Batal</button>
            <button type="submit" className="button-primary" disabled={saving}>
              {saving ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />} Simpan produk
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
