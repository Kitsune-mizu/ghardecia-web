import { createPortal } from 'react-dom'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useLenis } from 'lenis/react'
import {
  ArrowLeft, ArrowRight, ArrowUpRight, Banknote, CakeSlice,
  Check, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, Clock3,
  CreditCard, FileCheck2, Heart, Instagram, LoaderCircle, LockKeyhole,
  LogIn, LogOut, Menu, Minus, Package, Plus, Search, ShieldCheck, ShoppingBag,
  ArrowUp, ArrowUpDown, RefreshCw, ShoppingBasket, SlidersHorizontal, Sparkles, Star, Store, Trash2, Truck, UserRound,
  Copy, Eye, MapPin, Phone, ImagePlus, KeyRound, Download, X, Wheat, type LucideIcon,
} from 'lucide-react'
import { supabase, isSupabaseConfigured } from './lib/supabase'
import { addPngTextMetadata, compareImageQuality, createImageDifferenceViews, embedLsbMessage, extractLsbPayload, readPngTextMetadata, sha256Hex } from './lib/crypto-suite'
import { decryptEncryptedImage, encryptProtectedImage, fetchProtectedImage, listProtectedImages, productImageSource, storeEncryptedImage } from './lib/secure-media'
import { clearCryptoHistory, loadCryptoHistory, loadCryptoWorkflow, saveCryptoWorkflow } from './lib/crypto-history'
import type { CryptoHistoryEntry, CryptoWorkflowSnapshot } from './lib/crypto-history'
import type { ProtectedImageAsset } from './lib/secure-media'
import { formatDate, formatRupiah, shortOrderId } from './lib/format'
import type { CartLine, Order, OrderStatus, Product, Profile } from './types'

const categories = ['Semua', 'Roti', 'Pastry', 'Donat', 'Dessert', 'Hampers']
const deliveryFee = 10_000

type Page = 'shop' | 'login' | 'orders' | 'admin' | 'admin-products' | 'menu'
type ToastState = { message: string; tone: 'success' | 'error' | 'info' } | null

const CART_STORAGE_KEY = 'ghardecia_cart_v1'

const HASH_PAGES = ['menu', 'login', 'orders', 'admin', 'admin-products'] as const
type HashPage = (typeof HASH_PAGES)[number]

function readPageFromHash(): HashPage | null {
  if (typeof window === 'undefined') return null
  const matched = HASH_PAGES.find((item) => window.location.hash === `#/${item}`)
  return matched ?? null
}

function isHashPage(value: Page): value is HashPage {
  return (HASH_PAGES as readonly string[]).includes(value)
}

