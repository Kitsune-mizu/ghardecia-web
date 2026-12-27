import { createPortal } from 'react-dom'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, Banknote, Check, CheckCircle2, ChevronDown, Clock3, CreditCard, FileCheck2, LoaderCircle, Package, Search, ShieldCheck, ShoppingBag, UserRound, Copy, Eye, MapPin, Phone, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { formatDate, formatRupiah, shortOrderId } from '../lib/format'
import { type Order, type OrderStatus } from '../types'
import { RefreshButton, usePresence, useScrollLock } from './shared'
import type { ToastState } from '../app-types'

// === GHARDECIA USER ORDERS V1 START ===
const customerOrderSteps: { key: Exclude<OrderStatus, 'cancelled'>; label: string; hint: string }[] = [
  { key: 'pending', label: 'Menunggu', hint: 'Pesanan masuk dan menunggu konfirmasi toko.' },
  { key: 'confirmed', label: 'Dikonfirmasi', hint: 'Pesanan sudah diterima dan dikonfirmasi.' },
  { key: 'processing', label: 'Diproses', hint: 'Produk sedang disiapkan dan dipanggang.' },
  { key: 'ready', label: 'Siap diantar', hint: 'Pesanan selesai dikemas dan siap dikirim.' },
  { key: 'completed', label: 'Selesai', hint: 'Pesanan telah diterima pelanggan.' },
]

const customerOrderFilters: { value: 'all' | OrderStatus; label: string }[] = [
  { value: 'all', label: 'Semua pesanan' },
  { value: 'pending', label: 'Menunggu' },
  { value: 'confirmed', label: 'Dikonfirmasi' },
  { value: 'processing', label: 'Diproses' },
  { value: 'ready', label: 'Siap diantar' },
  { value: 'completed', label: 'Selesai' },
  { value: 'cancelled', label: 'Dibatalkan' },
]

export async function copyOrderText(value: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value)
    return
  }
  const helper = document.createElement('textarea')
  helper.value = value
  helper.style.position = 'fixed'
  helper.style.opacity = '0'
  document.body.appendChild(helper)
  helper.select()
  document.execCommand('copy')
  document.body.removeChild(helper)
}

export function CustomerOrderProgress({ status, detailed = false }: { status: OrderStatus; detailed?: boolean }) {
  if (status === 'cancelled') {
    return (
      <div className={`customer-order-cancelled ${detailed ? 'is-detailed' : ''}`}>
        <X size={13} />
        <span>Pesanan ini telah dibatalkan.</span>
      </div>
    )
  }

  const currentIdx = customerOrderSteps.findIndex((step) => step.key === status)
  const currentStep = currentIdx >= 0 ? customerOrderSteps[currentIdx] : customerOrderSteps[0]

  return (
    <div className={`customer-order-progress ${detailed ? 'is-detailed' : ''}`} aria-label={`Status pesanan: ${currentStep.label}`}>
      <div className="customer-order-steps">
        {customerOrderSteps.map((step, index) => {
          const isDone = index < currentIdx || (status === 'completed' && index === currentIdx)
          const isCurrent = index === currentIdx && status !== 'completed'
          const stepClass = isDone ? 'is-done' : isCurrent ? 'is-current' : ''
          return (
            <div className={`customer-order-step ${stepClass}`} key={step.key}>
              <span className="customer-order-step-dot">
                {isDone ? <Check size={10} /> : <span>{index + 1}</span>}
              </span>
              {detailed && <small>{step.label}</small>}
            </div>
          )
        })}
      </div>
      {detailed ? (
        <p className="customer-order-step-hint">
          <strong>{currentStep.label}:</strong> {currentStep.hint}
        </p>
      ) : (
        <div className="customer-order-step-meta">
          <strong>{currentStep.label}</strong>
          <span>{currentStep.hint}</span>
        </div>
      )}
    </div>
  )
}

