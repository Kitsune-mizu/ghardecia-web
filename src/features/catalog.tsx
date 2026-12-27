import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, CakeSlice, Check, ChevronDown, LoaderCircle, Minus, Package, Plus, Search, ShieldCheck, ArrowUpDown, ShoppingBasket, Sparkles, Truck, X } from 'lucide-react'
import { formatRupiah } from '../lib/format'
import { type Product } from '../types'
import { ProductCard, ProductImage, RefreshButton, usePresence, useScrollLock } from './shared'
import { categories } from '../constants'

export function getCustomerProductMeta(category: string) {
  const cat = category.toLowerCase()
  if (cat.includes('roti') || cat.includes('bread')) {
    return {
      serving: 'Nikmat hangat atau bersama kopi',
      occasion: 'Cocok untuk sarapan dan bekal',
    }
  }
  if (cat.includes('pastry') || cat.includes('croissant') || cat.includes('danish')) {
    return {
      serving: 'Paling pas disantap segar',
      occasion: 'Teman teh dan waktu santai',
    }
  }
  if (cat.includes('donat') || cat.includes('donut')) {
    return {
      serving: 'Lembut langsung siap dinikmati',
      occasion: 'Favorit camilan keluarga',
    }
  }
  if (cat.includes('hamper') || cat.includes('box') || cat.includes('gift')) {
    return {
      serving: 'Dikemas rapi siap diberikan',
      occasion: 'Pilihan hadiah momen spesial',
    }
  }
  if (cat.includes('dessert') || cat.includes('cake') || cat.includes('kue') || cat.includes('tart') || cat.includes('brownie')) {
    return {
      serving: 'Nikmat dingin atau suhu ruang',
      occasion: 'Pas untuk penutup dan perayaan',
    }
  }
  return {
    serving: 'Siap dinikmati setiap saat',
    occasion: 'Cocok untuk camilan harian',
  }
}