function App() {
  const [page, setPage] = useState<Page>(() => readPageFromHash() ?? 'shop')

  useEffect(() => {
    if (typeof window === 'undefined') return
    if (isHashPage(page)) {
      const targetHash = `#/${page}`
      if (window.location.hash !== targetHash) {
        window.history.pushState(null, '', `${window.location.pathname}${window.location.search}${targetHash}`)
      }
    } else if (readPageFromHash() !== null) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
    }
  }, [page])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const syncFromHash = () => {
      const hashPage = readPageFromHash()
      if (hashPage) {
        setPage(hashPage)
      } else {
        setPage((current) => (isHashPage(current) ? 'shop' : current))
      }
    }
    window.addEventListener('hashchange', syncFromHash)
    window.addEventListener('popstate', syncFromHash)
    return () => {
      window.removeEventListener('hashchange', syncFromHash)
      window.removeEventListener('popstate', syncFromHash)
    }
  }, [])
  const lenis = useLenis()
  const [sortBy, setSortBy] = useState<'featured' | 'price-asc' | 'price-desc' | 'name-asc'>('featured')
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)
  const [scrolled, setScrolled] = useState(false)
  const [showBackToTop, setShowBackToTop] = useState(false)
  const pendingScrollRef = useRef<string | null>(null)
  const prevPageRef = useRef<Page>('shop')
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [products, setProducts] = useState<Product[]>([])
  const [productsLoading, setProductsLoading] = useState(true)
  const [cart, setCart] = useState<CartLine[]>(() => {
    if (typeof window === 'undefined') return []
    try {
      const raw = window.localStorage.getItem(CART_STORAGE_KEY)
      if (!raw) return []
      const parsed: unknown = JSON.parse(raw)
      if (!Array.isArray(parsed)) return []
      return parsed
        .filter((line): line is CartLine => {
          if (!line || typeof line !== 'object') return false
          const candidate = line as { product?: unknown; quantity?: unknown }
          if (!candidate.product || typeof candidate.product !== 'object') return false
          const prod = candidate.product as { id?: unknown; price?: unknown }
          return (
            (typeof prod.id === 'string' || typeof prod.id === 'number') &&
            typeof prod.price === 'number' &&
            Number.isFinite(prod.price) &&
            typeof candidate.quantity === 'number' &&
            Number.isFinite(candidate.quantity) &&
            candidate.quantity > 0
          )
        })
        .map((line) => ({
          ...line,
          quantity: Math.floor(line.quantity),
        }))
    } catch {
      return []
    }
  })

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      if (cart.length > 0) {
        window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart))
      } else {
        window.localStorage.removeItem(CART_STORAGE_KEY)
      }
    } catch {
      // Abaikan jika penyimpanan browser penuh atau dibatasi
    }
  }, [cart])
  const [cartOpen, setCartOpen] = useState(false)
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [toast, setToast] = useState<ToastState>(null)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('Semua')
  const [pending, setPending] = useState(false)

  const notify = useCallback((message: string, tone: NonNullable<ToastState>['tone'] = 'success') => {
    setToast({ message, tone })
    window.setTimeout(() => setToast(null), 3400)
  }, [])

  const loadProfile = useCallback(async (userId: string) => {
    const { data, error } = await supabase.from('profiles').select('id, full_name, role').eq('id', userId).single()
    if (!error && data) setProfile(data as Profile)
    else setProfile(null)
  }, [])

  const loadProducts = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setProductsLoading(false)
      return
    }
    setProductsLoading(true)
    const { data, error } = await supabase.from('products').select('*').order('is_featured', { ascending: false }).order('name')
    if (error) notify(`Gagal memuat produk: ${error.message}`, 'error')
    else setProducts((data ?? []) as Product[])
    setProductsLoading(false)
  }, [notify])

  useEffect(() => {
    let alive = true
    const init = async () => {
      const { data } = await supabase.auth.getSession()
      if (!alive) return
      setSession(data.session)
      if (data.session?.user) await loadProfile(data.session.user.id)
      if (alive) setAuthReady(true)
    }
    void init()
    const { data: authListener } = supabase.auth.onAuthStateChange((_event: string, nextSession: Session | null) => {
      setSession(nextSession)
      if (!nextSession) setProfile(null)
      else {
        const nextUserId = nextSession.user.id
        window.setTimeout(() => void loadProfile(nextUserId), 0)
      }
    })
    return () => {
      alive = false
      authListener.subscription.unsubscribe()
    }
  }, [loadProfile])

  useEffect(() => { void loadProducts() }, [loadProducts])

  useEffect(() => {
    if (!authReady) return
    if (page === 'admin' && profile?.role !== 'admin') setPage('shop')
    if (page === 'orders' && !session) setPage('login')

  }, [authReady, page, profile, session])

  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0)
  const cartSubtotal = cart.reduce((sum, line) => sum + line.product.price * line.quantity, 0)
  const filteredProducts = useMemo(() => products.filter((product) => {
    const matchesCategory = selectedCategory === 'Semua' || product.category === selectedCategory
    const query = searchQuery.trim().toLowerCase()
    const matchesSearch = !query || `${product.name} ${product.description} ${product.category}`.toLowerCase().includes(query)
    return product.is_available && matchesCategory && matchesSearch
  }), [products, selectedCategory, searchQuery])

  const addToCart = (product: Product) => {
    if (product.stock < 1) return notify('Maaf, stok produk sedang habis.', 'error')
    setCart((current) => {
      const existing = current.find((line) => line.product.id === product.id)
      if (existing) {
        if (existing.quantity >= product.stock) {
          notify(`Stok ${product.name} hanya tersisa ${product.stock}.`, 'info')
          return current
        }
        return current.map((line) => line.product.id === product.id ? { ...line, quantity: line.quantity + 1 } : line)
      }
      return [...current, { product, quantity: 1 }]
    })
    notify(`${product.name} ditambahkan ke keranjang.`)
  }

  const updateCartQuantity = (productId: string, quantity: number) => {
    setCart((current) => quantity <= 0
      ? current.filter((line) => line.product.id !== productId)
      : current.map((line) => line.product.id === productId ? { ...line, quantity: Math.min(quantity, line.product.stock) } : line))
  }

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    setProfile(null)
    setPage('shop')
    setCart([])
    notify('Berhasil keluar dari akun.', 'info')
  }

  const goToLogin = () => { setMobileMenuOpen(false); setPage('login') }
  const goHome = () => { setMobileMenuOpen(false); setPage('shop') }

  const placeOrder = async (details: {
    customerName: string; phone: string; address: string; notes: string; paymentMethod: 'transfer' | 'cod'
  }) => {
    if (!session?.user) {
      setCheckoutOpen(false)
      setPage('login')
      notify('Login terlebih dahulu untuk menyelesaikan pesanan.', 'info')
      return
    }
    setPending(true)
    const { data, error } = await supabase.rpc('create_order', {
      p_customer_name: details.customerName,
      p_phone: details.phone,
      p_delivery_address: details.address,
      p_notes: details.notes,
      p_payment_method: details.paymentMethod,
      p_items: cart.map((line) => ({ product_id: line.product.id, quantity: line.quantity })),
    })
    setPending(false)
    if (error) {
      notify(error.message, 'error')
      return
    }
    setCart([])
    setCheckoutOpen(false)
    setCartOpen(false)
    await loadProducts()
    notify(`Pesanan ${shortOrderId(String(data))} berhasil dibuat!`)
    setPage('orders')
  }

  const scrollToTop = useCallback(() => {
    if (lenis) {
      lenis.scrollTo(0, { duration: 0.7 })
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }, [lenis])

  const scrollToSection = useCallback((id: string) => {
    const target = document.getElementById(id)
    if (!target) return
    if (lenis) {
      lenis.scrollTo(target, { offset: -76, duration: 0.85 })
    } else {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [lenis])

  const navigateToSection = useCallback((id: string) => {
    setMobileMenuOpen(false)
    if (page !== 'shop') {
      pendingScrollRef.current = id
      setPage('shop')
      return
    }
    scrollToSection(id)
  }, [page, scrollToSection])

  const addQuantityToCart = useCallback((product: Product, quantity: number) => {
    const qty = Math.max(1, Math.floor(quantity))
    if (product.stock < 1) return
    setCart((current) => {
      const existing = current.find((line) => line.product.id === product.id)
      const currentQty = existing?.quantity ?? 0
      const nextQty = Math.min(product.stock, currentQty + qty)
      if (nextQty === currentQty) return current
      if (existing) {
        return current.map((line) => line.product.id === product.id ? { ...line, quantity: nextQty } : line)
      }
      return [...current, { product, quantity: nextQty }]
    })
    notify(`${product.name} (${qty}×) ditambahkan ke keranjang.`)
  }, [notify])

  const sortedProducts = useMemo(() => {
    const list = [...filteredProducts]
    switch (sortBy) {
      case 'price-asc':
        return list.sort((a, b) => a.price - b.price)
      case 'price-desc':
        return list.sort((a, b) => b.price - a.price)
      case 'name-asc':
        return list.sort((a, b) => a.name.localeCompare(b.name, 'id'))
      default:
        return list.sort((a, b) => Number(b.is_featured) - Number(a.is_featured))
    }
  }, [filteredProducts, sortBy])

  useEffect(() => {
    const handleScroll = () => {
      const y = window.scrollY
      setScrolled(y > 18)
      setShowBackToTop(y > 420)
    }
    handleScroll()
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  useEffect(() => {
    const changed = prevPageRef.current !== page
    prevPageRef.current = page
    setMobileMenuOpen(false)
    if (page === 'shop' && pendingScrollRef.current) {
      const sectionId = pendingScrollRef.current
      pendingScrollRef.current = null
      const timer = window.setTimeout(() => scrollToSection(sectionId), 80)
      return () => window.clearTimeout(timer)
    }
    if (changed) {
      if (lenis) {
        lenis.scrollTo(0, { duration: 0.35 })
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' })
      }
    }
  }, [page, lenis, scrollToSection])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (selectedProduct) {
        setSelectedProduct(null)
      } else if (cartOpen) {
        setCartOpen(false)
      } else if (checkoutOpen && !pending) {
        setCheckoutOpen(false)
      } else if (mobileMenuOpen) {
        setMobileMenuOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [selectedProduct, cartOpen, checkoutOpen, pending, mobileMenuOpen])

  useEffect(() => {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('.reveal'))
    if (!nodes.length) return
    const revealVisibleNow = () => {
      nodes.forEach((node) => {
        if (node.getBoundingClientRect().top <= window.innerHeight * 0.96) {
          node.classList.add('is-visible')
        }
      })
    }
    if (!('IntersectionObserver' in window)) {
      nodes.forEach((node) => node.classList.add('is-visible'))
      return
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible')
          observer.unobserve(entry.target)
        }
      })
    }, { threshold: 0.06, rootMargin: '0px 0px -24px 0px' })
    nodes.forEach((node) => observer.observe(node))
    const rafId = window.requestAnimationFrame(revealVisibleNow)
    return () => {
      window.cancelAnimationFrame(rafId)
      observer.disconnect()
    }
  }, [page])

  const resetCatalogFilters = () => {
    setSelectedCategory('Semua')
    setSearchQuery('')
    setSortBy('featured')
  }

  const goToMenu = useCallback(() => {
    setMobileMenuOpen(false)
    if (page === 'menu') {
      scrollToTop()
      return
    }
    setPage('menu')
  }, [page, scrollToTop])

  const isAdmin = profile?.role === 'admin'
  const isAdminWorkspace = page === 'admin' && isAdmin
  const isAdminPreview = page === 'admin-products' && isAdmin
  const isAdminShell = isAdminWorkspace || isAdminPreview
  const isLoginView = page === 'login' && !isAdmin
  const hideSiteChrome = isAdminShell || isLoginView

  useEffect(() => {
    if (!isLoginView) return
    setCartOpen(false)
    setCheckoutOpen(false)
    setSelectedProduct(null)
    setMobileMenuOpen(false)
  }, [isLoginView])

  useEffect(() => {
    if (!authReady) return
    if (isAdmin && (page === 'shop' || page === 'menu' || page === 'orders' || page === 'login')) {
      setCartOpen(false)
      setCheckoutOpen(false)
      setSelectedProduct(null)
      setMobileMenuOpen(false)
      setPage('admin')
      return
    }
    if (!isAdmin && (page === 'admin' || page === 'admin-products')) {
      setPage('shop')
    }
  }, [authReady, isAdmin, page])

  return (
    <div className={`app-shell ${isAdminShell ? 'app-shell-admin' : ''} ${isLoginView ? 'app-shell-login' : ''}`}>
      {!hideSiteChrome && (
        <div className="announcement"><Sparkles size={13} /> Freshly baked every day <span className="announcement-dot">·</span> Made with love in Banjaran</div>
      )}
      {isAdminShell ? (
        <AdminTopbar
          profile={profile}
          onSignOut={handleSignOut}
          onStorefront={() => setPage('admin-products')}
          onAdmin={() => setPage('admin')}
          isPreview={isAdminPreview}
        />
      ) : !isLoginView ? (
      <header className={`site-header ${scrolled ? 'scrolled' : ''}`}>
        <div className="header-inner">
          <button className="brand" onClick={() => { goHome(); if (page === 'shop') scrollToTop() }} aria-label="Ghardecia Bakery beranda">
            <span className="brand-mark"><Wheat size={19} strokeWidth={1.6} /></span>
            <span className="brand-word"><strong>ghardecia</strong><small>BAKERY & PASTRY</small></span>
          </button>
          <nav className={`main-nav ${mobileMenuOpen ? 'open' : ''}`} aria-label="Navigasi utama">
            <button className={page === 'shop' ? 'nav-link active' : 'nav-link'} onClick={() => { goHome(); if (page === 'shop') scrollToTop() }}>Beranda</button>
            <button className="nav-link" onClick={() => navigateToSection('catalog')}>Menu Kami</button>
            <button className={page === 'menu' ? 'nav-link active' : 'nav-link'} onClick={goToMenu}>Semua Menu</button>
            <button className="nav-link" onClick={() => navigateToSection('story')}>Cerita Kami</button>
            {session && !isAdmin && <button className={page === 'orders' ? 'nav-link active' : 'nav-link'} onClick={() => { setPage('orders'); setMobileMenuOpen(false) }}>Pesanan Saya</button>}
            {profile?.role === 'admin' && <button className={page === 'admin' ? 'nav-link active' : 'nav-link'} onClick={() => { setPage('admin'); setMobileMenuOpen(false) }}>Admin</button>}
            {session ? (
              <button className="nav-link mobile-only-action" onClick={() => { setMobileMenuOpen(false); void handleSignOut() }}><LogOut size={15} /> Keluar</button>
            ) : (
              <button className="nav-link mobile-only-action" onClick={goToLogin}><UserRound size={15} /> Masuk</button>
            )}
          </nav>
          <div className="header-actions">
            <button className="icon-button cart-trigger" onClick={() => setCartOpen(true)} aria-label="Buka keranjang">
              <ShoppingBag size={18} />{cartCount > 0 && <span className="cart-count">{cartCount}</span>}
            </button>
            {session ? (
              <div className="account-action">
                <button className="account-pill" onClick={() => profile?.role === 'admin' ? setPage('admin') : setPage('orders')}>
                  <span className="avatar"><UserRound size={14} /></span><span className="account-name">{profile?.full_name?.split(' ')[0] ?? 'Akun'}</span>
                </button>
                <button className="icon-button signout-button" title="Keluar" aria-label="Keluar" onClick={handleSignOut}><LogOut size={16} /></button>
              </div>
            ) : <button className="login-button" onClick={goToLogin}><UserRound size={15} /> Masuk</button>}
            <button className="mobile-menu-button" onClick={() => setMobileMenuOpen((open) => !open)} aria-label={mobileMenuOpen ? 'Tutup menu' : 'Buka menu'} aria-expanded={mobileMenuOpen}>{mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}</button>
          </div>
        </div>
      </header>
      ) : null}
      {!hideSiteChrome && mobileMenuOpen && <div className="nav-backdrop" onClick={() => setMobileMenuOpen(false)} aria-hidden="true" />}
      {!isSupabaseConfigured && (
        <div className="setup-banner"><CircleHelp size={16} /> Supabase belum terhubung. Salin <code>.env.example</code> menjadi <code>.env</code> dan isi local anon key sebelum menjalankan fitur database.</div>
      )}

      <main>
        {page === 'shop' && !isAdmin && (
          <>
            <section className="hero-section">
              <div className="hero-copy">
                <div className="eyebrow"><span /> THE LITTLE JOY IN EVERY BITE</div>
                <h1>Hangat dari oven,<br /><em>dekat di hati.</em></h1>
                <p>Roti dan pastry pilihan yang dibuat dengan sepenuh hati. Temukan rasa favoritmu, dan jadikan hari terasa lebih istimewa.</p>
                <div className="hero-actions">
                  <button className="button-primary" onClick={() => navigateToSection('catalog')}>Jelajahi Menu <ArrowRight size={16} /></button>
                  <span className="hero-note"><span className="hero-note-icon"><Heart size={13} fill="currentColor" /></span> Freshly baked with love</span>
                </div>
                <div className="hero-trust"><div className="trust-avatars"><span>G</span><span>B</span><span>♡</span></div><div><strong>Small batch, big love</strong><small>Dibuat segar untuk setiap momen</small></div></div>
              </div>
              <div className="hero-visual">
                <div className="hero-image-wrap"><img src="https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=1200&q=90" alt="Aneka roti segar dari oven" /></div>
                <div className="hero-sticker"><span>BAKED</span><strong>with</strong><span>♡ LOVE ♡</span></div>
                <div className="hero-float-card"><span className="float-card-icon"><Star size={14} fill="currentColor" /></span><div><strong>Freshly made</strong><small>Setiap hari untukmu</small></div></div>
                <span className="hero-spark hero-spark-one">✳</span><span className="hero-spark hero-spark-two">✳</span>
              </div>
            </section>

            <section className="value-strip reveal">
              <ValueItem icon={Wheat} title="Bahan pilihan" description="Kualitas jadi prioritas" />
              <ValueItem icon={Clock3} title="Fresh setiap hari" description="Dipanggang dengan cinta" />
              <ValueItem icon={Heart} title="Dibuat sepenuh hati" description="Untuk momen terbaikmu" />
              <ValueItem icon={Truck} title="Siap diantar" description="Praktis sampai rumah" />
            </section>

            <section className="catalog-section section-wrap" id="catalog">
              <div className="section-heading reveal">
                <div><div className="eyebrow"><span /> SOMETHING DELICIOUS</div><h2>Temukan <em>favoritmu.</em></h2><p>Setiap gigitan punya cerita. Pilih yang paling kamu suka.</p></div>
                <div className="catalog-controls">
                  <div className="catalog-search">
                    <Search size={16} />
                    <input aria-label="Cari produk" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Cari roti favorit..." />
                    {searchQuery && (
                      <button type="button" className="search-clear" onClick={() => setSearchQuery('')} aria-label="Hapus pencarian">
                        <X size={13} />
                      </button>
                    )}
                  </div>
                  <CatalogSortDropdown value={sortBy} onChange={setSortBy} />
                </div>
              </div>
              <div className="category-row">
                {categories.map((category) => <button key={category} onClick={() => setSelectedCategory(category)} className={selectedCategory === category ? 'category-chip selected' : 'category-chip'}>{category}</button>)}
              </div>
              {productsLoading ? <div className="loading-products"><LoaderCircle className="spin" size={22} /> Menyiapkan menu terbaik...</div> : sortedProducts.length ? (
                <div className="product-grid">
                  {sortedProducts.map((product, index) => <ProductCard key={product.id} product={product} index={index} onAdd={addToCart} onInspect={setSelectedProduct} />)}
                </div>
              ) : (
                <div className="empty-products">
                  <div className="empty-icon"><CakeSlice size={24} /></div>
                  <h3>{products.length ? 'Belum ada produk yang cocok' : 'Menu sedang disiapkan'}</h3>
                  <p>{products.length ? 'Coba kata kunci atau kategori lain.' : 'Pastikan Supabase lokal sudah berjalan dan data seed sudah dimasukkan.'}</p>
                  {products.length > 0 && <button type="button" className="button-outline empty-cta" onClick={resetCatalogFilters}>Reset filter</button>}
                </div>
              )}
              <div className="catalog-bottom"><span>Menampilkan <strong>{sortedProducts.length}</strong> menu pilihan</span><button onClick={goToMenu}>Lihat semua menu <ArrowRight size={14} /></button></div>
            </section>

            <section className="story-section reveal" id="story">
              <div className="story-image"><img src="https://images.unsplash.com/photo-1555507036-ab1f4038808a?auto=format&fit=crop&w=1100&q=85" alt="Pastry yang baru dipanggang" /><span className="story-image-tag">A LITTLE HAPPINESS</span></div>
              <div className="story-copy"><div className="eyebrow"><span /> OUR LITTLE STORY</div><h2>Bukan sekadar roti,<br /><em>ini tentang rasa.</em></h2><p>Kami percaya hal sederhana bisa membawa kebahagiaan. Dari aroma roti yang baru matang hingga gigitan pertama yang lembut, setiap produk dibuat untuk menghadirkan momen kecil yang berarti.</p><div className="signature">Made with love <span>♡</span></div><button className="text-link" onClick={() => navigateToSection('catalog')}>Temukan menu kami <ArrowUpRight size={15} /></button></div>
            </section>

            <section className="quote-section reveal"><span className="quote-mark">“</span><p>Good things take time.<br /><em>Great bread takes love.</em></p><div className="quote-rule" /><span className="quote-caption">A LITTLE NOTE FROM GHARDECIA</span></section>
          </>
        )}

        {page === 'menu' && !isAdmin && (
          <MenuPage
            products={products}
            loading={productsLoading}
            onReload={loadProducts}
            onAdd={addToCart}
            onInspect={setSelectedProduct}
            onBackHome={goHome}
          />
        )}
        {isLoginView && (
          <div className="auth-standalone-shell">
            <div className="auth-standalone-bar">
              <div className="auth-standalone-brand" aria-label="Ghardecia Bakery & Pastry">
                <span className="brand-mark"><Wheat size={20} strokeWidth={1.6} /></span>
                <span className="brand-word"><strong>ghardecia</strong><small>BAKERY &amp; PASTRY</small></span>
              </div>
              <button
                type="button"
                className="auth-standalone-back"
                onClick={goHome}
                aria-label="Kembali ke beranda"
              >
                <ArrowLeft size={15} />
                <span>Kembali<span className="auth-back-ext"> ke beranda</span></span>
              </button>
            </div>
            <div className="auth-standalone-stage">
              <LoginPage onSuccess={(nextProfile) => { setProfile(nextProfile); setPage(nextProfile.role === 'admin' ? 'admin' : 'shop') }} notify={notify} />
            </div>
          </div>
        )}
        {page === 'orders' && session && !isAdmin && <OrdersPage notify={notify} userId={session.user.id} onExplore={() => navigateToSection('catalog')} />}
        {page === 'admin' && isAdmin && <AdminPage products={products} reloadProducts={loadProducts} notify={notify} />}
        {isAdminPreview && <AdminProductsPreviewPage products={products} loading={productsLoading} onReload={loadProducts} onBackToAdmin={() => setPage('admin')} />}
      </main>

      {!hideSiteChrome && (
      <footer className="site-footer">
        <div className="footer-main">
          <div className="footer-brand">
            <div className="brand"><span className="brand-mark"><Wheat size={19} /></span><span className="brand-word"><strong>ghardecia</strong><small>BAKERY & PASTRY</small></span></div>
            <p>A little happiness, freshly baked for you. Terima kasih sudah menjadi bagian dari cerita kami.</p>
            <a className="instagram-link" href="https://www.instagram.com/ghardeciabakery/" target="_blank" rel="noreferrer"><Instagram size={16} /> @ghardeciabakery</a>
          </div>
          <div className="footer-links">
            <strong>Explore</strong>
            <button onClick={() => { goHome(); if (page === 'shop') scrollToTop() }}>Beranda</button>
            <button onClick={() => navigateToSection('catalog')}>Menu Kami</button>
            <button onClick={() => navigateToSection('story')}>Cerita Kami</button>
            {session && !isAdmin ? <button onClick={() => setPage('orders')}>Pesanan Saya</button> : !session ? <button onClick={goToLogin}>Masuk</button> : null}
          </div>
          <div className="footer-contact">
            <strong>Say hello</strong>
            <p>Freshly baked, made with love.<br />Banjaran, Indonesia</p>
            <span>Mon — Sun · 08.00 — 17.00</span>
          </div>
          <div className="footer-note">Baked for your little moments <span>♡</span></div>
        </div>
        <div className="footer-bottom"><span>© {new Date().getFullYear()} Ghardecia Bakery. Made with love.</span><span>Freshly baked · Always delightful</span></div>
      </footer>
      )}

      {!hideSiteChrome && !mobileMenuOpen && (
        <button className={`back-to-top ${showBackToTop ? 'visible' : ''}`} onClick={scrollToTop} aria-label="Kembali ke atas" title="Kembali ke atas">
          <ArrowUp size={17} />
        </button>
      )}
      {!hideSiteChrome && selectedProduct && (
        <ProductDetailModal
          product={selectedProduct}
          inCartQty={cart.find((line) => line.product.id === selectedProduct.id)?.quantity ?? 0}
          onClose={() => setSelectedProduct(null)}
          onAddQuantity={(qty) => { addQuantityToCart(selectedProduct, qty); setSelectedProduct(null) }}
        />
      )}
      {!hideSiteChrome && cartOpen && <CartDrawer cart={cart} onClose={() => setCartOpen(false)} onChange={updateCartQuantity} onCheckout={() => { setCartOpen(false); setCheckoutOpen(true) }} onExplore={() => { setCartOpen(false); navigateToSection('catalog') }} />}
      {!hideSiteChrome && checkoutOpen && <CheckoutModal cart={cart} subtotal={cartSubtotal} fee={cartSubtotal >= 150000 ? 0 : deliveryFee} pending={pending} onClose={() => setCheckoutOpen(false)} onSubmit={placeOrder} />}
      {toast && <div className={`toast toast-${toast.tone}`}><span className="toast-icon">{toast.tone === 'success' ? <CheckCircle2 size={17} /> : toast.tone === 'error' ? <CircleHelp size={17} /> : <Sparkles size={17} />}</span>{toast.message}<button onClick={() => setToast(null)} aria-label="Tutup"><X size={15} /></button></div>}
      {!authReady && <div className="boot-overlay"><div className="boot-mark"><Wheat size={26} /></div><span>ghardecia</span><LoaderCircle size={19} className="spin" /></div>}
    </div>
  )
}