export function CustomerOrderDetailModal({
  order,
  verifyBusy,
  verifyResult,
  onVerify,
  onClose,
  notify,
}: {
  order: Order
  verifyBusy: boolean
  verifyResult?: boolean
  onVerify: () => void
  onClose: () => void
  notify: (message: string, tone?: NonNullable<ToastState>['tone']) => void
}) {
  const [copiedField, setCopiedField] = useState<'id' | 'phone' | null>(null)
  const copyTimerRef = useRef<number | null>(null)

  useScrollLock(true)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
    }
  }, [onClose])

  const handleCopy = async (value: string, field: 'id' | 'phone', label: string) => {
    try {
      await copyOrderText(value)
      setCopiedField(field)
      notify(`${label} berhasil disalin.`)
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => setCopiedField(null), 1800)
    } catch {
      notify(`Gagal menyalin ${label.toLowerCase()}.`, 'error')
    }
  }

  const items = order.order_items ?? []
  const totalQty = items.reduce((sum, item) => sum + item.quantity, 0)
  const isCod = order.payment_method === 'cod'
  const notesText = (order.notes ?? '').trim()
  const hashStateClass = verifyResult === true ? 'is-valid' : verifyResult === false ? 'is-invalid' : ''
  const hashStateText = verifyResult === true ? 'SHA-256 valid' : verifyResult === false ? 'Hash tidak cocok' : 'Belum diverifikasi'

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="product-modal order-detail-modal customer-order-modal" data-lenis-prevent role="dialog" aria-modal="true" aria-label={`Detail pesanan ${shortOrderId(order.id)}`}>
        <div className="modal-title-row">
          <div className="order-detail-title-group">
            <span className="eyebrow-mini">DETAIL PESANAN</span>
            <div className="order-detail-heading-line">
              <h2>{shortOrderId(order.id)}</h2>
              <StatusBadge status={order.status} />
            </div>
            <p className="order-detail-subtitle">{formatOrderDateTime(order.created_at)}</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Tutup detail pesanan">
            <X size={18} />
          </button>
        </div>

        <div className="order-detail-body" data-lenis-prevent>
          <div className="customer-modal-tracking">
            <span className="order-detail-label">PROGRES PESANAN</span>
            <CustomerOrderProgress status={order.status} detailed />
          </div>

          <div className="customer-modal-id-bar">
            <div className="order-detail-id-box">
              <span className="order-detail-label">ORDER ID LENGKAP</span>
              <div className="order-detail-copy-row">
                <code>{order.id}</code>
                <button
                  type="button"
                  className="order-copy-btn"
                  onClick={() => void handleCopy(order.id, 'id', 'Order ID')}
                  title="Salin Order ID"
                >
                  {copiedField === 'id' ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copiedField === 'id' ? 'Disalin' : 'Salin'}</span>
                </button>
              </div>
            </div>
          </div>

          {order.status === 'pending' && !isCod && (
            <div className="customer-payment-notice">
              <Clock3 size={15} />
              <div>
                <strong>Menunggu konfirmasi pembayaran</strong>
                <p>Pesanan transfer bank sedang menunggu pengecekan dan konfirmasi manual dari tim Ghardecia. Simpan Order ID untuk referensi.</p>
              </div>
            </div>
          )}

          <div className="order-detail-grid">
            <div className="order-detail-card">
              <h3><UserRound size={15} /> Info Pengiriman</h3>
              <div className="order-detail-field">
                <span>Nama penerima</span>
                <strong>{order.customer_name}</strong>
              </div>
              <div className="order-detail-field">
                <span>Nomor WhatsApp / Telepon</span>
                <div className="order-detail-copy-row">
                  <strong className="order-detail-phone">
                    <Phone size={13} /> {order.phone}
                  </strong>
                  <button
                    type="button"
                    className="order-copy-btn"
                    onClick={() => void handleCopy(order.phone, 'phone', 'Nomor telepon')}
                    title="Salin nomor telepon"
                  >
                    {copiedField === 'phone' ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedField === 'phone' ? 'Disalin' : 'Salin'}</span>
                  </button>
                </div>
              </div>
              <div className="order-detail-field">
                <span>Alamat pengiriman</span>
                <p className="order-detail-address">
                  <MapPin size={13} />
                  <span>{order.delivery_address}</span>
                </p>
              </div>
              <div className="order-detail-field">
                <span>Catatan pesanan</span>
                <p className={notesText ? 'order-detail-notes' : 'order-detail-notes is-empty'}>
                  {notesText || 'Tidak ada catatan tambahan.'}
                </p>
              </div>
            </div>

            <div className="order-detail-card">
              <h3>{isCod ? <Banknote size={15} /> : <CreditCard size={15} />} Pembayaran & Keamanan</h3>
              <div className="order-detail-field">
                <span>Metode pembayaran</span>
                <strong>{isCod ? 'Bayar di tempat (COD)' : 'Transfer bank'}</strong>
                <small>{isCod ? 'Dibayar tunai saat pesanan diterima' : 'Konfirmasi pembayaran manual oleh toko'}</small>
              </div>
              <div className="order-detail-field">
                <span>Waktu pesanan dibuat</span>
                <strong>{formatOrderDateTime(order.created_at)}</strong>
              </div>
              <div className="order-detail-field">
                <div className="order-detail-hash-head">
                  <span>Integrity hash (SHA-256)</span>
                  <span className={`order-hash-chip ${hashStateClass}`}>
                    {verifyResult === true ? <CheckCircle2 size={12} /> : <ShieldCheck size={12} />}
                    {hashStateText}
                  </span>
                </div>
                <code className="order-detail-hash">
                  {order.integrity_hash || 'Hash belum tersedia untuk pesanan ini.'}
                </code>
              </div>
            </div>
          </div>

          <div className="order-detail-items-card">
            <div className="order-detail-items-head">
              <h3><ShoppingBag size={15} /> Item pesanan</h3>
              <span className="order-detail-count">{totalQty} pcs {'\u00b7'} {items.length} menu</span>
            </div>
            {items.length ? (
              <div className="order-detail-items-list">
                {items.map((item) => (
                  <div className="order-detail-item-row" key={item.id}>
                    <div>
                      <strong>{item.product_name}</strong>
                      <small>{item.quantity} {'\u00d7'} {formatRupiah(item.unit_price)}</small>
                    </div>
                    <b>{formatRupiah(item.line_total)}</b>
                  </div>
                ))}
              </div>
            ) : (
              <p className="order-detail-empty-items">Detail item pesanan tidak ditemukan.</p>
            )}

            <div className="order-detail-summary">
              <div className="order-summary-row">
                <span>Subtotal</span>
                <b>{formatRupiah(order.subtotal)}</b>
              </div>
              <div className="order-summary-row">
                <span>Ongkos kirim</span>
                <b>{order.delivery_fee === 0 ? 'GRATIS' : formatRupiah(order.delivery_fee)}</b>
              </div>
              <div className="order-summary-row is-total">
                <span>Total pembayaran</span>
                <strong>{formatRupiah(order.total)}</strong>
              </div>
            </div>
          </div>
        </div>

        <div className="modal-actions order-detail-actions">
          <button
            type="button"
            className={`button-outline order-detail-verify-btn ${hashStateClass}`}
            onClick={onVerify}
            disabled={verifyBusy}
          >
            {verifyBusy ? <LoaderCircle size={15} className="spin" /> : verifyResult === true ? <CheckCircle2 size={15} /> : <FileCheck2 size={15} />}
            {verifyBusy ? 'Memverifikasi...' : verifyResult === true ? 'Hash valid' : verifyResult === false ? 'Verifikasi ulang' : 'Verify hash'}
          </button>
          <button type="button" className="button-primary" onClick={onClose}>
            Tutup
          </button>
        </div>
      </div>
    </div>
  )
}