export function ProductDetailModal({ product, inCartQty, onClose, onAddQuantity }: {
  product: Product
  inCartQty: number
  onClose: () => void
  onAddQuantity: (quantity: number) => void
}) {
  useScrollLock(true)

  const remaining = Math.max(0, product.stock - inCartQty)
  const [qty, setQty] = useState(1)

  useEffect(() => {
    setQty(1)
  }, [product.id])

  useEffect(() => {
    if (remaining > 0 && qty > remaining) {
      setQty(remaining)
    }
  }, [remaining, qty])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [onClose])

  const meta = getCustomerProductMeta(product.category)
  const stockState = product.stock < 1 ? 'empty' : product.stock <= 5 ? 'low' : 'ready'
  const stockBadgeLabel = product.stock < 1 ? 'Habis' : product.stock <= 5 ? `Sisa ${product.stock} pcs` : 'Tersedia'
  const stockSpecValue = product.stock < 1
    ? 'Sedang habis'
    : remaining === 0
      ? `${product.stock} pcs (semua di keranjang)`
      : product.stock <= 5
        ? `Tinggal ${product.stock} pcs`
        : `${product.stock} pcs siap pesan`
  const descriptionText = product.description?.trim() || 'Dibuat segar setiap hari untuk menjaga rasa dan teksturnya tetap lembut saat tiba di tanganmu.'
  const addLabel = product.stock < 1
    ? 'Stok sedang habis'
    : remaining === 0
      ? 'Stok maks. di keranjang'
      : qty > 1
        ? `Tambah ${qty} · ${formatRupiah(product.price * qty)}`
        : 'Tambah ke keranjang'
  const footNote = product.stock < 1
    ? 'Produk ini sedang kosong sementara.'
    : remaining === 0
      ? `Seluruh stok (${inCartQty} pcs) sudah ada di keranjang.`
      : inCartQty > 0
        ? `Tersedia ${remaining} pcs lagi yang bisa ditambahkan.`
        : 'Pesanan langsung masuk ke keranjang belanja kamu.'

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="product-detail-modal customer-product-modal" data-lenis-prevent role="dialog" aria-modal="true" aria-label={`Detail ${product.name}`}>
        <div className="modal-title-row">
          <div>
            <span className="eyebrow-mini">DETAIL MENU · {product.category.toUpperCase()}</span>
            <h2>{product.name}</h2>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Tutup detail produk"><X size={18} /></button>
        </div>
        <div className="product-detail-layout">
          <div className="product-detail-image">
            <ProductImage value={product.image_url} alt={product.name} />
            <div className="customer-detail-badges">
              {product.is_featured && <span className="product-tag"><Sparkles size={10} /> FAVORITE</span>}
              <span className={`customer-stock-badge ${stockState}`}>{stockBadgeLabel}</span>
            </div>
            {product.stock < 1 && <span className="sold-overlay">Sold out</span>}
          </div>
          <div className="product-detail-info">
            <div className="customer-price-row">
              <strong className="product-detail-price">{formatRupiah(product.price)}</strong>
              <div className="customer-price-pills">
                {inCartQty > 0 && (
                  <span className="customer-cart-pill">Di keranjang: {inCartQty}</span>
                )}
                <span className={`customer-highlight-pill ${product.is_featured ? 'featured' : ''}`}>
                  <Sparkles size={11} />
                  {product.is_featured ? 'Pilihan favorit' : 'Freshly baked'}
                </span>
              </div>
            </div>
            <p className="product-detail-desc">{descriptionText}</p>
            <div className="customer-detail-specs">
              <div className="customer-spec-card">
                <span className="customer-spec-icon"><Package size={14} /></span>
                <div>
                  <span>Stok tersedia</span>
                  <strong>{stockSpecValue}</strong>
                </div>
              </div>
              <div className="customer-spec-card">
                <span className="customer-spec-icon"><CakeSlice size={14} /></span>
                <div>
                  <span>Kategori</span>
                  <strong>{product.category}</strong>
                </div>
              </div>
              <div className="customer-spec-card">
                <span className="customer-spec-icon"><Sparkles size={14} /></span>
                <div>
                  <span>Saran nikmati</span>
                  <strong>{meta.serving}</strong>
                </div>
              </div>
              <div className="customer-spec-card">
                <span className="customer-spec-icon"><Truck size={14} /></span>
                <div>
                  <span>Layanan</span>
                  <strong>Gratis ongkir min. Rp150.000</strong>
                </div>
              </div>
            </div>
            <ul className="customer-detail-highlights" aria-label="Keunggulan menu">
              <li><Check size={13} /> <span>Dipanggang segar setiap hari</span></li>
              <li><Check size={13} /> <span>{meta.occasion}</span></li>
              <li><Check size={13} /> <span>{product.is_featured ? 'Termasuk salah satu menu favorit pelanggan' : 'Dikemas rapi agar kualitas tetap terjaga'}</span></li>
            </ul>
            <div className="customer-detail-actions">
              {remaining > 0 && (
                <div className="customer-detail-qty" role="group" aria-label="Jumlah pesanan">
                  <button
                    type="button"
                    onClick={() => setQty((prev) => Math.max(1, prev - 1))}
                    disabled={qty <= 1}
                    aria-label="Kurangi jumlah"
                  >
                    <Minus size={13} />
                  </button>
                  <span>{qty}</span>
                  <button
                    type="button"
                    onClick={() => setQty((prev) => Math.min(remaining, prev + 1))}
                    disabled={qty >= remaining}
                    aria-label="Tambah jumlah"
                  >
                    <Plus size={13} />
                  </button>
                </div>
              )}
              <button
                type="button"
                className="button-primary customer-detail-add"
                disabled={remaining < 1}
                onClick={() => onAddQuantity(qty)}
              >
                <ShoppingBasket size={15} />
                <span>{addLabel}</span>
              </button>
            </div>
            <div className="customer-detail-footer">
              <span className="customer-detail-reassure"><ShieldCheck size={13} /> {footNote}</span>
              <button type="button" className="button-outline customer-detail-close" onClick={onClose}>Tutup</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

type SortOption = 'featured' | 'price-asc' | 'price-desc' | 'name-asc'

const sortOptions: { value: SortOption; label: string }[] = [
  { value: 'featured', label: 'Rekomendasi' },
  { value: 'price-asc', label: 'Harga terendah' },
  { value: 'price-desc', label: 'Harga tertinggi' },
  { value: 'name-asc', label: 'Nama A–Z' },
]