function AdminTopbar({ profile, onSignOut, onStorefront, onAdmin, isPreview }: {
  profile: Profile | null
  onSignOut: () => Promise<void>
  onStorefront: () => void
  onAdmin: () => void
  isPreview: boolean
}) {
  return (
    <header className="admin-topbar">
      <div className="admin-topbar-inner">
        <button type="button" className="admin-topbar-brand admin-topbar-brand-btn" onClick={onAdmin} aria-label="Kembali ke dashboard admin">
          <span className="brand-mark"><Wheat size={22} strokeWidth={1.6} /></span>
          <span className="brand-word"><strong>ghardecia</strong><small>BAKERY & PASTRY</small></span>
          <span className="admin-brand-divider" />
          <span className="admin-brand-context"><strong>ADMIN CONSOLE</strong><small>{isPreview ? 'Tinjau produk' : 'Store operations'}</small></span>
        </button>
        <div className="admin-topbar-actions">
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

function ValueItem({ icon: Icon, title, description }: { icon: LucideIcon; title: string; description: string }) {
  return <div className="value-item"><span className="value-icon"><Icon size={19} strokeWidth={1.7} /></span><div><strong>{title}</strong><small>{description}</small></div></div>
}

function ProductCard({ product, index, onAdd, onInspect }: { product: Product; index: number; onAdd: (product: Product) => void; onInspect: (product: Product) => void }) {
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
        <img src={productImageSource(product.image_url)} alt={product.name} loading="lazy" />
        {product.is_featured && <span className="product-tag"><Sparkles size={10} /> FAVORITE</span>}
        {product.stock < 1 && <span className="sold-overlay">Sold out</span>}
      </div>
      <div className="product-content"><div className="product-category">{product.category}</div><div className="product-name-row"><button type="button" className="product-title-button" onClick={() => onInspect(product)}><h3>{product.name}</h3></button><span className="product-price">{formatRupiah(product.price)}</span></div><p>{product.description}</p><div className="product-bottom"><span><span className="stock-dot" /> {product.stock > 0 ? `Ready · ${product.stock} left` : 'Out of stock'}</span><button onClick={() => onAdd(product)} disabled={product.stock < 1}>Add to bag <ArrowUpRight size={13} /></button></div></div>
    </article>
  )
}

function LoginPage({ onSuccess, notify }: { onSuccess: (profile: Profile) => void; notify: (message: string, tone?: NonNullable<ToastState>['tone']) => void }) {
  const [email, setEmail] = useState('customer@ghardecia.test')
  const [password, setPassword] = useState('BakeryUser!2026')
  const [submitting, setSubmitting] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showDemo, setShowDemo] = useState(true)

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

  return <section className="auth-section"><div className="auth-art"><div className="auth-art-image"><img src="https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=1200&q=90" alt="Freshly baked bread" /></div><div className="auth-art-caption"><span>GHARDECIA BAKERY</span><h2>A little joy<br /><em>in every bite.</em></h2></div><div className="auth-quote">“Made with love, shared with joy.”</div></div><div className="auth-form-wrap"><div className="auth-form-inner"><div className="eyebrow"><span /> WELCOME BACK</div><h1>Senang melihatmu <em>lagi.</em></h1><p className="auth-subtitle">Masuk ke akunmu untuk melanjutkan pesanan favorit.</p><form onSubmit={submit} className="auth-form"><label>Email address</label><div className="input-with-icon"><UserRound size={17} /><input type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="nama@email.com" required /></div><label>Password</label><div className="input-with-icon"><LockKeyhole size={17} /><input type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Masukkan password" required /><button type="button" onClick={() => setShowPassword((value) => !value)}>{showPassword ? 'Hide' : 'Show'}</button></div><button className="button-primary auth-submit" type="submit" disabled={submitting || !isSupabaseConfigured}>{submitting ? <LoaderCircle className="spin" size={17} /> : <LogIn size={17} />} Masuk ke akun <ArrowRight size={16} /></button></form><button className="demo-toggle" onClick={() => setShowDemo((value) => !value)}><CircleHelp size={15} /> Akun demo untuk pengujian <ChevronDown className={showDemo ? 'rotate' : ''} size={15} /></button>{showDemo && <div className="demo-accounts"><button onClick={() => { setEmail('customer@ghardecia.test'); setPassword('BakeryUser!2026') }}><span className="demo-account-icon"><UserRound size={16} /></span><span><strong>Customer</strong><small>customer@ghardecia.test</small></span><ArrowUpRight size={15} /></button><button onClick={() => { setEmail('admin@ghardecia.test'); setPassword('BakeryAdmin!2026') }}><span className="demo-account-icon admin"><ShieldCheck size={16} /></span><span><strong>Administrator</strong><small>admin@ghardecia.test</small></span><ArrowUpRight size={15} /></button><small>Password demo tersedia di README proyek.</small></div>}<div className="auth-footnote"><ShieldCheck size={15} /> Login menggunakan Supabase Auth lokal</div></div></div></section>
}

function CartDrawer({ cart, onClose, onChange, onCheckout, onExplore }: { cart: CartLine[]; onClose: () => void; onChange: (id: string, quantity: number) => void; onCheckout: () => void; onExplore: () => void }) {
  useScrollLock(true)
  const subtotal = cart.reduce((sum, line) => sum + line.product.price * line.quantity, 0)
  const fee = subtotal >= 150000 ? 0 : subtotal > 0 ? deliveryFee : 0
  const remainingForFree = Math.max(0, 150000 - subtotal)
  const freeProgress = Math.min(100, Math.round((subtotal / 150000) * 100))
  return (
    <div className="modal-backdrop drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <aside className="cart-drawer" role="dialog" aria-modal="true" aria-label="Keranjang belanja">
        <div className="drawer-head">
          <div><span className="eyebrow-mini">YOUR LITTLE TREATS</span><h2>Shopping bag <span>({cart.reduce((sum, line) => sum + line.quantity, 0)})</span></h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Tutup keranjang"><X size={18} /></button>
        </div>
        {cart.length ? (
          <>
            <div className="drawer-items" data-lenis-prevent>
              {cart.map((line) => (
                <div className="drawer-item" key={line.product.id}>
                  <img src={productImageSource(line.product.image_url)} alt={line.product.name} />
                  <div className="drawer-item-info">
                    <strong>{line.product.name}</strong>
                    <small>{formatRupiah(line.product.price)}</small>
                    <div className="qty-control">
                      <button onClick={() => onChange(line.product.id, line.quantity - 1)} aria-label={`Kurangi ${line.product.name}`}><Minus size={12} /></button>
                      <span>{line.quantity}</span>
                      <button onClick={() => onChange(line.product.id, line.quantity + 1)} disabled={line.quantity >= line.product.stock} aria-label={`Tambah ${line.product.name}`}><Plus size={12} /></button>
                    </div>
                  </div>
                  <div className="drawer-item-total">
                    {formatRupiah(line.product.price * line.quantity)}
                    <button onClick={() => onChange(line.product.id, 0)} aria-label={`Hapus ${line.product.name}`}><Trash2 size={14} /></button>
                  </div>
                </div>
              ))}
            </div>
            <div className="drawer-summary">
              <div className="shipping-progress-wrap">
                <p><Truck size={14} /> {remainingForFree > 0 ? <>Belanja {formatRupiah(remainingForFree)} lagi untuk gratis ongkir.</> : <>Selamat, pesananmu mendapat gratis ongkir!</>}</p>
                <div className="shipping-progress"><span style={{ width: `${freeProgress}%` }} /></div>
              </div>
              <div><span>Subtotal</span><strong>{formatRupiah(subtotal)}</strong></div>
              <div><span>Delivery</span><strong>{fee ? formatRupiah(fee) : 'FREE'}</strong></div>
              <div className="drawer-total"><span>Total</span><strong>{formatRupiah(subtotal + fee)}</strong></div>
              <button className="button-primary checkout-button" onClick={onCheckout}>Lanjut checkout <ArrowRight size={16} /></button>
              <span className="secure-note"><LockKeyhole size={12} /> Secure checkout · Freshly packed for you</span>
            </div>
          </>
        ) : (
          <div className="cart-empty">
            <div className="empty-icon"><ShoppingBasket size={25} /></div>
            <h3>Your bag is feeling light.</h3>
            <p>Tambahkan sedikit kebahagiaan dari menu kami.</p>
            <button className="button-primary" onClick={onExplore}>Jelajahi menu <ArrowRight size={15} /></button>
          </div>
        )}
      </aside>
    </div>
  )
}

function CheckoutModal({ cart, subtotal, fee, pending, onClose, onSubmit }: { cart: CartLine[]; subtotal: number; fee: number; pending: boolean; onClose: () => void; onSubmit: (details: { customerName: string; phone: string; address: string; notes: string; paymentMethod: 'transfer' | 'cod' }) => void }) {
  const [customerName, setCustomerName] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [notes, setNotes] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<'transfer' | 'cod'>('transfer')
  useScrollLock(true)
  const submit = (event: FormEvent) => { event.preventDefault(); onSubmit({ customerName, phone, address, notes, paymentMethod }) }
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !pending) onClose() }}><div className="checkout-modal" data-lenis-prevent role="dialog" aria-modal="true" aria-label="Checkout pesanan"><div className="modal-title-row"><div><span className="eyebrow-mini">ONE LAST STEP</span><h2>Complete your order</h2></div><button className="icon-button" onClick={onClose} disabled={pending} aria-label="Tutup checkout"><X size={18} /></button></div><div className="checkout-layout"><form className="checkout-form" onSubmit={submit}><label>Nama penerima</label><input value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder="Nama lengkap" minLength={2} required /><label>Nomor WhatsApp</label><input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="08xxxxxxxxxx" minLength={8} required /><label>Alamat pengiriman</label><textarea value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Nama jalan, nomor rumah, kecamatan, kota..." minLength={8} rows={3} required /><label>Catatan (opsional)</label><textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Contoh: jangan terlalu manis, pagar warna putih..." rows={2} /><label>Metode pembayaran</label><div className="payment-options"><button type="button" className={paymentMethod === 'transfer' ? 'payment-option active' : 'payment-option'} onClick={() => setPaymentMethod('transfer')}><CreditCard size={17} /><span>Transfer bank<small>Konfirmasi manual</small></span>{paymentMethod === 'transfer' && <CheckCircle2 size={16} />}</button><button type="button" className={paymentMethod === 'cod' ? 'payment-option active' : 'payment-option'} onClick={() => setPaymentMethod('cod')}><Banknote size={17} /><span>Bayar di tempat<small>Cash on delivery</small></span>{paymentMethod === 'cod' && <CheckCircle2 size={16} />}</button></div><button className="button-primary place-order-button" type="submit" disabled={pending}>{pending ? <LoaderCircle className="spin" size={17} /> : <LockKeyhole size={16} />} Buat pesanan <ArrowRight size={16} /></button><span className="secure-note"><ShieldCheck size={13} /> Pesanan diverifikasi dengan SHA-256 integrity hash.</span></form><div className="checkout-summary"><h3>Order summary <span>{cart.length} items</span></h3>{cart.map((line) => <div className="checkout-product" key={line.product.id}><img src={productImageSource(line.product.image_url)} alt={line.product.name} /><div><strong>{line.product.name}</strong><small>{line.quantity} × {formatRupiah(line.product.price)}</small></div><b>{formatRupiah(line.quantity * line.product.price)}</b></div>)}<div className="summary-line"><span>Subtotal</span><b>{formatRupiah(subtotal)}</b></div><div className="summary-line"><span>Delivery</span><b>{fee === 0 ? 'FREE' : formatRupiah(fee)}</b></div><div className="summary-line summary-grand"><span>Total</span><b>{formatRupiah(subtotal + fee)}</b></div><div className="checkout-delivery-note"><Truck size={16} /> Free delivery for orders above Rp150.000</div></div></div></div></div>
}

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