export function OrdersPage({ notify, userId, onExplore }: { notify: (message: string, tone?: NonNullable<ToastState>['tone']) => void; userId: string; onExplore?: () => void }) {
  const [orders, setOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const [checking, setChecking] = useState<string | null>(null)
  const [verified, setVerified] = useState<Record<string, boolean>>({})
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase.from('orders').select('*, order_items(*)').eq('user_id', userId).order('created_at', { ascending: false })
    if (error) {
      notify(error.message, 'error')
    } else {
      setVerified({})
    }
    setOrders((data ?? []) as Order[])
    setLoading(false)
  }, [notify, userId])

  useEffect(() => { void load() }, [load])

  const verify = async (id: string) => {
    setChecking(id)
    const { data, error } = await supabase.rpc('verify_order_integrity', { p_order_id: id })
    setChecking(null)
    if (error) notify(error.message, 'error')
    else {
      setVerified((current) => ({ ...current, [id]: Boolean(data) }))
      notify(data ? 'Integritas data pesanan valid.' : 'Hash tidak cocok. Data mungkin berubah.', data ? 'success' : 'error')
    }
  }



  const statusCounts: Record<'all' | OrderStatus, number> = {
    all: orders.length,
    pending: 0,
    confirmed: 0,
    processing: 0,
    ready: 0,
    completed: 0,
    cancelled: 0,
  }
  for (const order of orders) {
    statusCounts[order.status] += 1
  }

  const normalizedQuery = searchQuery.trim().toLowerCase()
  const filteredOrders = orders.filter((order) => {
    if (statusFilter !== 'all' && order.status !== statusFilter) return false
    if (!normalizedQuery) return true
    const matchesId = order.id.toLowerCase().includes(normalizedQuery) || shortOrderId(order.id).toLowerCase().includes(normalizedQuery)
    const matchesName = order.customer_name.toLowerCase().includes(normalizedQuery)
    const matchesItem = (order.order_items ?? []).some((item) => item.product_name.toLowerCase().includes(normalizedQuery))
    return matchesId || matchesName || matchesItem
  })

  const activeOrder = selectedOrder ? (orders.find((order) => order.id === selectedOrder.id) ?? selectedOrder) : null

  return (
    <section className="page-section section-wrap customer-orders-section">
      <div className="page-title-row">
        <div>
          <div className="eyebrow"><span /> YOUR GHARDECIA JOURNEY</div>
          <h1>Pesanan <em>saya.</em></h1>
          <p>Pantau status dan rincian pesananmu di sini.</p>
        </div>
        <RefreshButton onClick={load} loading={loading} label="Refresh" />
      </div>

      {loading ? (
        <div className="page-loading"><LoaderCircle size={22} className="spin" /> Memuat pesanan...</div>
      ) : orders.length ? (
        <>
          <div className="customer-orders-toolbar">
            <div className="customer-orders-filters" role="tablist" aria-label="Filter status pesanan">
              {customerOrderFilters.map((filter) => (
                <button
                  key={filter.value}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === filter.value}
                  className={statusFilter === filter.value ? 'customer-filter-pill active' : 'customer-filter-pill'}
                  onClick={() => setStatusFilter(filter.value)}
                >
                  <span>{filter.label}</span>
                  <b>{statusCounts[filter.value]}</b>
                </button>
              ))}
            </div>

            <div className="customer-orders-search">
              <Search size={14} />
              <input
                type="text"
                role="searchbox"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Cari pesanan..."
                aria-label="Cari pesanan"
              />
              {searchQuery && (
                <button type="button" className="customer-search-clear" onClick={() => setSearchQuery('')} aria-label="Hapus pencarian">
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          {filteredOrders.length ? (
            <div className="orders-list customer-orders-list">
              {filteredOrders.map((order) => {
                const items = order.order_items ?? []
                const visibleItems = items.slice(0, 3)
                const remainingItems = Math.max(0, items.length - visibleItems.length)
                const isCod = order.payment_method === 'cod'

                return (
                  <article className="order-card customer-order-card" key={order.id}>
                    <div className="customer-order-head">
                      <div className="customer-order-id-group">
                        <button
                          type="button"
                          className="customer-order-id-btn"
                          onClick={() => setSelectedOrder(order)}
                          title="Lihat detail pesanan"
                        >
                          {shortOrderId(order.id)}
                        </button>
                        <small>{formatDate(order.created_at)}</small>
                      </div>
                      <StatusBadge status={order.status} />
                    </div>

                    <div className="customer-order-items">
                      {visibleItems.length ? (
                        visibleItems.map((item) => (
                          <div className="customer-order-item-row" key={item.id}>
                            <span>{item.quantity}{'\u00d7'} {item.product_name}</span>
                            <strong>{formatRupiah(item.line_total)}</strong>
                          </div>
                        ))
                      ) : (
                        <p className="customer-order-no-items">Detail item belum tersedia.</p>
                      )}
                      {remainingItems > 0 && (
                        <button type="button" className="customer-more-items" onClick={() => setSelectedOrder(order)}>
                          +{remainingItems} menu lainnya
                        </button>
                      )}
                    </div>

                    <div className="customer-order-foot">
                      <div className="customer-order-total">
                        <small>Total {'\u00b7'} {isCod ? 'COD' : 'Transfer bank'}</small>
                        <strong>{formatRupiah(order.total)}</strong>
                      </div>
                      <button
                        type="button"
                        className="customer-detail-btn"
                        onClick={() => setSelectedOrder(order)}
                      >
                        <Eye size={13} />
                        <span>Detail</span>
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          ) : (
            <div className="customer-orders-empty-filter">
              <Search size={20} />
              <h3>Tidak ada pesanan yang cocok</h3>
              <p>Coba ganti filter status atau kata kunci pencarian.</p>
              <button
                type="button"
                className="button-outline"
                onClick={() => { setStatusFilter('all'); setSearchQuery('') }}
              >
                Reset filter
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="empty-orders">
          <div className="empty-icon"><Package size={25} /></div>
          <h3>Belum ada pesanan.</h3>
          <p>Pesanan pertamamu mungkin tinggal satu roti lagi.</p>
          {onExplore ? (
            <button className="button-primary empty-cta" onClick={onExplore}>
              Jelajahi menu <ArrowRight size={15} />
            </button>
          ) : (
            <span className="tiny-note">Kembali ke menu dan temukan favoritmu.</span>
          )}
        </div>
      )}

      {activeOrder && (
        <CustomerOrderDetailModal
          order={activeOrder}
          verifyBusy={checking === activeOrder.id}
          verifyResult={verified[activeOrder.id]}
          onVerify={() => void verify(activeOrder.id)}
          onClose={() => setSelectedOrder(null)}
          notify={notify}
        />
      )}
    </section>
  )
}
// === GHARDECIA USER ORDERS V1 END ===
export function StatusBadge({ status }: { status: OrderStatus }) {
  const labels: Record<OrderStatus, string> = { pending: 'Menunggu', confirmed: 'Dikonfirmasi', processing: 'Diproses', ready: 'Siap diantar', completed: 'Selesai', cancelled: 'Dibatalkan' }
  return <span className={`status-badge status-${status}`}><span />{labels[status]}</span>
}

// === GHARDECIA ORDER MANAGEMENT V1 START ===
const orderStatusOptions: { value: OrderStatus; label: string }[] = [
  { value: 'pending', label: 'Menunggu' },
  { value: 'confirmed', label: 'Dikonfirmasi' },
  { value: 'processing', label: 'Diproses' },
  { value: 'ready', label: 'Siap diantar' },
  { value: 'completed', label: 'Selesai' },
  { value: 'cancelled', label: 'Dibatalkan' },
]

type OrderFloatingMenuStyle = {
  top?: number
  bottom?: number
  left: number
  minWidth: number
  maxHeight: number
  transformOrigin: string
}

export function formatOrderDateTime(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function OrderStatusDropdown({
  value,
  onChange,
  busy = false,
  ariaLabel = 'Ubah status pesanan',
  fullWidth = false,
}: {
  value: OrderStatus
  onChange: (status: OrderStatus) => void
  busy?: boolean
  ariaLabel?: string
  fullWidth?: boolean
}) {
  const [open, setOpen] = useState(false)
  const { isMounted, isVisible } = usePresence(open)
  const [activeIndex, setActiveIndex] = useState(() => Math.max(0, orderStatusOptions.findIndex((item) => item.value === value)))
  const [menuStyle, setMenuStyle] = useState<OrderFloatingMenuStyle | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLUListElement>(null)

  const current = orderStatusOptions.find((item) => item.value === value) ?? orderStatusOptions[0]

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger) return
    const rect = trigger.getBoundingClientRect()
    const estimatedHeight = 238
    const menuWidth = Math.max(rect.width, 168)
    const spaceBelow = window.innerHeight - rect.bottom - 12
    const spaceAbove = rect.top - 12
    const openUpward = spaceBelow < estimatedHeight && spaceAbove > spaceBelow
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - menuWidth - 8)
    const maxHeight = Math.max(140, Math.min(260, openUpward ? spaceAbove - 6 : spaceBelow - 6))
    setMenuStyle(
      openUpward
        ? { bottom: window.innerHeight - rect.top + 6, left, minWidth: menuWidth, maxHeight, transformOrigin: 'bottom left' }
        : { top: rect.bottom + 6, left, minWidth: menuWidth, maxHeight, transformOrigin: 'top left' }
    )
  }, [])

  useEffect(() => {
    if (busy) setOpen(false)
  }, [busy])

  useEffect(() => {
    if (!open) return
    setActiveIndex(Math.max(0, orderStatusOptions.findIndex((item) => item.value === value)))
    updatePosition()

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setOpen(false)
      }
    }
    const onScroll = (event: Event) => {
      if (menuRef.current?.contains(event.target as Node)) return
      setOpen(false)
    }
    const onResize = () => updatePosition()

    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [open, value, updatePosition])

  const selectOption = (next: OrderStatus) => {
    setOpen(false)
    if (next !== value) onChange(next)
  }

  return (
    <div className={`catalog-sort-wrap order-status-dropdown ${fullWidth ? 'full-width' : ''} ${open ? 'open' : ''}`} ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        disabled={busy}
        className={`catalog-sort-trigger order-status-trigger status-trigger-${value} ${fullWidth ? 'full-width' : ''} ${open ? 'open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={(event) => {
          if (busy) return
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            if (!open) setOpen(true)
            else setActiveIndex((idx) => (idx + 1) % orderStatusOptions.length)
          } else if (event.key === 'ArrowUp') {
            event.preventDefault()
            if (!open) setOpen(true)
            else setActiveIndex((idx) => (idx - 1 + orderStatusOptions.length) % orderStatusOptions.length)
          } else if ((event.key === 'Enter' || event.key === ' ') && open) {
            event.preventDefault()
            selectOption(orderStatusOptions[activeIndex].value)
          } else if (event.key === 'Tab' && open) {
            setOpen(false)
          }
        }}
      >
        <span className="order-status-trigger-label">
          <span className={`order-status-dot dot-${value}`} />
          <span>{current.label}</span>
        </span>
        {busy
          ? <LoaderCircle size={13} className="spin order-status-busy-icon" />
          : <ChevronDown size={14} className={`catalog-sort-chevron ${open ? 'open' : ''}`} />}
      </button>

      {isMounted && menuStyle && createPortal(
        <ul
          ref={menuRef}
          className="catalog-sort-menu order-status-menu"
          style={menuStyle}
          role="listbox"
          aria-label="Pilihan status pesanan"
          data-state={isVisible ? 'open' : 'closed'}
          aria-hidden={!isVisible}
          inert={!isVisible}
          data-lenis-prevent
        >
          {orderStatusOptions.map((option, index) => {
            const selected = option.value === value
            const active = index === activeIndex
            return (
              <li key={option.value} role="none">
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`catalog-sort-option order-status-option ${selected ? 'selected' : ''} ${active ? 'active' : ''}`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => selectOption(option.value)}
                >
                  <span className="order-status-option-label">
                    <span className={`order-status-dot dot-${option.value}`} />
                    <span>{option.label}</span>
                  </span>
                  {selected && <Check size={13} />}
                </button>
              </li>
            )
          })}
        </ul>,
        document.body
      )}
    </div>
  )
}

export function OrderDetailModal({
  order,
  statusBusy,
  verifyBusy,
  verifyResult,
  onStatusChange,
  onVerify,
  onClose,
  notify,
}: {
  order: Order
  statusBusy: boolean
  verifyBusy: boolean
  verifyResult?: boolean
  onStatusChange: (status: OrderStatus) => void
  onVerify: () => void
  onClose: () => void
  notify: (message: string, tone?: NonNullable<ToastState>['tone']) => void
}) {
  const [copiedField, setCopiedField] = useState<'id' | 'phone' | null>(null)
  const copyTimerRef = useRef<number | null>(null)

  useScrollLock(true)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
    }
  }, [onClose])

  const copyText = async (value: string, field: 'id' | 'phone', label: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value)
      } else {
        const helper = document.createElement('textarea')
        helper.value = value
        helper.style.position = 'fixed'
        helper.style.opacity = '0'
        document.body.appendChild(helper)
        helper.select()
        document.execCommand('copy')
        document.body.removeChild(helper)
      }
      setCopiedField(field)
      notify(`${label} berhasil disalin.`)
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => setCopiedField(null), 1800)
    } catch {
      notify(`Gagal menyalin ${label.toLowerCase()}.`, 'error')
    }
  }

  const items = order.order_items ?? []
  const totalQty = items.reduce((sum, item) => sum + item.quantity, 0)
  const isCod = order.payment_method === 'cod'
  const hashStateClass = verifyResult === true ? 'is-valid' : verifyResult === false ? 'is-invalid' : ''
  const hashStateText = verifyResult === true ? 'SHA-256 valid' : verifyResult === false ? 'Hash tidak cocok' : 'Belum diverifikasi'

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="product-modal order-detail-modal" data-lenis-prevent role="dialog" aria-modal="true" aria-label={`Detail pesanan ${shortOrderId(order.id)}`}>
        <div className="modal-title-row">
          <div className="order-detail-title-group">
            <span className="eyebrow-mini">DETAIL PESANAN</span>
            <div className="order-detail-heading-line">
              <h2>{shortOrderId(order.id)}</h2>
              <StatusBadge status={order.status} />
            </div>
            <p className="order-detail-subtitle">{formatOrderDateTime(order.created_at)}</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Tutup detail pesanan">
            <X size={18} />
          </button>
        </div>

        <div className="order-detail-body" data-lenis-prevent>
          <div className="order-detail-top-bar">
            <div className="order-detail-id-box">
              <span className="order-detail-label">ORDER ID LENGKAP</span>
              <div className="order-detail-copy-row">
                <code>{order.id}</code>
                <button
                  type="button"
                  className="order-copy-btn"
                  onClick={() => void copyText(order.id, 'id', 'Order ID')}
                  title="Salin Order ID"
                >
                  {copiedField === 'id' ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copiedField === 'id' ? 'Disalin' : 'Salin'}</span>
                </button>
              </div>
            </div>
            <div className="order-detail-status-box">
              <span className="order-detail-label">UBAH STATUS</span>
              <OrderStatusDropdown
                value={order.status}
                onChange={onStatusChange}
                busy={statusBusy}
                ariaLabel={`Ubah status pesanan ${shortOrderId(order.id)}`}
                fullWidth
              />
            </div>
          </div>

          <div className="order-detail-grid">
            <div className="order-detail-card">
              <h3><UserRound size={15} /> Pelanggan & Pengiriman</h3>
              <div className="order-detail-field">
                <span>Nama penerima</span>
                <strong>{order.customer_name}</strong>
              </div>
              <div className="order-detail-field">
                <span>Nomor WhatsApp / Telepon</span>
                <div className="order-detail-copy-row">
                  <strong className="order-detail-phone">
                    <Phone size={13} /> {order.phone}
                  </strong>
                  <button
                    type="button"
                    className="order-copy-btn"
                    onClick={() => void copyText(order.phone, 'phone', 'Nomor telepon')}
                    title="Salin nomor telepon"
                  >
                    {copiedField === 'phone' ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedField === 'phone' ? 'Disalin' : 'Salin'}</span>
                  </button>
                </div>
              </div>
              <div className="order-detail-field">
                <span>Alamat pengiriman</span>
                <p className="order-detail-address">
                  <MapPin size={13} />
                  <span>{order.delivery_address}</span>
                </p>
              </div>
              <div className="order-detail-field">
                <span>Catatan pesanan</span>
                <p className={order.notes.trim() ? 'order-detail-notes' : 'order-detail-notes is-empty'}>
                  {order.notes.trim() ? order.notes : 'Tidak ada catatan tambahan.'}
                </p>
              </div>
            </div>

            <div className="order-detail-card">
              <h3>{isCod ? <Banknote size={15} /> : <CreditCard size={15} />} Pembayaran & Keamanan</h3>
              <div className="order-detail-field">
                <span>Metode pembayaran</span>
                <strong>{isCod ? 'Bayar di tempat (COD)' : 'Transfer bank'}</strong>
                <small>{isCod ? 'Dibayar tunai saat pesanan diterima' : 'Konfirmasi pembayaran manual'}</small>
              </div>
              <div className="order-detail-field">
                <span>Waktu pesanan masuk</span>
                <strong>{formatOrderDateTime(order.created_at)}</strong>
              </div>
              <div className="order-detail-field">
                <span>ID pelanggan</span>
                <code className="order-detail-mono">{order.user_id}</code>
              </div>
              <div className="order-detail-field">
                <div className="order-detail-hash-head">
                  <span>Integrity hash (SHA-256)</span>
                  <span className={`order-hash-chip ${hashStateClass}`}>
                    {verifyResult === true ? <CheckCircle2 size={12} /> : <ShieldCheck size={12} />}
                    {hashStateText}
                  </span>
                </div>
                <code className="order-detail-hash">
                  {order.integrity_hash || 'Hash belum tersedia untuk pesanan ini.'}
                </code>
              </div>
            </div>
          </div>

          <div className="order-detail-items-card">
            <div className="order-detail-items-head">
              <h3><ShoppingBag size={15} /> Item pesanan</h3>
              <span className="order-detail-count">{totalQty} pcs {'\u00b7'} {items.length} menu</span>
            </div>
            {items.length ? (
              <div className="order-detail-items-list">
                {items.map((item) => (
                  <div className="order-detail-item-row" key={item.id}>
                    <div>
                      <strong>{item.product_name}</strong>
                      <small>{item.quantity} {'\u00d7'} {formatRupiah(item.unit_price)}</small>
                    </div>
                    <b>{formatRupiah(item.line_total)}</b>
                  </div>
                ))}
              </div>
            ) : (
              <p className="order-detail-empty-items">Detail item pesanan tidak ditemukan.</p>
            )}

            <div className="order-detail-summary">
              <div className="order-summary-row">
                <span>Subtotal</span>
                <b>{formatRupiah(order.subtotal)}</b>
              </div>
              <div className="order-summary-row">
                <span>Ongkos kirim</span>
                <b>{order.delivery_fee === 0 ? 'GRATIS' : formatRupiah(order.delivery_fee)}</b>
              </div>
              <div className="order-summary-row is-total">
                <span>Total pembayaran</span>
                <strong>{formatRupiah(order.total)}</strong>
              </div>
            </div>
          </div>
        </div>

        <div className="modal-actions order-detail-actions">
          <button
            type="button"
            className={`button-outline order-detail-verify-btn ${hashStateClass}`}
            onClick={onVerify}
            disabled={verifyBusy}
          >
            {verifyBusy ? <LoaderCircle size={15} className="spin" /> : verifyResult === true ? <CheckCircle2 size={15} /> : <FileCheck2 size={15} />}
            {verifyBusy ? 'Memverifikasi...' : verifyResult === true ? 'Hash valid' : verifyResult === false ? 'Verifikasi ulang' : 'Verify hash'}
          </button>
          <button type="button" className="button-primary" onClick={onClose}>
            Tutup
          </button>
        </div>
      </div>
    </div>
  )
}
// === GHARDECIA ORDER MANAGEMENT V1 END ===