export function CatalogSortDropdown({ value, onChange }: {
  value: SortOption
  onChange: (value: SortOption) => void
}) {
  const [open, setOpen] = useState(false)
  const { isMounted, isVisible } = usePresence(open)
  const [activeIndex, setActiveIndex] = useState(() => Math.max(0, sortOptions.findIndex((item) => item.value === value)))
  const wrapRef = useRef<HTMLDivElement>(null)
  const current = sortOptions.find((item) => item.value === value) ?? sortOptions[0]

  useEffect(() => {
    if (!open) return
    setActiveIndex(Math.max(0, sortOptions.findIndex((item) => item.value === value)))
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
  }, [open, value])

  const selectOption = (next: SortOption) => {
    onChange(next)
    setOpen(false)
  }

  return (
    <div className="catalog-sort-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`catalog-sort-trigger ${open ? 'open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Urutkan produk"
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            if (!open) {
              setOpen(true)
            } else {
              setActiveIndex((idx) => (idx + 1) % sortOptions.length)
            }
          } else if (event.key === 'ArrowUp') {
            event.preventDefault()
            if (!open) {
              setOpen(true)
            } else {
              setActiveIndex((idx) => (idx - 1 + sortOptions.length) % sortOptions.length)
            }
          } else if (event.key === 'Enter' && open) {
            event.preventDefault()
            selectOption(sortOptions[activeIndex].value)
          }
        }}
      >
        <span className="catalog-sort-label">
          <ArrowUpDown size={14} />
          <span>{current.label}</span>
        </span>
        <ChevronDown size={14} className={`catalog-sort-chevron ${open ? 'open' : ''}`} />
      </button>
      {isMounted && (
        <ul
          className="catalog-sort-menu"
          role="listbox"
          aria-label="Pilihan urutan produk"
          data-state={isVisible ? 'open' : 'closed'}
          aria-hidden={!isVisible}
          inert={!isVisible}
        >
          {sortOptions.map((option, index) => {
            const selected = option.value === value
            const active = index === activeIndex
            return (
              <li key={option.value} role="none">
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`catalog-sort-option ${selected ? 'selected' : ''} ${active ? 'active' : ''}`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => selectOption(option.value)}
                >
                  <span>{option.label}</span>
                  {selected && <Check size={13} />}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}


type AdminPreviewStatus = 'all' | 'visible' | 'hidden' | 'empty'

export function AdminProductsPreviewPage({ products, loading, onReload }: {
  products: Product[]
  loading: boolean
  onReload: () => Promise<void>
}) {
  const [selectedCategory, setSelectedCategory] = useState('Semua')
  const [statusFilter, setStatusFilter] = useState<AdminPreviewStatus>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [sortBy, setSortBy] = useState<SortOption>('featured')
  const [inspected, setInspected] = useState<Product | null>(null)

  const counts = useMemo(() => ({
    all: products.length,
    visible: products.filter((item) => item.is_available).length,
    hidden: products.filter((item) => !item.is_available).length,
    empty: products.filter((item) => item.stock < 1).length,
  }), [products])

  const filtered = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    const list = products.filter((item) => {
      if (selectedCategory !== 'Semua' && item.category !== selectedCategory) return false
      if (statusFilter === 'visible' && !item.is_available) return false
      if (statusFilter === 'hidden' && item.is_available) return false
      if (statusFilter === 'empty' && item.stock >= 1) return false
      if (query && !item.name.toLowerCase().includes(query) && !item.category.toLowerCase().includes(query) && !(item.description ?? '').toLowerCase().includes(query)) {
        return false
      }
      return true
    })
    switch (sortBy) {
      case 'price-asc':
        return [...list].sort((a, b) => a.price - b.price)
      case 'price-desc':
        return [...list].sort((a, b) => b.price - a.price)
      case 'name-asc':
        return [...list].sort((a, b) => a.name.localeCompare(b.name, 'id'))
      default:
        return [...list].sort((a, b) => Number(b.is_featured) - Number(a.is_featured))
    }
  }, [products, selectedCategory, statusFilter, searchQuery, sortBy])

  const resetFilters = () => {
    setSelectedCategory('Semua')
    setStatusFilter('all')
    setSearchQuery('')
    setSortBy('featured')
  }

  return (
    <section className="admin-section admin-preview-page section-wrap">
      <div className="admin-preview-head">
        <div>
          <div className="eyebrow"><span /> TINJAU PRODUK</div>
          <h1>Pratinjau <em>katalog produk.</em></h1>
          <p>Halaman khusus admin untuk memeriksa foto, harga, deskripsi, stok, dan status tampil setiap produk tanpa fitur keranjang atau akun pelanggan.</p>
        </div>
        <div className="admin-preview-head-actions">
          <RefreshButton onClick={onReload} loading={loading} label="Refresh" />
        </div>
      </div>

      <div className="admin-preview-toolbar">
        <div className="admin-preview-statuses" role="tablist" aria-label="Filter status produk">
          <button type="button" className={statusFilter === 'all' ? 'admin-status-pill active' : 'admin-status-pill'} onClick={() => setStatusFilter('all')}>
            <span className="admin-status-label">Semua</span> <span className="admin-status-count">{counts.all}</span>
          </button>
          <button type="button" className={statusFilter === 'visible' ? 'admin-status-pill active' : 'admin-status-pill'} onClick={() => setStatusFilter('visible')}>
            <span className="admin-status-label">Tampil</span> <span className="admin-status-count">{counts.visible}</span>
          </button>
          <button type="button" className={statusFilter === 'hidden' ? 'admin-status-pill active' : 'admin-status-pill'} onClick={() => setStatusFilter('hidden')}>
            <span className="admin-status-label">Disembunyikan</span> <span className="admin-status-count">{counts.hidden}</span>
          </button>
          <button type="button" className={statusFilter === 'empty' ? 'admin-status-pill active' : 'admin-status-pill'} onClick={() => setStatusFilter('empty')}>
            <span className="admin-status-label">Stok habis</span> <span className="admin-status-count">{counts.empty}</span>
          </button>
        </div>
        <div className="catalog-controls">
          <div className="catalog-search">
            <Search size={16} />
            <input
              aria-label="Cari produk untuk ditinjau"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Cari produk..."
            />
            {searchQuery && (
              <button type="button" className="search-clear" onClick={() => setSearchQuery('')} aria-label="Hapus pencarian">
                <X size={13} />
              </button>
            )}
          </div>
          <CatalogSortDropdown value={sortBy} onChange={setSortBy} />
        </div>
      </div>

      <div className="category-row admin-preview-categories">
        {categories.map((category) => (
          <button
            key={category}
            type="button"
            onClick={() => setSelectedCategory(category)}
            className={selectedCategory === category ? 'category-chip selected' : 'category-chip'}
          >
            {category}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="loading-products"><LoaderCircle className="spin" size={22} /> Memuat daftar produk...</div>
      ) : filtered.length ? (
        <div className="product-grid admin-preview-grid">
          {filtered.map((product, index) => (
            <article className={`product-card admin-preview-card ${!product.is_available ? 'is-hidden-product' : ''}`} key={product.id} style={{ animationDelay: `${Math.min(index, 7) * 35}ms` }}>
              <div
                className="product-image-wrap"
                role="button"
                tabIndex={0}
                aria-label={`Tinjau ${product.name}`}
                onClick={() => setInspected(product)}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setInspected(product)
                  }
                }}
              >
                <ProductImage value={product.image_url} alt={product.name} loading="lazy" />
                <div className="admin-preview-badges">
                  {product.is_featured && <span className="product-tag"><Sparkles size={10} /> FAVORITE</span>}
                  <span className={`admin-vis-badge ${product.is_available ? 'visible' : 'hidden'}`}>
                    {product.is_available ? 'Tampil' : 'Disembunyikan'}
                  </span>
                </div>
                {product.stock < 1 && <span className="sold-overlay">Sold out</span>}
              </div>
              <div className="product-content">
                <div className="product-category">{product.category}</div>
                <div className="product-name-row">
                  <button type="button" className="product-title-button" onClick={() => setInspected(product)}>
                    <h3>{product.name}</h3>
                  </button>
                  <span className="product-price">{formatRupiah(product.price)}</span>
                </div>
                <p>{product.description || 'Belum ada deskripsi produk.'}</p>
                <div className="product-bottom">
                  <span>
                    <span className={`stock-dot ${product.stock < 1 ? 'empty' : ''}`} />
                    {product.stock > 0 ? `Stok · ${product.stock} pcs` : 'Stok habis'}
                  </span>
                  <button type="button" onClick={() => setInspected(product)}>
                    Tinjau detail <ArrowRight size={13} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-products">
          <div className="empty-icon"><CakeSlice size={24} /></div>
          <h3>{products.length ? 'Tidak ada produk yang cocok' : 'Belum ada produk'}</h3>
          <p>{products.length ? 'Coba ubah kata kunci, kategori, atau filter status.' : 'Tambahkan produk terlebih dahulu dari dashboard admin.'}</p>
          {products.length > 0 && <button type="button" className="button-outline empty-cta" onClick={resetFilters}>Reset filter</button>}
        </div>
      )}

      <div className="catalog-bottom">
        <span>Meninjau <strong>{filtered.length}</strong> dari {products.length} produk</span>
        <button type="button" onClick={resetFilters}>Tampilkan semua <ArrowRight size={14} /></button>
      </div>

      {inspected && <AdminProductReviewModal product={inspected} onClose={() => setInspected(null)} />}
    </section>
  )
}

export function AdminProductReviewModal({ product, onClose }: {
  product: Product
  onClose: () => void
}) {
  useScrollLock(true)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [onClose])

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="product-detail-modal admin-review-modal" data-lenis-prevent role="dialog" aria-modal="true" aria-label={`Tinjau ${product.name}`}>
        <div className="modal-title-row">
          <div>
            <span className="eyebrow-mini">TINJAUAN PRODUK · {product.category.toUpperCase()}</span>
            <h2>{product.name}</h2>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Tutup tinjauan produk"><X size={18} /></button>
        </div>
        <div className="product-detail-layout">
          <div className="product-detail-image">
            <ProductImage value={product.image_url} alt={product.name} />
            <div className="admin-preview-badges">
              {product.is_featured && <span className="product-tag"><Sparkles size={10} /> FAVORITE</span>}
              <span className={`admin-vis-badge ${product.is_available ? 'visible' : 'hidden'}`}>
                {product.is_available ? 'Tampil' : 'Disembunyikan'}
              </span>
            </div>
            {product.stock < 1 && <span className="sold-overlay">Sold out</span>}
          </div>
          <div className="product-detail-info">
            <strong className="product-detail-price">{formatRupiah(product.price)}</strong>
            <p className="product-detail-desc">{product.description || 'Belum ada deskripsi produk.'}</p>
            <div className="admin-review-specs">
              <div>
                <span>Status katalog</span>
                <strong>{product.is_available ? 'Tampil di katalog' : 'Disembunyikan'}</strong>
              </div>
              <div>
                <span>Stok tersedia</span>
                <strong>{product.stock > 0 ? `${product.stock} pcs` : 'Stok habis'}</strong>
              </div>
              <div>
                <span>Kategori</span>
                <strong>{product.category}</strong>
              </div>
              <div>
                <span>Label unggulan</span>
                <strong>{product.is_featured ? 'Favorit' : 'Reguler'}</strong>
              </div>
            </div>
            <div className="admin-review-footer">
              <span className="admin-review-note"><Package size={14} /> Mode baca-saja untuk pengecekan katalog.</span>
              <button type="button" className="button-outline" onClick={onClose}>Tutup</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

type MenuFilter = 'all' | 'featured' | 'ready'

export function MenuPage({ products, loading, onReload, onAdd, onInspect, onBackHome }: {
  products: Product[]
  loading: boolean
  onReload: () => Promise<void>
  onAdd: (product: Product) => void
  onInspect: (product: Product) => void
  onBackHome: () => void
}) {
  const [selectedCategory, setSelectedCategory] = useState('Semua')
  const [statusFilter, setStatusFilter] = useState<MenuFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [sortBy, setSortBy] = useState<SortOption>('featured')

  const availableProducts = useMemo(
    () => products.filter((item) => item.is_available),
    [products]
  )

  const counts = useMemo(() => ({
    all: availableProducts.length,
    featured: availableProducts.filter((item) => item.is_featured).length,
    ready: availableProducts.filter((item) => item.stock > 0).length,
  }), [availableProducts])

  const filtered = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    const list = availableProducts.filter((item) => {
      if (selectedCategory !== 'Semua' && item.category !== selectedCategory) return false
      if (statusFilter === 'featured' && !item.is_featured) return false
      if (statusFilter === 'ready' && item.stock < 1) return false
      if (
        query &&
        !item.name.toLowerCase().includes(query) &&
        !item.category.toLowerCase().includes(query) &&
        !(item.description ?? '').toLowerCase().includes(query)
      ) {
        return false
      }
      return true
    })
    switch (sortBy) {
      case 'price-asc':
        return [...list].sort((a, b) => a.price - b.price)
      case 'price-desc':
        return [...list].sort((a, b) => b.price - a.price)
      case 'name-asc':
        return [...list].sort((a, b) => a.name.localeCompare(b.name, 'id'))
      default:
        return [...list].sort((a, b) => Number(b.is_featured) - Number(a.is_featured))
    }
  }, [availableProducts, selectedCategory, statusFilter, searchQuery, sortBy])

  const resetFilters = () => {
    setSelectedCategory('Semua')
    setStatusFilter('all')
    setSearchQuery('')
    setSortBy('featured')
  }

  return (
    <section className="menu-page section-wrap">
      <div className="menu-page-head">
        <div>
          <div className="eyebrow"><span /> KOLEKSI LENGKAP</div>
          <h1>Semua <em>menu kami.</em></h1>
          <p>Pilih roti, pastry, donat, dessert, dan hampers segar favoritmu. Klik foto atau nama produk untuk melihat detail sebelum menambahkan ke keranjang.</p>
        </div>
        <div className="menu-page-head-actions">
          <RefreshButton onClick={onReload} loading={loading} label="Refresh" />
          <button type="button" className="button-outline" onClick={onBackHome}>
            <ArrowLeft size={15} /> Beranda
          </button>
        </div>
      </div>

      <div className="menu-page-toolbar">
        <div className="menu-page-filters" role="tablist" aria-label="Filter tampilan menu">
          <button type="button" className={statusFilter === 'all' ? 'menu-filter-pill active' : 'menu-filter-pill'} onClick={() => setStatusFilter('all')}>
            <span className="menu-filter-label">Semua</span> <span className="menu-filter-count">{counts.all}</span>
          </button>
          <button type="button" className={statusFilter === 'featured' ? 'menu-filter-pill active' : 'menu-filter-pill'} onClick={() => setStatusFilter('featured')}>
            <span className="menu-filter-label">Favorit</span> <span className="menu-filter-count">{counts.featured}</span>
          </button>
          <button type="button" className={statusFilter === 'ready' ? 'menu-filter-pill active' : 'menu-filter-pill'} onClick={() => setStatusFilter('ready')}>
            <span className="menu-filter-label">Tersedia</span> <span className="menu-filter-count">{counts.ready}</span>
          </button>
        </div>
        <div className="catalog-controls">
          <div className="catalog-search">
            <Search size={16} />
            <input
              aria-label="Cari menu"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Cari roti atau pastry..."
            />
            {searchQuery && (
              <button type="button" className="search-clear" onClick={() => setSearchQuery('')} aria-label="Hapus pencarian">
                <X size={13} />
              </button>
            )}
          </div>
          <CatalogSortDropdown value={sortBy} onChange={setSortBy} />
        </div>
      </div>

      <div className="category-row menu-page-categories">
        {categories.map((category) => (
          <button
            key={category}
            type="button"
            onClick={() => setSelectedCategory(category)}
            className={selectedCategory === category ? 'category-chip selected' : 'category-chip'}
          >
            {category}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="loading-products"><LoaderCircle className="spin" size={22} /> Menyiapkan semua menu...</div>
      ) : filtered.length ? (
        <div className="product-grid">
          {filtered.map((product, index) => (
            <ProductCard
              key={product.id}
              product={product}
              index={index}
              onAdd={onAdd}
              onInspect={onInspect}
            />
          ))}
        </div>
      ) : (
        <div className="empty-products">
          <div className="empty-icon"><CakeSlice size={24} /></div>
          <h3>{availableProducts.length ? 'Belum ada menu yang cocok' : 'Menu sedang disiapkan'}</h3>
          <p>{availableProducts.length ? 'Coba ubah kata kunci, kategori, atau filter tampilan.' : 'Pastikan Supabase lokal sudah berjalan dan data seed sudah dimasukkan.'}</p>
          {availableProducts.length > 0 && (
            <button type="button" className="button-outline empty-cta" onClick={resetFilters}>Reset filter</button>
          )}
        </div>
      )}

      <div className="catalog-bottom">
        <span>Menampilkan <strong>{filtered.length}</strong> dari {availableProducts.length} menu</span>
        <button type="button" onClick={resetFilters}>Tampilkan semua <ArrowRight size={14} /></button>
      </div>
    </section>
  )
}