async function copyOrderText(value: string) {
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

function CustomerOrderProgress({ status, detailed = false }: { status: OrderStatus; detailed?: boolean }) {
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

function CustomerOrderDetailModal({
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

function OrdersPage({ notify, userId, onExplore }: { notify: (message: string, tone?: NonNullable<ToastState>['tone']) => void; userId: string; onExplore?: () => void }) {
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
function StatusBadge({ status }: { status: OrderStatus }) {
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

function formatOrderDateTime(iso: string) {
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

function OrderStatusDropdown({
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

      {open && menuStyle && createPortal(
        <ul
          ref={menuRef}
          className="catalog-sort-menu order-status-menu"
          style={menuStyle}
          role="listbox"
          aria-label="Pilihan status pesanan"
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

function OrderDetailModal({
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
function AdminPage({ products, reloadProducts, notify }: { products: Product[]; reloadProducts: () => Promise<void>; notify: (message: string, tone?: NonNullable<ToastState>['tone']) => void }) {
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
  const [orders, setOrders] = useState<Order[]>([])
  const [ordersLoading, setOrdersLoading] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [verified, setVerified] = useState<Record<string, boolean>>({})
  const [verifyBusy, setVerifyBusy] = useState<string | null>(null)
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null)
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null)

  const loadOrders = useCallback(async () => {
    setOrdersLoading(true)
    const { data, error } = await supabase.from('orders').select('*, order_items(*)').order('created_at', { ascending: false }).limit(100)
    if (error) notify(error.message, 'error')
    setOrders((data ?? []) as Order[])
    setOrdersLoading(false)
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

  const deleteProduct = async (product: Product) => {
    if (!window.confirm(`Hapus produk “${product.name}”?`)) return
    const { error } = await supabase.from('products').delete().eq('id', product.id)
    if (error) notify(error.message, 'error')
    else { notify('Produk berhasil dihapus.'); await reloadProducts() }
  }

  const updateStatus = async (orderId: string, status: OrderStatus) => {
    setStatusBusyId(orderId)
    const { error } = await supabase.from('orders').update({ status, updated_at: new Date().toISOString() }).eq('id', orderId)
    setStatusBusyId(null)
    if (error) notify(error.message, 'error')
    else { notify('Status pesanan diperbarui.'); await loadOrders() }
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
  const navItems: { key: typeof tab; label: string; icon: LucideIcon }[] = [
    { key: 'overview', label: 'Overview', icon: SlidersHorizontal },
    { key: 'products', label: 'Produk', icon: CakeSlice },
    { key: 'orders', label: 'Pesanan', icon: ShoppingBag },
    { key: 'crypto', label: 'Crypto Lab', icon: ShieldCheck },
  ]

  return <section className="admin-section section-wrap"><div className="admin-layout"><aside className="admin-sidebar" data-lenis-prevent><div className="admin-side-label">WORKSPACE</div>{navItems.map(({ key, label, icon: Icon }) => <button key={key} className={tab === key ? 'admin-nav active' : 'admin-nav'} onClick={() => setTab(key)}><Icon size={17} />{label}{key === 'orders' && activeOrders > 0 && <span className="admin-nav-count">{activeOrders}</span>}</button>)}<div className="admin-side-bottom"><div className="admin-side-avatar"><ShieldCheck size={17} /></div><div><strong>Ghardecia Admin</strong><small>Administrator</small></div></div></aside><div className="admin-content">
    {tab === 'overview' && <div className="admin-pane"><div className="admin-pane-title"><div><span className="eyebrow-mini">GOOD DAY, ADMIN</span><h2>Store overview</h2><p>Ringkasan performa toko saat ini.</p></div><RefreshButton onClick={() => { void reloadProducts(); void loadOrders() }} loading={ordersLoading} label="Refresh data" /></div><div className="stats-grid"><StatCard icon={ShoppingBag} label="Total pesanan" value={String(orders.length)} note="Semua transaksi" /><StatCard icon={Clock3} label="Perlu diproses" value={String(activeOrders)} note="Pesanan aktif" /><StatCard icon={CakeSlice} label="Produk aktif" value={String(products.filter((product) => product.is_available).length)} note="Di katalog" /><StatCard icon={Banknote} label="Total nilai pesanan" value={formatRupiah(totalRevenue)} note="Tidak termasuk pembatalan" /></div><div className="admin-lower-grid"><div className="admin-panel-card"><div className="panel-card-head"><div><h3>Pesanan terbaru</h3><p>Aktivitas transaksi terakhir</p></div><button className="text-link small" onClick={() => setTab('orders')}>Lihat semua <ArrowRight size={14} /></button></div>{orders.slice(0, 5).map((order) => <div className="mini-order-row" key={order.id}><div className="mini-order-icon"><ShoppingBag size={16} /></div><div className="mini-order-info"><strong>{shortOrderId(order.id)}</strong><small>{order.customer_name} · {formatDate(order.created_at)}</small></div><div className="mini-order-right"><strong>{formatRupiah(order.total)}</strong><StatusBadge status={order.status} /></div></div>)}{!orders.length && <div className="compact-empty">Belum ada pesanan masuk.</div>}</div><div className="admin-panel-card admin-shortcut-card"><div className="panel-card-head"><div><h3>Quick actions</h3><p>Akses cepat untuk operasional</p></div><Sparkles size={18} /></div><button onClick={() => { setEditing(null); setCreateOpen(true) }}><span><Plus size={16} /></span><div><strong>Tambah produk</strong><small>Masukkan menu baru ke katalog</small></div><ChevronRight size={17} /></button><button onClick={() => setTab('orders')}><span><Package size={16} /></span><div><strong>Kelola pesanan</strong><small>Perbarui status pesanan pelanggan</small></div><ChevronRight size={17} /></button><button onClick={() => setTab('crypto')}><span><ShieldCheck size={16} /></span><div><strong>Jalankan Crypto Lab</strong><small>Lindungi foto dengan AES dan steganografi</small></div><ChevronRight size={17} /></button></div></div></div>}
    {tab === 'products' && <div className="admin-pane"><div className="admin-pane-title"><div><span className="eyebrow-mini">YOUR PRODUCT COLLECTION</span><h2>Kelola produk</h2><p>Atur menu, harga, stok, dan visibilitas produk.</p></div><button className="button-primary" onClick={() => { setEditing(null); setCreateOpen(true) }}><Plus size={16} /> Tambah produk</button></div><div className="admin-product-list">{products.map((product) => <div className="admin-product-row" key={product.id}><img src={productImageSource(product.image_url)} alt={product.name} /><div className="admin-product-info"><strong>{product.name}</strong><small>{product.category} · {formatRupiah(product.price)}</small><span className={product.is_available ? 'availability available' : 'availability'}>{product.is_available ? '● Tampil di katalog' : '● Disembunyikan'} · Stok {product.stock}</span></div><div className="admin-product-actions"><button className="button-outline compact" onClick={() => { setEditing(product); setCreateOpen(true) }}>Edit</button><button className="icon-button danger-icon" onClick={() => void deleteProduct(product)} title="Hapus"><Trash2 size={16} /></button></div></div>)}</div></div>}
    {tab === 'orders' && <div className="admin-pane"><div className="admin-pane-title"><div><span className="eyebrow-mini">ORDER MANAGEMENT</span><h2>Kelola pesanan</h2><p>Konfirmasi pembayaran, ubah status, dan periksa detail pesanan.</p></div><RefreshButton onClick={loadOrders} loading={ordersLoading} label="Refresh" /></div>{ordersLoading ? <div className="page-loading"><LoaderCircle size={20} className="spin" /> Memuat...</div> : <div className="admin-orders-table"><div className="table-header"><span>ORDER / CUSTOMER</span><span>DATE</span><span>TOTAL</span><span>STATUS</span><span>ACTION</span></div>{orders.map((order) => {
      const verifyState = verified[order.id]
      const verifyClass = verifyState === true ? 'is-valid' : verifyState === false ? 'is-invalid' : ''
      const itemsSummary = order.order_items?.map((item) => `${item.quantity}${'\u00d7'} ${item.product_name}`).join(', ')
      return <div className="table-row" key={order.id}><div className="table-order-cell"><button type="button" className="table-order-id-btn" onClick={() => setSelectedOrder(order)} title="Lihat detail pesanan">{shortOrderId(order.id)}</button><small className="table-customer-meta"><strong>{order.customer_name}</strong> {'\u00b7'} {order.phone}</small>{itemsSummary && <small className="table-items-preview">{itemsSummary}</small>}<small className="table-payment-note">{order.payment_method === 'cod' ? 'COD' : 'Transfer bank'}{order.notes.trim() ? ` ${'\u00b7'} Ada catatan` : ''}</small></div><span className="table-date">{formatDate(order.created_at)}</span><strong className="table-total">{formatRupiah(order.total)}</strong><div className="table-status"><OrderStatusDropdown value={order.status} busy={statusBusyId === order.id} ariaLabel={`Ubah status pesanan ${shortOrderId(order.id)}`} onChange={(nextStatus) => void updateStatus(order.id, nextStatus)} /></div><div className="table-order-actions"><button type="button" className="order-action-btn" onClick={() => setSelectedOrder(order)}><Eye size={13} /><span>Detail</span></button><button type="button" className={`verify-mini ${verifyClass}`} onClick={() => void verifyOrder(order.id)} disabled={verifyBusy === order.id}>{verifyBusy === order.id ? <LoaderCircle size={13} className="spin" /> : verifyState === true ? <CheckCircle2 size={13} /> : <FileCheck2 size={13} />}<small>{verifyState === true ? 'Valid' : verifyState === false ? 'Tidak cocok' : 'Verify hash'}</small></button></div></div>
    })}{!orders.length && <div className="compact-empty">Belum ada pesanan untuk ditampilkan.</div>}</div>}</div>}
    {tab === 'crypto' && <CryptoLab />}
    </div></div>{createOpen && <ProductModal product={editing} saving={saving} onClose={() => { setCreateOpen(false); setEditing(null) }} onSave={saveProduct} />}{activeOrder && <OrderDetailModal order={activeOrder} statusBusy={statusBusyId === activeOrder.id} verifyBusy={verifyBusy === activeOrder.id} verifyResult={verified[activeOrder.id]} onStatusChange={(status) => void updateStatus(activeOrder.id, status)} onVerify={() => void verifyOrder(activeOrder.id)} onClose={() => setSelectedOrder(null)} notify={notify} />}</section>
}

function StatCard({ icon: Icon, label, value, note }: { icon: LucideIcon; label: string; value: string; note: string }) {
  return <div className="stat-card"><div className="stat-top"><span>{label}</span><Icon size={17} /></div><strong>{value}</strong><small>{note}</small></div>
}

// === GHARDECIA PRODUCT CATEGORY DROPDOWN V1 START ===
const productModalCategories = categories.filter((categoryItem) => categoryItem !== 'Semua')

function ProductCategoryDropdown({ id, value, onChange }: {
  id?: string
  value: string
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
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
      {open && (
        <ul className="catalog-sort-menu product-category-menu" role="listbox" aria-label="Pilih kategori produk" data-lenis-prevent>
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
function ProductModal({ product, saving, onClose, onSave }: { product: Product | null; saving: boolean; onClose: () => void; onSave: (form: { id?: string; name: string; category: string; description: string; price: number; stock: number; image_url: string; is_featured: boolean; is_available: boolean }) => void }) {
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
  const [imageError, setImageError] = useState('')

  useEffect(() => () => {
    Object.values(assetPreviews).forEach((url) => URL.revokeObjectURL(url))
  }, [assetPreviews])

  const openAssetPicker = async () => {
    setAssetPickerOpen(true)
    setAssetLoading(true)
    setAssetError('')
    try {
      const gallery = (await listProtectedImages()).slice(0, 12)
      setAssets(gallery)
      if (!Object.keys(assetPreviews).length && gallery.length) {
        const results = await Promise.all(gallery.map(async (asset) => {
          try { return [asset.id, await fetchProtectedImage(asset.id)] as const }
          catch { return [asset.id, ''] as const }
        }))
        setAssetPreviews(Object.fromEntries(results.filter(([, url]) => Boolean(url))))
      }
    } catch (cause) {
      setAssetError(cause instanceof Error ? cause.message : 'Gagal memuat foto dari Google Drive.')
    } finally { setAssetLoading(false) }
  }

  const chooseAsset = (asset: ProtectedImageAsset) => {
    setImageUrl('ghardecia-asset:' + asset.id)
    setAssetPreview(assetPreviews[asset.id] ?? '')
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
                      <strong>Galeri Drive {'\u00b7'} 12 foto terbaru</strong>
                      <button type="button" className="text-link small" onClick={() => setAssetPickerOpen(false)}>Tutup</button>
                    </div>
                    {assetLoading ? (
                      <span className="crypto-file-note"><LoaderCircle size={14} className="spin" /> Memuat gambar dan mendekripsi preview...</span>
                    ) : assets.length ? (
                      <div className="secure-picker-gallery">
                        {assets.map((asset) => (
                          <button type="button" className="secure-picker-card" key={asset.id} onClick={() => chooseAsset(asset)}>
                            <span className="secure-picker-image">
                              {assetPreviews[asset.id] ? <img src={assetPreviews[asset.id]} alt={asset.filename} /> : <LockKeyhole size={20} />}
                            </span>
                            <strong>{asset.filename}</strong>
                            <small>{(asset.byte_size / 1024).toFixed(1)} KB {'\u00b7'} AES-256-GCM</small>
                          </button>
                        ))}
                      </div>
                    ) : !assetError ? (
                      <p className="crypto-file-note">Belum ada aset Drive dari Crypto Lab. Buat dan simpan file terenkripsi terlebih dahulu.</p>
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
type CryptoTab = 'workflow' | 'inspect' | 'drive'

function createEmptyCryptoWorkflow(): CryptoWorkflowSnapshot {
  const now = new Date().toISOString()
  return {
    id: crypto.randomUUID(), createdAt: now, updatedAt: now, stage: 'embed',
    originalName: '', outputName: '',
    hiddenText: '© Ghardecia Bakery · Foto produk resmi',
    description: 'Foto produk asli milik Ghardecia Bakery. Tidak untuk digunakan ulang tanpa izin.',
    metadata: {
      title: 'Ghardecia Bakery · Product Image',
      author: 'Ghardecia Bakery',
      source: 'Ghardecia Bakery',
      copyright: '© Ghardecia Bakery',
    },
    originalBlob: null, stegoBlob: null, encryptedBlob: null, analysis: null, driveAsset: null,
  }
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

function CryptoLab() {
  const [activeTool, setActiveTool] = useState<CryptoTab>('workflow')
  const [workflow, setWorkflow] = useState<CryptoWorkflowSnapshot>(() => createEmptyCryptoWorkflow())
  const [history, setHistory] = useState<CryptoHistoryEntry[]>([])
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const originalPreview = useMemo(() => workflow.originalBlob ? URL.createObjectURL(workflow.originalBlob) : '', [workflow.originalBlob])
  const stegoPreview = useMemo(() => workflow.stegoBlob ? URL.createObjectURL(workflow.stegoBlob) : '', [workflow.stegoBlob])
  useEffect(() => () => { if (originalPreview) URL.revokeObjectURL(originalPreview) }, [originalPreview])
  useEffect(() => () => { if (stegoPreview) URL.revokeObjectURL(stegoPreview) }, [stegoPreview])

  useEffect(() => {
    let alive = true
    Promise.all([loadCryptoWorkflow(), loadCryptoHistory()])
      .then(([saved, entries]) => {
        if (!alive) return
        if (saved) setWorkflow(saved)
        setHistory(entries)
      })
      .catch((cause) => { if (alive) setError(cause instanceof Error ? cause.message : 'Riwayat lokal tidak dapat dibaca.') })
      .finally(() => { if (alive) setLoaded(true) })
    return () => { alive = false }
  }, [])

  const persist = async (next: CryptoWorkflowSnapshot) => {
    setWorkflow(next)
    try {
      await saveCryptoWorkflow(next)
      setHistory(await loadCryptoHistory())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Gagal menyimpan proses ke penyimpanan browser.')
    }
  }

  const updateWorkflow = (patch: Partial<CryptoWorkflowSnapshot>) => {
    void persist({ ...workflow, ...patch, updatedAt: new Date().toISOString() })
  }

  const chooseOriginal = (file: File | null) => {
    setError('')
    setNotice('')
    if (!file) return
    if (!file.type.startsWith('image/')) return setError('File yang dipilih harus berupa gambar.')
    const next = createEmptyCryptoWorkflow()
    next.originalName = file.name
    next.outputName = (file.name.replace(/\.[^.]+$/, '') || 'ghardecia-product') + '-protected.png'
    next.originalBlob = file
    void persist(next)
  }

  const embed = async () => {
    if (!workflow.originalBlob) return setError('Pilih file gambar asli terlebih dahulu.')
    if (!workflow.hiddenText.trim() && !workflow.description.trim()) return setError('Isi minimal teks atau deskripsi tersembunyi.')
    setBusy(true); setError(''); setNotice('')
    try {
      const encoded = await embedLsbMessage(workflow.originalBlob, workflow.hiddenText.trim(), workflow.description.trim())
      const rawPng = await (await fetch(encoded.dataUrl)).blob()
      const stegoBlob = await addPngTextMetadata(rawPng, {
        title: workflow.metadata.title || workflow.outputName,
        description: workflow.description.trim(),
        author: workflow.metadata.author.trim(),
        source: workflow.metadata.source.trim(),
        copyright: workflow.metadata.copyright.trim(),
        comment: workflow.hiddenText.trim(),
      })
      const [payload, comparison, hash] = await Promise.all([
        extractLsbPayload(stegoBlob),
        compareImageQuality(workflow.originalBlob, stegoBlob),
        sha256Hex(stegoBlob),
      ])
      if (payload.text !== workflow.hiddenText.trim() || payload.description !== workflow.description.trim()) {
        throw new Error('Verifikasi ulang gagal: payload teks atau deskripsi tidak cocok.')
      }
      const bitmap = await createImageBitmap(stegoBlob)
      const width = bitmap.width
      const height = bitmap.height
      bitmap.close()
      const payloadBytes = new TextEncoder().encode(payload.text + payload.description).length
      const capacityBytes = Math.max(0, Math.floor((width * height * 3) / 8) - 12)
      const requestedName = workflow.outputName.trim() || 'ghardecia-protected'
      const outputName = requestedName.toLowerCase().endsWith('.png') ? requestedName : requestedName + '.png'
      const next: CryptoWorkflowSnapshot = {
        ...workflow, stage: 'embed', outputName,
        stegoBlob, encryptedBlob: null, driveAsset: null,
        analysis: {
          width, height, originalBytes: workflow.originalBlob.size, stegoBytes: stegoBlob.size,
          payloadBytes, capacityBytes, mse: comparison.mse ?? 0, psnr: comparison.psnr ?? 0,
          changedPixels: comparison.changedPixels ?? 0, totalPixels: comparison.totalPixels,
          changedPixelPercent: comparison.changedPixelPercent ?? 0,
          mae: comparison.mae ?? 0, maxDelta: comparison.maxDelta ?? 0,
          changedChannels: comparison.changedChannels ?? 0,
          sizeDeltaBytes: stegoBlob.size - workflow.originalBlob.size,
          sizeDeltaPercent: workflow.originalBlob.size
            ? ((stegoBlob.size - workflow.originalBlob.size) / workflow.originalBlob.size) * 100 : 0,
          hash,
        },
        updatedAt: new Date().toISOString(),
      }
      await persist(next)
      setNotice('Informasi berhasil disisipkan, diverifikasi, dan disimpan pada riwayat browser.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Proses steganografi gagal.')
    } finally { setBusy(false) }
  }

  const goToEncryption = () => {
    if (!workflow.stegoBlob) return setError('Sisipkan dan verifikasi informasi terlebih dahulu.')
    updateWorkflow({ stage: 'encrypt', encryptedBlob: null, driveAsset: null })
    setError('')
    setNotice('File hasil steganografi diteruskan ke tahap enkripsi tanpa perlu memilih ulang.')
  }

  const encrypt = async () => {
    if (!workflow.stegoBlob) return setError('Belum ada PNG hasil steganografi.')
    if (!workflow.outputName.trim()) return setError('Nama file wajib diisi.')
    setBusy(true); setError(''); setNotice('')
    try {
      const safeName = workflow.outputName.toLowerCase().endsWith('.png') ? workflow.outputName.trim() : workflow.outputName.trim() + '.png'
      const encryptedBlob = await encryptProtectedImage(workflow.stegoBlob, safeName)
      const encryptedHash = await sha256Hex(encryptedBlob)
      const next = {
        ...workflow, outputName: safeName, encryptedBlob, driveAsset: null,
        analysis: workflow.analysis ? { ...workflow.analysis, encryptedHash } : null,
        updatedAt: new Date().toISOString(),
      }
      await persist(next)
      setNotice('Enkripsi AES-256-GCM selesai. File .enc siap diunduh lokal atau disimpan ke Drive.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Enkripsi gagal. Pastikan Edge Function dan secret AES aktif.')
    } finally { setBusy(false) }
  }

  const saveEncryptedToDrive = async () => {
    if (!workflow.encryptedBlob) return setError('Enkripsi file terlebih dahulu.')
    setBusy(true); setError(''); setNotice('')
    try {
      const stored = await storeEncryptedImage(workflow.encryptedBlob, workflow.outputName)
      await persist({ ...workflow, driveAsset: stored.asset, updatedAt: new Date().toISOString() })
      setNotice('File terenkripsi berhasil disimpan ke folder Google Drive yang terhubung.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Gagal menyimpan file terenkripsi ke Google Drive.')
    } finally { setBusy(false) }
  }

  const resetAll = async () => {
    if (!window.confirm('Reset akan menghapus proses aktif dan riwayat Crypto Lab yang tersimpan di browser ini. Lanjutkan?')) return
    try {
      await clearCryptoHistory()
      setWorkflow(createEmptyCryptoWorkflow())
      setHistory([])
      setError('')
      setNotice('Proses dan riwayat lokal sudah direset.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Riwayat tidak dapat direset.')
    }
  }

  const tabs: { key: CryptoTab; title: string; description: string; icon: LucideIcon }[] = [
    { key: 'workflow', title: 'Proses gambar', description: 'Sisipkan · analisis · enkripsi', icon: ImagePlus },
    { key: 'inspect', title: 'Uji & dekripsi', description: 'Deteksi payload · buka .enc', icon: FileCheck2 },
    { key: 'drive', title: 'Galeri Drive', description: 'Aset terenkripsi yang tersimpan', icon: LockKeyhole },
  ]

  return (
    <div className="admin-pane crypto-pane">
      <div className="admin-pane-title crypto-title-row">
        <div><span className="eyebrow-mini">GHARDECIA SECURE IMAGE WORKSPACE</span><h2>Crypto Lab · Foto Produk</h2><p>Satu alur kerja dari foto asli sampai file terenkripsi. Metadata, teks tersembunyi, analisis piksel, dan file Drive dikelola terpisah agar mudah diperiksa.</p></div>
        <button className="button-outline crypto-reset-button" onClick={() => void resetAll()} disabled={!loaded || busy}><X size={15} /> Reset riwayat</button>
      </div>
      <div className="crypto-persistence-note"><ShieldCheck size={17} /><p><strong>{loaded ? 'Penyimpanan lokal aktif.' : 'Memulihkan riwayat...'}</strong> Proses aktif dan file hasil disimpan di IndexedDB browser ini, bukan di server. Reload halaman tidak menghapusnya; tombol Reset menghapus proses dan riwayat. Ketersediaan tetap mengikuti kebijakan penyimpanan browser/perangkat.</p></div>
      <div className="crypto-tool-nav crypto-tool-nav-three" role="tablist" aria-label="Fitur Crypto Lab">
        {tabs.map(({ key, title, description, icon: Icon }) => <button key={key} role="tab" aria-selected={activeTool === key} className={activeTool === key ? 'crypto-tool-tab active' : 'crypto-tool-tab'} onClick={() => setActiveTool(key)}><span className="crypto-tool-icon"><Icon size={18} /></span><span><strong>{title}</strong><small>{description}</small></span></button>)}
      </div>
      {error && <p className="crypto-error">{error}</p>}
      {notice && <p className="crypto-success-line"><CheckCircle2 size={15} /> {notice}</p>}

      {activeTool === 'workflow' && <div className="crypto-module">
        <div className="crypto-workflow crypto-workflow-new">
          <div className={workflow.stage === 'embed' ? 'crypto-workflow-step active' : 'crypto-workflow-step complete'}><span>01</span><div><strong>Sisipkan metadata</strong><small>LSB + PNG iTXt/XMP</small></div></div><ArrowRight className="crypto-workflow-arrow" size={16} />
          <div className={workflow.stage === 'encrypt' ? 'crypto-workflow-step active' : 'crypto-workflow-step'}><span>02</span><div><strong>Enkripsi & simpan</strong><small>AES-256-GCM</small></div></div>
        </div>

        {workflow.stage === 'embed' && <>
          <div className="crypto-module-heading"><div><span className="eyebrow-mini">STEP 01 / INSERT</span><h3>Pilih satu gambar, isi informasi yang akan dibawa</h3><p>Teks disisipkan ke piksel. Deskripsi, pembuat, asal gambar, dan hak cipta juga ditulis sebagai metadata PNG agar dapat dibaca aplikasi pemeriksa metadata.</p></div><span className="crypto-algo-pill">PNG · LSB + iTXt</span></div>
          <div className="crypto-control-grid">
            <label className="crypto-field crypto-field-full"><span>1. File gambar asli</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => chooseOriginal(event.target.files?.[0] ?? null)} /></label>
            {workflow.originalName && <p className="crypto-file-note"><ImagePlus size={15} /> {workflow.originalName} · {workflow.originalBlob ? (workflow.originalBlob.size / 1024).toFixed(1) + ' KB' : 'file tersimpan'}</p>}
            <label className="crypto-field crypto-field-full"><span>2. Teks tersembunyi (steganografi)</span><textarea rows={2} maxLength={5000} value={workflow.hiddenText} onChange={(event) => updateWorkflow({ hiddenText: event.target.value, stegoBlob: null, encryptedBlob: null, analysis: null, driveAsset: null })} placeholder="Contoh: © Ghardecia Bakery · Foto produk resmi" /></label>
            <label className="crypto-field crypto-field-full"><span>3. Deskripsi gambar (LSB + metadata Description)</span><textarea rows={3} maxLength={5000} value={workflow.description} onChange={(event) => updateWorkflow({ description: event.target.value, stegoBlob: null, encryptedBlob: null, analysis: null, driveAsset: null })} placeholder="Deskripsi, identitas produk, atau keterangan kepemilikan..." /></label>
            <label className="crypto-field"><span>4. Judul gambar (Title)</span><input value={workflow.metadata.title} onChange={(event) => updateWorkflow({ metadata: { ...workflow.metadata, title: event.target.value }, stegoBlob: null, encryptedBlob: null, analysis: null, driveAsset: null })} placeholder="Nama foto produk" /></label>
            <label className="crypto-field"><span>5. Pembuat / Author</span><input value={workflow.metadata.author} onChange={(event) => updateWorkflow({ metadata: { ...workflow.metadata, author: event.target.value }, stegoBlob: null, encryptedBlob: null, analysis: null, driveAsset: null })} placeholder="Ghardecia Bakery" /></label>
            <label className="crypto-field"><span>6. Asal / Source</span><input value={workflow.metadata.source} onChange={(event) => updateWorkflow({ metadata: { ...workflow.metadata, source: event.target.value }, stegoBlob: null, encryptedBlob: null, analysis: null, driveAsset: null })} placeholder="Foto internal / nama fotografer / sumber" /></label>
            <label className="crypto-field"><span>7. Hak cipta / Copyright</span><input value={workflow.metadata.copyright} onChange={(event) => updateWorkflow({ metadata: { ...workflow.metadata, copyright: event.target.value }, stegoBlob: null, encryptedBlob: null, analysis: null, driveAsset: null })} placeholder="© Ghardecia Bakery" /></label>
            <label className="crypto-field crypto-field-full"><span>8. Nama output PNG</span><input value={workflow.outputName} onChange={(event) => updateWorkflow({ outputName: event.target.value, encryptedBlob: null, driveAsset: null })} placeholder="foto-produk-protected.png" /></label>
          </div>
          <div className="crypto-actions"><button className="button-primary" onClick={() => void embed()} disabled={busy || !loaded || !workflow.originalBlob}>{busy ? <LoaderCircle size={15} className="spin" /> : <ImagePlus size={15} />} Sisipkan & analisis gambar</button><span>Informasi akan diverifikasi ulang setelah disisipkan.</span></div>

          {workflow.stegoBlob && workflow.analysis && <>
            <div className="crypto-module-heading"><div><span className="eyebrow-mini">ANALYSIS RESULT</span><h3>Foto asli dibandingkan dengan hasil steganografi</h3><p>Semua angka dihitung dari data gambar yang diproses, bukan nilai perkiraan.</p></div><span className="crypto-algo-pill">VERIFIED</span></div>
            <div className="crypto-compare-grid"><figure><img src={originalPreview} alt="Foto asli" /><figcaption><strong>Foto asli</strong><small>{workflow.originalName}</small></figcaption></figure><figure><img src={stegoPreview} alt="Foto hasil steganografi" /><figcaption><strong>Foto dengan metadata</strong><small>{workflow.outputName}</small></figcaption></figure></div>
            <div className="crypto-steg-metrics crypto-metrics-detailed">
              <div><span>RESOLUSI</span><strong>{workflow.analysis.width} × {workflow.analysis.height}</strong><small>{workflow.analysis.totalPixels.toLocaleString('id-ID')} piksel</small></div>
              <div><span>PAYLOAD LSB</span><strong>{workflow.analysis.payloadBytes.toLocaleString('id-ID')} B</strong><small>dari {workflow.analysis.capacityBytes.toLocaleString('id-ID')} B kapasitas</small></div>
              <div><span>UKURAN FILE</span><strong>{(workflow.analysis.stegoBytes / 1024).toFixed(2)} KB</strong><small>Asli {(workflow.analysis.originalBytes / 1024).toFixed(2)} KB · Δ {((workflow.analysis.sizeDeltaBytes ?? 0) / 1024).toFixed(2)} KB ({(workflow.analysis.sizeDeltaPercent ?? 0).toFixed(2)}%)</small></div>
              <div><span>MSE</span><strong>{workflow.analysis.mse.toFixed(8)}</strong><small>Mean squared error · RGB</small></div>
              <div><span>MAE</span><strong>{(workflow.analysis.mae ?? 0).toFixed(6)}</strong><small>Mean absolute error · RGB</small></div>
              <div><span>PSNR</span><strong>{workflow.analysis.psnr === Infinity ? '∞' : workflow.analysis.psnr.toFixed(2)} dB</strong><small>Signal-to-noise ratio</small></div>
              <div><span>PIXEL BERUBAH</span><strong>{workflow.analysis.changedPixelPercent.toFixed(4)}%</strong><small>{workflow.analysis.changedPixels.toLocaleString('id-ID')} / {workflow.analysis.totalPixels.toLocaleString('id-ID')}</small></div>
              <div><span>DELTA KANAL RGB</span><strong>{(workflow.analysis.changedChannels ?? 0).toLocaleString('id-ID')}</strong><small>Perubahan maksimum {workflow.analysis.maxDelta ?? 0} level / kanal</small></div>
            </div>
            <CryptoComparisonCharts originalBytes={workflow.analysis.originalBytes} resultBytes={workflow.analysis.stegoBytes} changedPercent={workflow.analysis.changedPixelPercent} />
            {workflow.originalBlob && workflow.stegoBlob && <ImageDifferenceViewer originalBlob={workflow.originalBlob} resultBlob={workflow.stegoBlob} />}
            <div className="crypto-metadata-summary"><strong>Metadata yang ditulis ke file PNG</strong><div><span>Description</span><p>{workflow.description || '—'}</p></div><div><span>Author</span><p>{workflow.metadata.author || '—'}</p></div><div><span>Source / Origin</span><p>{workflow.metadata.source || '—'}</p></div><div><span>Copyright</span><p>{workflow.metadata.copyright || '—'}</p></div><div><span>SHA-256 fingerprint</span><code>{workflow.analysis.hash}</code></div></div>
            <div className="crypto-next-actions"><button className="button-outline" onClick={() => downloadBlob(workflow.stegoBlob!, workflow.outputName || 'ghardecia-protected.png')}><Download size={15} /> Simpan PNG lokal</button><button className="button-primary" onClick={goToEncryption}><ArrowRight size={15} /> Lanjut ke enkripsi nama file</button></div>
          </>}
          <div className="crypto-warning"><ShieldCheck size={17} /><p><strong>Catatan metadata:</strong> Windows Explorer tidak selalu menampilkan semua field PNG pada tab Details. Data Description/Author/Source ditanam di chunk PNG iTXt dan XMP serta dapat dibaca melalui halaman Uji & Dekripsi atau aplikasi pembaca metadata. Tab Digital Signatures bukan kolom metadata gambar; itu untuk tanda tangan sertifikat digital.</p></div>
        </>}

        {workflow.stage === 'encrypt' && <>
          <div className="crypto-module-heading"><div><span className="eyebrow-mini">STEP 02 / ENCRYPT</span><h3>Enkripsi file dan nama aslinya</h3><p>PNG hasil langkah pertama sudah dibawa otomatis ke tahap ini. Nama asli dimasukkan ke dalam metadata terenkripsi dan tidak dipakai sebagai nama file Drive.</p></div><span className="crypto-algo-pill">AES-256-GCM</span></div>
          <div className="crypto-encrypt-layout">
            <div className="crypto-encrypt-preview">{stegoPreview ? <img src={stegoPreview} alt="Pratinjau PNG sebelum enkripsi" /> : <div className="crypto-steg-placeholder"><ImagePlus size={25} /><strong>PNG tidak tersedia</strong></div>}<span>Pratinjau sebelum dienkripsi</span></div>
            <div className="crypto-encrypt-info">
              <label className="crypto-field"><span>Nama file asli yang akan dienkripsi</span><input value={workflow.outputName} onChange={(event) => updateWorkflow({ outputName: event.target.value, encryptedBlob: null, driveAsset: null })} placeholder="foto-produk-protected.png" /></label>
              <div className="crypto-info-grid crypto-info-grid-two"><div><strong>Isi file</strong><p>Seluruh PNG, teks LSB, deskripsi dan metadata XMP dienkripsi bersama.</p></div><div><strong>Nama file</strong><p>Nama normal juga tersimpan di dalam envelope AES-GCM dan pada database dalam bentuk terenkripsi.</p></div><div><strong>Kunci AES</strong><p>Kunci 256-bit hanya ada pada secret Edge Function Supabase, bukan di browser.</p></div><div><strong>Google Drive</strong><p>File disimpan dengan nama acak berbentuk UUID.enc agar nama normal tidak terbaca di folder Drive.</p></div></div>
              <div className="crypto-actions"><button className="button-primary" onClick={() => void encrypt()} disabled={busy || !workflow.stegoBlob}>{busy ? <LoaderCircle size={15} className="spin" /> : <LockKeyhole size={15} />} Enkripsi file + nama (AES-256)</button><button className="button-outline" onClick={() => updateWorkflow({ stage: 'embed' })}><ArrowRight size={15} /> Kembali ke langkah 1</button></div>
            </div>
          </div>
          {workflow.encryptedBlob && <div className="crypto-encrypted-result">
            <div className="crypto-module-heading"><div><span className="eyebrow-mini">ENCRYPTION COMPLETE</span><h3>File terenkripsi siap disimpan</h3><p>Isi .enc tidak dapat dipratinjau sebagai gambar sebelum didekripsi. Pratinjau di samping tetap memperlihatkan PNG sumbernya.</p></div><span className="crypto-algo-pill">GHA1 · AES-GCM</span></div>
            <div className="crypto-steg-metrics crypto-metrics-four">
              <div><span>NAMA FILE LOKAL</span><strong>{workflow.outputName.replace(/\.png$/i, '')}.enc</strong><small>Nama file normal tidak ditampilkan di Drive</small></div>
              <div><span>UKURAN TERENKRIPSI</span><strong>{(workflow.encryptedBlob.size / 1024).toFixed(2)} KB</strong><small>Termasuk header, IV, dan authentication tag</small></div>
              <div><span>ALGORITMA</span><strong>AES-256-GCM</strong><small>IV acak 96-bit untuk setiap enkripsi</small></div>
              <div><span>INTEGRITAS</span><strong>SHA-256</strong><small>Fingerprint blob .enc</small></div>
            </div>
            {workflow.analysis?.encryptedHash && <div className="crypto-fingerprint"><span>SHA-256 FILE .ENC</span><code>{workflow.analysis.encryptedHash}</code></div>}
            <div className="crypto-next-actions"><button className="button-outline" onClick={() => downloadBlob(workflow.encryptedBlob!, workflow.outputName.replace(/\.png$/i, '') + '.enc')}><Download size={15} /> Simpan file .enc lokal</button><button className="button-primary" onClick={() => void saveEncryptedToDrive()} disabled={busy || Boolean(workflow.driveAsset)}>{busy ? <LoaderCircle size={15} className="spin" /> : <LockKeyhole size={15} />} {workflow.driveAsset ? 'Tersimpan di Drive' : 'Simpan file terenkripsi ke Drive'}</button></div>
            {workflow.driveAsset && <div className="crypto-drive-receipt"><CheckCircle2 size={17} /><div><strong>Berhasil disimpan ke Google Drive</strong><p>Nama normal: {workflow.driveAsset.filename}</p><p>Asset ID: <code>{workflow.driveAsset.id}</code></p><p>Ukuran file asli: {(workflow.driveAsset.byte_size / 1024).toFixed(2)} KB · {new Date(workflow.driveAsset.created_at).toLocaleString('id-ID')}</p><small>Di folder Drive, file tampil sebagai {workflow.driveAsset.id}.enc. Nama asli didekripsi hanya saat galeri admin dimuat.</small></div></div>}
          </div>}
          <div className="crypto-warning"><ShieldCheck size={17} /><p><strong>Alur penyimpanan:</strong> Simpan .enc lokal mengunduh file terenkripsi ke perangkat. Simpan ke Drive mengirim blob .enc yang sama ke backend; backend memvalidasi envelope, menyimpan ke Google Drive, lalu menyimpan metadata terenkripsi di Supabase.</p></div>
        </>}
      </div>}

      {activeTool === 'inspect' && <ImageInspector />}
      {activeTool === 'drive' && <EncryptedDriveLab />}
      <CryptoHistoryPanel history={history} />
    </div>
  )
}

function ImageDifferenceViewer({ originalBlob, resultBlob }: { originalBlob: Blob; resultBlob: Blob }) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'mask' | 'overlay'>('mask')
  const [view, setView] = useState<{
    maskUrl: string
    overlayUrl: string
    width: number
    height: number
    changedPixels: number
    totalPixels: number
    changedPercent: number
  } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    let cancelled = false
    let urls: string[] = []
    setLoading(true)
    setError('')
    setView(null)
    createImageDifferenceViews(originalBlob, resultBlob)
      .then((result) => {
        if (cancelled) return
        const maskUrl = URL.createObjectURL(result.mask)
        const overlayUrl = URL.createObjectURL(result.overlay)
        urls = [maskUrl, overlayUrl]
        setView({
          maskUrl,
          overlayUrl,
          width: result.width,
          height: result.height,
          changedPixels: result.changedPixels,
          totalPixels: result.totalPixels,
          changedPercent: result.changedPercent,
        })
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'Tidak dapat membuat visualisasi perbedaan.')
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => {
      cancelled = true
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [open, originalBlob, resultBlob])

  return (
    <section className="crypto-difference-panel">
      <div className="crypto-difference-heading">
        <div>
          <span className="eyebrow-mini">VISUAL PIXEL DIFFERENCE</span>
          <strong>Perjelas bagian gambar yang berubah</strong>
          <small>Periksa posisi piksel yang benar-benar berbeda antara foto asli dan hasil.</small>
        </div>
        <button type="button" className="button-outline" onClick={() => setOpen((current) => !current)}>
          {open ? <X size={14} /> : <ImagePlus size={14} />}
          {open ? 'Tutup visualisasi' : 'Lihat peta perbedaan'}
        </button>
      </div>
      {open && <>
        <div className="crypto-difference-modes">
          <button type="button" className={mode === 'mask' ? 'active' : ''} onClick={() => setMode('mask')}>Citra hitam-putih</button>
          <button type="button" className={mode === 'overlay' ? 'active' : ''} onClick={() => setMode('overlay')}>Sorotan merah</button>
        </div>
        {loading && <p className="crypto-file-note"><LoaderCircle size={14} className="spin" /> Menghitung dan membuat peta perbedaan...</p>}
        {error && <p className="crypto-error">{error}</p>}
        {view && <>
          <div className="crypto-difference-image-wrap">
            <img
              src={mode === 'mask' ? view.maskUrl : view.overlayUrl}
              alt={mode === 'mask' ? 'Mask hitam putih piksel yang berubah' : 'Foto hasil dengan piksel berubah ditandai merah'}
              className={mode === 'mask' ? 'crypto-difference-image mask' : 'crypto-difference-image overlay'}
            />
          </div>
          <div className="crypto-difference-legend">
            {mode === 'mask'
              ? <><span><i className="difference-white" /> Putih: piksel RGB berubah</span><span><i className="difference-black" /> Hitam: tidak berubah</span></>
              : <><span><i className="difference-red" /> Merah: posisi piksel berubah pada foto hasil</span><span>Area lain: tampilan foto hasil</span></>}
          </div>
          <div className="crypto-difference-stats">
            <div><span>RESOLUSI</span><strong>{view.width} × {view.height}</strong></div>
            <div><span>PIKSEL BERUBAH</span><strong>{view.changedPixels.toLocaleString('id-ID')}</strong></div>
            <div><span>PERSENTASE</span><strong>{view.changedPercent.toFixed(4)}%</strong></div>
            <div><span>TOTAL PIKSEL</span><strong>{view.totalPixels.toLocaleString('id-ID')}</strong></div>
          </div>
          <p className="crypto-difference-note">Setiap titik ditentukan dari perbandingan nilai RGB asli secara langsung. Tidak dibuat kotak area karena perubahan LSB biasanya tersebar pada titik-titik kecil; kotak besar dapat memberi gambaran lokasi yang keliru.</p>
        </>}
      </>}
    </section>
  )
}

function CryptoComparisonCharts({ originalBytes, resultBytes, changedPercent }: { originalBytes: number; resultBytes: number; changedPercent: number }) {
  const maxBytes = Math.max(originalBytes, resultBytes, 1)
  const originalWidth = Math.max(6, Math.round((originalBytes / maxBytes) * 100))
  const resultWidth = Math.max(6, Math.round((resultBytes / maxBytes) * 100))
  const safeChanged = Math.max(0, Math.min(100, changedPercent))
  const unchangedPercent = Math.max(0, 100 - safeChanged)
  const formatKb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`

  return (
    <div className="crypto-chart-grid">
      <div className="crypto-chart-card">
        <div className="crypto-chart-head">
          <strong>Perbandingan ukuran file</strong>
          <span>Asli vs Hasil</span>
        </div>
        <div className="crypto-bar-row">
          <div className="crypto-bar-meta"><span>Gambar asli</span><b>{formatKb(originalBytes)}</b></div>
          <div className="crypto-bar-track"><div className="crypto-bar-fill" style={{ width: `${originalWidth}%` }} /></div>
        </div>
        <div className="crypto-bar-row">
          <div className="crypto-bar-meta"><span>Gambar hasil</span><b>{formatKb(resultBytes)}</b></div>
          <div className="crypto-bar-track"><div className="crypto-bar-fill result" style={{ width: `${resultWidth}%` }} /></div>
        </div>
      </div>

      <div className="crypto-chart-card">
        <div className="crypto-chart-head">
          <strong>Distribusi perubahan piksel</strong>
          <span>{safeChanged.toFixed(2)}% berubah</span>
        </div>
        <div className="crypto-bar-row">
          <div className="crypto-bar-meta"><span>Piksel tetap sama</span><b>{unchangedPercent.toFixed(2)}%</b></div>
          <div className="crypto-bar-track"><div className="crypto-bar-fill result" style={{ width: `${unchangedPercent}%` }} /></div>
        </div>
        <div className="crypto-bar-row">
          <div className="crypto-bar-meta"><span>Piksel termodifikasi</span><b>{safeChanged.toFixed(2)}%</b></div>
          <div className="crypto-bar-track"><div className="crypto-bar-fill delta" style={{ width: `${Math.max(safeChanged > 0 ? 4 : 0, safeChanged)}%` }} /></div>
        </div>
      </div>
    </div>
  )
}
function CryptoHistoryPanel({ history }: { history: CryptoHistoryEntry[] }) {
  return <section className="crypto-history-panel">
    <div className="crypto-module-heading"><div><span className="eyebrow-mini">LOCAL ACTIVITY</span><h3>Riwayat proses</h3><p>Daftar ini dipertahankan setelah reload sampai tombol Reset digunakan.</p></div><span className="crypto-algo-pill">{history.length} RIWAYAT</span></div>
    {history.length ? <div className="crypto-history-list">{history.map((entry) => <article key={entry.id} className="crypto-history-row"><span className="crypto-history-state">{entry.driveStored ? <CheckCircle2 size={16} /> : <FileCheck2 size={16} />}</span><div><strong>{entry.originalName || 'File belum diberi nama'}</strong><small>{entry.outputName || 'Belum menghasilkan PNG'} · {new Date(entry.updatedAt).toLocaleString('id-ID')}</small><p>{entry.hiddenText || 'Tanpa teks'}{entry.description ? ' · ' + entry.description : ''} {entry.driveStored ? '· Tersimpan di Drive' : '· Riwayat lokal'}</p></div><span className="crypto-algo-pill">{entry.stage === 'encrypt' ? 'ENKRIPSI' : 'SISIPKAN'}</span></article>)}</div> : <div className="crypto-steg-placeholder crypto-history-empty"><FileCheck2 size={25} /><strong>Belum ada riwayat</strong><span>Pilih gambar dan mulai dari langkah sisipkan metadata.</span></div>}
  </section>
}

function ImageInspector() {
  const [file, setFile] = useState<File | null>(null)
  const [reference, setReference] = useState<File | null>(null)
  const [inspecting, setInspecting] = useState(false)
  const [inspection, setInspection] = useState<{
    metadata: Awaited<ReturnType<typeof readPngTextMetadata>>
    payload: { text: string; description: string } | null
    width: number
    height: number
    hash: string
    comparison: Awaited<ReturnType<typeof compareImageQuality>> | null
  } | null>(null)
  const [inspectError, setInspectError] = useState('')
  const [encryptedFile, setEncryptedFile] = useState<File | null>(null)
  const [decrypting, setDecrypting] = useState(false)
  const [decrypted, setDecrypted] = useState<{ blob: Blob; filename: string } | null>(null)
  const [decryptError, setDecryptError] = useState('')
  const imagePreview = useMemo(() => file ? URL.createObjectURL(file) : '', [file])
  const decryptedPreview = useMemo(() => decrypted ? URL.createObjectURL(decrypted.blob) : '', [decrypted])
  useEffect(() => () => { if (imagePreview) URL.revokeObjectURL(imagePreview) }, [imagePreview])
  useEffect(() => () => { if (decryptedPreview) URL.revokeObjectURL(decryptedPreview) }, [decryptedPreview])

  const inspectImage = async () => {
    if (!file) return setInspectError('Pilih file gambar yang ingin diperiksa.')
    setInspecting(true); setInspectError(''); setInspection(null)
    try {
      const metadata = await readPngTextMetadata(file)
      let payload: { text: string; description: string } | null = null
      try { payload = await extractLsbPayload(file) } catch { payload = null }
      const bitmap = await createImageBitmap(file)
      const width = bitmap.width
      const height = bitmap.height
      bitmap.close()
      const [hash, comparison] = await Promise.all([
        sha256Hex(file),
        reference ? compareImageQuality(reference, file) : Promise.resolve(null),
      ])
      setInspection({ metadata, payload, width, height, hash, comparison })
    } catch (cause) {
      setInspectError(cause instanceof Error ? cause.message : 'Gagal memeriksa gambar.')
    } finally { setInspecting(false) }
  }

  const decryptFile = async () => {
    if (!encryptedFile) return setDecryptError('Pilih file .enc terlebih dahulu.')
    setDecrypting(true); setDecryptError(''); setDecrypted(null)
    try { setDecrypted(await decryptEncryptedImage(encryptedFile)) }
    catch (cause) { setDecryptError(cause instanceof Error ? cause.message : 'Dekripsi gagal. Periksa file dan secret AES di server.') }
    finally { setDecrypting(false) }
  }

  const metadataRows = inspection ? [
    ['Title / Judul', inspection.metadata.title],
    ['Description / Deskripsi', inspection.metadata.description],
    ['Author / Pembuat', inspection.metadata.author],
    ['Source / Origin', inspection.metadata.source],
    ['Copyright / Hak cipta', inspection.metadata.copyright],
    ['Comment', inspection.metadata.comment],
  ].filter(([, value]) => Boolean(value)) as Array<[string, string]> : []

  return <div className="crypto-module crypto-inspector">
    <div className="crypto-module-heading"><div><span className="eyebrow-mini">TEST 01 / STEGANOGRAPHY</span><h3>Periksa apakah gambar memiliki teks tersembunyi</h3><p>Satu file cukup untuk mendeteksi payload. Foto asli kedua bersifat opsional untuk menghitung perbandingan piksel.</p></div><span className="crypto-algo-pill">LOCAL CHECK</span></div>
    <div className="crypto-reader-inputs">
      <label className="crypto-field"><span>Gambar yang ingin diuji</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setInspection(null); setInspectError('') }} />{file && <small>{file.name} · {(file.size / 1024).toFixed(1)} KB</small>}</label>
      <label className="crypto-field"><span>Foto asli untuk dibandingkan (opsional)</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { setReference(event.target.files?.[0] ?? null); setInspection(null) }} />{reference && <small>{reference.name} · {(reference.size / 1024).toFixed(1)} KB</small>}</label>
    </div>
    <div className="crypto-actions"><button className="button-primary" onClick={() => void inspectImage()} disabled={inspecting || !file}>{inspecting ? <LoaderCircle size={15} className="spin" /> : <FileCheck2 size={15} />} Analisis gambar</button><button className="button-outline" onClick={() => { setFile(null); setReference(null); setInspection(null); setInspectError('') }}>Reset pemeriksaan</button></div>
    {inspectError && <p className="crypto-error">{inspectError}</p>}
    {inspection && <>
      <div className="crypto-inspect-status">{inspection.payload ? <CheckCircle2 size={19} /> : <CircleHelp size={19} />}<div><strong>{inspection.payload ? 'Payload steganografi ditemukan' : 'Tidak ditemukan payload LSB yang dikenali'}</strong><small>{inspection.payload ? 'Header GHB2/format lama dapat dibaca.' : 'File mungkin tidak memiliki pesan tersembunyi, atau pernah dikompres/diubah sehingga bit LSB hilang.'}</small></div></div>
      {imagePreview && <img className="crypto-inspect-preview" src={imagePreview} alt="Gambar yang diperiksa" />}
      <div className="crypto-steg-metrics crypto-metrics-four"><div><span>RESOLUSI</span><strong>{inspection.width} × {inspection.height}</strong><small>{(inspection.width * inspection.height).toLocaleString('id-ID')} piksel</small></div><div><span>UKURAN FILE</span><strong>{(file!.size / 1024).toFixed(2)} KB</strong><small>{file!.type || 'Tipe tidak diketahui'}</small></div><div><span>METADATA PNG</span><strong>{metadataRows.length} field</strong><small>iTXt / XMP terdeteksi</small></div><div><span>SHA-256</span><strong>Terhitung</strong><small>Fingerprint file</small></div></div>
      {inspection.payload && <div className="crypto-result-block"><span>ISI YANG DIEKSTRAK DARI PIXEL</span><label className="crypto-hidden-result"><strong>Teks tersembunyi</strong><textarea readOnly rows={2} value={inspection.payload.text} /></label><label className="crypto-hidden-result"><strong>Deskripsi tersembunyi</strong><textarea readOnly rows={3} value={inspection.payload.description || '(Payload lama tidak memiliki deskripsi)'} /></label></div>}
      <div className="crypto-metadata-summary"><strong>Rincian metadata file</strong>{metadataRows.length ? metadataRows.map(([key, value]) => <div key={key}><span>{key}</span><p>{value}</p></div>) : <p className="crypto-file-note">Tidak ada metadata PNG iTXt yang bisa dibaca pada file ini.</p>}<div><span>SHA-256 fingerprint (bukan tanda tangan sertifikat)</span><code>{inspection.hash}</code></div></div>
      {inspection.comparison && <>
        <div className="crypto-module-heading"><div><span className="eyebrow-mini">PIXEL COMPARISON</span><h3>Perbandingan foto asli dan gambar uji</h3></div></div>
        <div className="crypto-steg-metrics crypto-metrics-five"><div><span>DIMENSI SAMA</span><strong>{inspection.comparison.sameDimensions ? 'Ya' : 'Tidak'}</strong><small>Foto asli vs file uji</small></div><div><span>MSE</span><strong>{inspection.comparison.mse === null ? 'N/A' : inspection.comparison.mse.toFixed(6)}</strong><small>Mean squared error</small></div><div><span>MAE</span><strong>{inspection.comparison.mae === null ? 'N/A' : inspection.comparison.mae.toFixed(6)}</strong><small>Mean absolute error</small></div><div><span>PSNR</span><strong>{inspection.comparison.psnr === null ? 'N/A' : inspection.comparison.psnr === Infinity ? '∞ dB' : inspection.comparison.psnr.toFixed(2) + ' dB'}</strong><small>Peak signal-to-noise ratio</small></div><div><span>PIXEL BERUBAH</span><strong>{inspection.comparison.changedPixelPercent === null ? 'N/A' : inspection.comparison.changedPixelPercent.toFixed(4) + '%'}</strong><small>{inspection.comparison.changedPixels === null ? 'Dimensi berbeda' : inspection.comparison.changedPixels.toLocaleString('id-ID') + ' piksel'}</small></div></div>
        {inspection.comparison.changedPixelPercent !== null && <CryptoComparisonCharts originalBytes={reference!.size} resultBytes={file!.size} changedPercent={inspection.comparison.changedPixelPercent} />}
        {inspection.comparison.sameDimensions && reference && file && <ImageDifferenceViewer originalBlob={reference} resultBlob={file} />}
      </>}
      <div className="crypto-warning"><ShieldCheck size={17} /><p><strong>SHA-256 bukan Digital Signature.</strong> Ini checksum/fingerprint untuk mengidentifikasi perubahan file. Tanda tangan digital berbasis sertifikat memerlukan pasangan kunci dan sertifikat tersendiri, bukan field Description atau Origin.</p></div>
    </>}
    <div className="crypto-section-divider" />
    <div className="crypto-module-heading"><div><span className="eyebrow-mini">TEST 02 / AES DECRYPTION</span><h3>Dekripsi file .enc menjadi gambar normal</h3><p>Masukkan file yang sebelumnya dienkripsi oleh Crypto Lab. Server memverifikasi authentication tag AES-GCM, lalu mengembalikan PNG dengan nama aslinya.</p></div><span className="crypto-algo-pill">AES-256-GCM</span></div>
    <label className="crypto-field"><span>Upload file terenkripsi (.enc)</span><input type="file" accept=".enc,application/octet-stream" onChange={(event) => { setEncryptedFile(event.target.files?.[0] ?? null); setDecrypted(null); setDecryptError('') }} />{encryptedFile && <small>{encryptedFile.name} · {(encryptedFile.size / 1024).toFixed(1)} KB</small>}</label>
    <div className="crypto-actions"><button className="button-primary" onClick={() => void decryptFile()} disabled={decrypting || !encryptedFile}>{decrypting ? <LoaderCircle size={15} className="spin" /> : <KeyRound size={15} />} Dekripsi file</button></div>
    {decryptError && <p className="crypto-error">{decryptError}</p>}
    {decrypted && <div className="crypto-decrypted-card"><div><CheckCircle2 size={18} /><div><strong>Dekripsi berhasil</strong><small>File sudah kembali menjadi PNG yang dapat dibuka dan disimpan.</small></div></div><img src={decryptedPreview} alt={decrypted.filename} /><div className="crypto-decrypted-details"><span>Nama asli</span><strong>{decrypted.filename}</strong><span>Ukuran hasil</span><strong>{(decrypted.blob.size / 1024).toFixed(2)} KB</strong><span>MIME type</span><strong>{decrypted.blob.type || 'image/png'}</strong></div><button className="button-primary" onClick={() => downloadBlob(decrypted.blob, decrypted.filename)}><Download size={15} /> Simpan gambar hasil dekripsi</button></div>}
    <div className="crypto-local-notice"><ShieldCheck size={17} /><p>Uji gambar biasa dijalankan di browser. Untuk dekripsi AES, file .enc dikirim ke Edge Function melalui koneksi terautentikasi dan dibuka sementara di memori server. Hasil PNG diterima browser dan tidak dimasukkan otomatis ke galeri Drive.</p></div>
  </div>
}

function EncryptedDriveLab() {
  const [assets, setAssets] = useState<ProtectedImageAsset[]>([])
  const [loading, setLoading] = useState(false)
  const [openingId, setOpeningId] = useState('')
  const [preview, setPreview] = useState('')
  const [selected, setSelected] = useState<ProtectedImageAsset | null>(null)
  const [error, setError] = useState('')

  const refresh = async () => {
    setLoading(true); setError('')
    try { setAssets(await listProtectedImages()) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Gagal memuat daftar Google Drive.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void refresh() }, [])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  const openPreview = async (asset: ProtectedImageAsset) => {
    setOpeningId(asset.id); setError('')
    if (preview) URL.revokeObjectURL(preview)
    setPreview(''); setSelected(null)
    try { setPreview(await fetchProtectedImage(asset.id)); setSelected(asset) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Dekripsi foto gagal.') }
    finally { setOpeningId('') }
  }

  return <div className="crypto-module">
    <div className="crypto-module-heading"><div><span className="eyebrow-mini">GOOGLE DRIVE ASSET LIBRARY</span><h3>Galeri file terenkripsi</h3><p>Nama normal didekripsi dari metadata Supabase ketika galeri dimuat. Klik preview untuk mengambil dan mendekripsi gambar sementara.</p></div><span className="crypto-algo-pill">SERVER DECRYPT</span></div>
    <div className="crypto-info-grid"><div><strong>Penyimpanan</strong><p>Folder Drive berisi UUID.enc, bukan nama asli ataupun data PNG terbuka.</p></div><div><strong>Metadata</strong><p>Nama file normal tersimpan sebagai ciphertext AES-GCM di Supabase.</p></div><div><strong>Pratinjau</strong><p>Gambar didekripsi di backend saat diminta, lalu dikirim sebagai blob ke browser admin.</p></div></div>
    <div className="crypto-actions"><RefreshButton className="button-primary" size={15} loading={loading} onClick={refresh} label="Muat galeri Drive" /><span>{assets.length} gambar terdaftar di Ghardecia</span></div>
    {error && <p className="crypto-error">{error}</p>}
    {assets.length ? <div className="crypto-drive-gallery">{assets.map((asset) => <article className={selected?.id === asset.id ? 'crypto-drive-card selected' : 'crypto-drive-card'} key={asset.id}><div className="crypto-drive-card-preview">{selected?.id === asset.id && preview ? <img src={preview} alt={asset.filename} /> : <LockKeyhole size={23} />}</div><div><strong>{asset.filename}</strong><small>{(asset.byte_size / 1024).toFixed(1)} KB · {new Date(asset.created_at).toLocaleString('id-ID')}</small><code>{asset.id}.enc</code></div><button className="button-outline compact" onClick={() => void openPreview(asset)} disabled={openingId === asset.id}>{openingId === asset.id ? <LoaderCircle size={14} className="spin" /> : <KeyRound size={14} />} Dekripsi & lihat</button></article>)}</div> : !loading && !error ? <div className="crypto-steg-placeholder secure-empty"><LockKeyhole size={26} /><strong>Belum ada file terenkripsi</strong><span>Gunakan langkah Proses Gambar dan simpan file .enc ke Drive.</span></div> : null}
    {preview && selected && <div className="secure-decrypted-preview"><div><strong>Pratinjau hasil dekripsi</strong><span>{selected.filename} · {selected.mime_type}</span></div><img src={preview} alt={selected.filename} /><a className="button-outline crypto-download" href={preview} download={selected.filename}><Download size={15} /> Simpan gambar normal</a></div>}
    <div className="crypto-warning"><ShieldCheck size={17} /><p><strong>Catatan galeri:</strong> galeri hanya menampilkan aset yang dibuat melalui Crypto Lab dan tercatat di Supabase, bukan semua file manual dalam folder Drive. Pilih aset di sini untuk dipakai sebagai foto produk.</p></div>
  </div>
}

let activeScrollLocks = 0

function useScrollLock(active: boolean) {
  const lenis = useLenis()
  useEffect(() => {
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

function getCustomerProductMeta(category: string) {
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

function ProductDetailModal({ product, inCartQty, onClose, onAddQuantity }: {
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
            <img src={productImageSource(product.image_url)} alt={product.name} />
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

function CatalogSortDropdown({ value, onChange }: {
  value: SortOption
  onChange: (value: SortOption) => void
}) {
  const [open, setOpen] = useState(false)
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
      {open && (
        <ul className="catalog-sort-menu" role="listbox" aria-label="Pilihan urutan produk">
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

function RefreshButton({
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

type AdminPreviewStatus = 'all' | 'visible' | 'hidden' | 'empty'

function AdminProductsPreviewPage({ products, loading, onReload, onBackToAdmin }: {
  products: Product[]
  loading: boolean
  onReload: () => Promise<void>
  onBackToAdmin: () => void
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
          <button type="button" className="button-outline" onClick={onBackToAdmin}>
            <ShieldCheck size={15} /> Dashboard admin
          </button>
        </div>
      </div>

      <div className="admin-preview-toolbar">
        <div className="admin-preview-statuses" role="tablist" aria-label="Filter status produk">
          <button type="button" className={statusFilter === 'all' ? 'admin-status-pill active' : 'admin-status-pill'} onClick={() => setStatusFilter('all')}>
            Semua <span>{counts.all}</span>
          </button>
          <button type="button" className={statusFilter === 'visible' ? 'admin-status-pill active' : 'admin-status-pill'} onClick={() => setStatusFilter('visible')}>
            Tampil <span>{counts.visible}</span>
          </button>
          <button type="button" className={statusFilter === 'hidden' ? 'admin-status-pill active' : 'admin-status-pill'} onClick={() => setStatusFilter('hidden')}>
            Disembunyikan <span>{counts.hidden}</span>
          </button>
          <button type="button" className={statusFilter === 'empty' ? 'admin-status-pill active' : 'admin-status-pill'} onClick={() => setStatusFilter('empty')}>
            Stok habis <span>{counts.empty}</span>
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
                <img src={productImageSource(product.image_url)} alt={product.name} loading="lazy" />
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

function AdminProductReviewModal({ product, onClose }: {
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
            <img src={productImageSource(product.image_url)} alt={product.name} />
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

function MenuPage({ products, loading, onReload, onAdd, onInspect, onBackHome }: {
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
            Semua <span>{counts.all}</span>
          </button>
          <button type="button" className={statusFilter === 'featured' ? 'menu-filter-pill active' : 'menu-filter-pill'} onClick={() => setStatusFilter('featured')}>
            Favorit <span>{counts.featured}</span>
          </button>
          <button type="button" className={statusFilter === 'ready' ? 'menu-filter-pill active' : 'menu-filter-pill'} onClick={() => setStatusFilter('ready')}>
            Tersedia <span>{counts.ready}</span>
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

function slugify(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || `product-${Date.now()}`
}

export default App
