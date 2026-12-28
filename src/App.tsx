import type { ToastState } from './app-types'
import { categories, deliveryFee } from './constants'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type Session } from '@supabase/supabase-js'
import { useLenis } from 'lenis/react'
import { ArrowLeft, ArrowRight, ArrowUpRight, CakeSlice, CheckCircle2, CircleHelp, Clock3, Heart, Instagram, LoaderCircle, LogOut, Menu, Search, ShoppingBag, ArrowUp, Sparkles, Star, Truck, UserRound, X, Wheat } from 'lucide-react'
import { supabase, isSupabaseConfigured } from './lib/supabase'
import { shortOrderId } from './lib/format'
import { productImageSource } from './lib/secure-media'
import { type CartLine, type Product, type Profile } from './types'
import { AdminTopbar, ConfirmDialog, ThemeToggle, ValueItem, ProductCard, ImageWithPlaceholder } from './features/shared'
import { LoginPage } from './features/auth'
import { CartDrawer, CheckoutModal } from './features/cart'
import { OrdersPage } from './features/orders'
import { AdminPage } from './features/admin'
import { AdminProductsPreviewPage, CatalogSortDropdown, MenuPage, ProductDetailModal } from './features/catalog'

type Page = 'shop' | 'login' | 'orders' | 'admin' | 'admin-products' | 'menu'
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
  const mainContentRef = useRef<HTMLElement | null>(null)
  const animatedPageRef = useRef<Page | null>(null)

  useEffect(() => {
    const previousPage = animatedPageRef.current
    animatedPageRef.current = page
    if (previousPage === null || previousPage === page) return
    const element = mainContentRef.current
    if (!element || typeof element.animate !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // Anchor navigation scrolls while the page content is being replaced.
    // Keep that transition opacity-only so the target position never moves under Lenis.
    const keyframes = pendingScrollRef.current
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0)' }]
    const animation = element.animate(
      keyframes,
      { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    )
    return () => animation.cancel()
  }, [page])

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
  const [bootMinimumElapsed, setBootMinimumElapsed] = useState(false)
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
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false)
  const [logoutPending, setLogoutPending] = useState(false)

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
    const timer = window.setTimeout(() => setBootMinimumElapsed(true), 1500)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!authReady || !bootMinimumElapsed || productsLoading) return
    const overlay = document.getElementById('app-boot-overlay')
    if (!overlay) return
    let removeTimer = 0
    const frame = window.requestAnimationFrame(() => {
      overlay.classList.add('is-hidden')
      removeTimer = window.setTimeout(() => overlay.remove(), 480)
    })
    return () => {
      window.cancelAnimationFrame(frame)
      if (removeTimer) window.clearTimeout(removeTimer)
    }
  }, [authReady, bootMinimumElapsed, productsLoading])

  useEffect(() => {
    let alive = true
    const init = async () => {
      try {
        const { data } = await supabase.auth.getSession()
        if (!alive) return
        setSession(data.session)
        if (data.session?.user) await loadProfile(data.session.user.id)
      } catch {
        if (alive) {
          setSession(null)
          setProfile(null)
        }
      } finally {
        if (alive) setAuthReady(true)
      }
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

  const requestSignOut = () => setLogoutConfirmOpen(true)

  const confirmSignOut = async () => {
    if (logoutPending) return
    setLogoutPending(true)
    try {
      await handleSignOut()
      setLogoutConfirmOpen(false)
    } finally {
      setLogoutPending(false)
    }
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
      // Stop any in-flight anchor animation before starting a new destination.
      lenis.reset()
      lenis.scrollTo(0, { duration: 0.65 })
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }, [lenis])

  const scrollToSection = useCallback((id: string) => {
    const target = document.getElementById(id)
    if (!target) return

    if (lenis) {
      // Use the root scroll-padding once; avoid a second corrective jump at the end.
      lenis.reset()
      lenis.scrollTo(target, {
        duration: 0.78,
        easing: (progress) => 1 - Math.pow(1 - progress, 4),
      })
      return
    }

    const scrollPaddingTop = Number.parseFloat(
      window.getComputedStyle(document.documentElement).scrollPaddingTop,
    ) || 0
    const targetTop = target.getBoundingClientRect().top + window.scrollY - scrollPaddingTop
    window.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' })
  }, [lenis])

  const navigateToSection = useCallback((id: string) => {
    setMobileMenuOpen(false)
    if (page !== 'shop') {
      lenis?.reset()
      pendingScrollRef.current = id
      setPage('shop')
      return
    }
    pendingScrollRef.current = null
    scrollToSection(id)
  }, [lenis, page, scrollToSection])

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
      lenis?.reset()
      let secondFrame = 0
      const firstFrame = window.requestAnimationFrame(() => {
        secondFrame = window.requestAnimationFrame(() => scrollToSection(sectionId))
      })
      return () => {
        window.cancelAnimationFrame(firstFrame)
        if (secondFrame) window.cancelAnimationFrame(secondFrame)
      }
    }
    if (changed) {
      if (lenis) {
        // A route change must not inherit a scroll animation from the previous page.
        lenis.reset()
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
          onSignOut={requestSignOut}
          onStorefront={() => setPage('admin-products')}
          onAdmin={() => setPage('admin')}
          isPreview={isAdminPreview}
        />
      ) : !isLoginView ? (
      <header className={`site-header ${scrolled ? 'scrolled' : ''}`}>
        <div className="header-inner">
          <button className="brand" onClick={() => { goHome(); if (page === 'shop') scrollToTop() }} aria-label="Ghardecia Bakery beranda">
            <span className="brand-mark"><Wheat size={19} strokeWidth={1.6} /></span>
            <span className="brand-word"><strong>ghardecia</strong><small>BAKERY</small></span>
          </button>
          <nav className={`main-nav ${mobileMenuOpen ? 'open' : ''}`} aria-label="Navigasi utama">
            <button className={page === 'shop' ? 'nav-link active' : 'nav-link'} onClick={() => { goHome(); if (page === 'shop') scrollToTop() }}>Beranda</button>
            <button className="nav-link" onClick={() => navigateToSection('catalog')}>Menu Kami</button>
            <button className={page === 'menu' ? 'nav-link active' : 'nav-link'} onClick={goToMenu}>Semua Menu</button>
            {session && !isAdmin && <button className={page === 'orders' ? 'nav-link active' : 'nav-link'} onClick={() => { setPage('orders'); setMobileMenuOpen(false) }}>Pesanan Saya</button>}
            {profile?.role === 'admin' && <button className={page === 'admin' ? 'nav-link active' : 'nav-link'} onClick={() => { setPage('admin'); setMobileMenuOpen(false) }}>Admin</button>}
            {session ? (
              <button className="nav-link mobile-only-action" onClick={() => { setMobileMenuOpen(false); requestSignOut() }}><LogOut size={15} /> Keluar</button>
            ) : (
              <button className="nav-link mobile-only-action" onClick={goToLogin}><UserRound size={15} /> Masuk</button>
            )}
          </nav>
          <div className="header-actions">
            <ThemeToggle />
            <button className="icon-button cart-trigger" onClick={() => setCartOpen(true)} aria-label="Buka keranjang">
              <ShoppingBag size={18} />{cartCount > 0 && <span className="cart-count">{cartCount}</span>}
            </button>
            {session ? (
              <div className="account-action">
                <button className="account-pill" onClick={() => profile?.role === 'admin' ? setPage('admin') : setPage('orders')}>
                  <span className="avatar"><UserRound size={14} /></span><span className="account-name">{profile?.full_name?.split(' ')[0] ?? 'Akun'}</span>
                </button>
                <button className="icon-button signout-button" title="Keluar" aria-label="Keluar" onClick={requestSignOut}><LogOut size={16} /></button>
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

      <main ref={mainContentRef}>
        {page === 'shop' && !isAdmin && (
          <>
            <section className="hero-section">
              <div className="hero-copy">
                <div className="eyebrow"><span /> THE LITTLE JOY IN EVERY BITE</div>
                <h1>Hangat dari oven,<br /><em>dekat di hati.</em></h1>
                <p>Roti lembut dengan taburan keju melimpah dan donat dengan aneka topping favorit, seperti meses, cokelat, kacang, dan gula salju, serta pilihan krim matcha dan kopi. Dibuat segar dengan tekstur empuk dan rasa yang memanjakan.</p>
                <div className="hero-actions">
                  <button className="button-primary" onClick={() => navigateToSection('catalog')}>Jelajahi Menu <ArrowRight size={16} /></button>
                  <span className="hero-note"><span className="hero-note-icon"><Heart size={13} fill="currentColor" /></span> Freshly baked with love</span>
                </div>
                <div className="hero-trust"><div className="trust-avatars"><span>G</span><span>B</span><span>♡</span></div><div><strong>Small batch, big love</strong><small>Dibuat segar untuk setiap momen</small></div></div>
              </div>
              <div className="hero-visual">
                <div className="hero-image-wrap"><ImageWithPlaceholder src={productImageSource("ghardecia-asset:19777b64-8a59-4101-8997-1b1eb59be950")} alt="Aneka roti lembut Ghardecia dengan topping pilihan" loading="eager" fetchPriority="high" fallbackLabel="Foto utama Ghardecia belum tersedia" /></div>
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
              <div className="story-image"><ImageWithPlaceholder src={productImageSource("ghardecia-asset:b3e40ce6-b6be-412c-b9af-5166e6fef4d7")} alt="Roti lembut Ghardecia dengan taburan keju melimpah" loading="lazy" fallbackLabel="Foto cerita Ghardecia belum tersedia" /><span className="story-image-tag">A LITTLE HAPPINESS</span></div>
              <div className="story-copy"><div className="eyebrow"><span /> OUR LITTLE STORY</div><h2>Roti lembut dan donat,<br /><em>penuh topping favorit.</em></h2><p>Dari roti empuk bertabur keju hingga donat dengan pilihan meses, cokelat, kacang, dan gula salju, dilengkapi pilihan krim matcha dan kopi. Setiap sajian dibuat dengan tekstur lembut dan topping melimpah agar setiap gigitan terasa istimewa.</p><div className="signature">Made with love <span>♡</span></div><button className="text-link" onClick={() => navigateToSection('catalog')}>Temukan menu kami <ArrowUpRight size={15} /></button></div>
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
              <div className="auth-standalone-brand" aria-label="Ghardecia Bakery">
                <span className="brand-mark"><Wheat size={20} strokeWidth={1.6} /></span>
                <span className="brand-word"><strong>ghardecia</strong><small>BAKERY</small></span>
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
        {isAdminPreview && <AdminProductsPreviewPage products={products} loading={productsLoading} onReload={loadProducts} />}
      </main>

      {!hideSiteChrome && (
      <footer className="site-footer">
        <div className="footer-main">
          <div className="footer-brand">
            <div className="brand"><span className="brand-mark"><Wheat size={19} /></span><span className="brand-word"><strong>ghardecia</strong><small>BAKERY</small></span></div>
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
      <ConfirmDialog open={logoutConfirmOpen} title="Keluar dari akun?" description="Kamu akan keluar dari sesi Ghardecia pada perangkat ini. Lanjutkan?" confirmLabel="Ya, keluar" busyLabel="Sedang keluar..." busy={logoutPending} variant="neutral" icon={LogOut} onConfirm={confirmSignOut} onCancel={() => { if (!logoutPending) setLogoutConfirmOpen(false) }} />
      {toast && <div className={`toast toast-${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'} aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}><span className="toast-icon">{toast.tone === 'success' ? <CheckCircle2 size={17} /> : toast.tone === 'error' ? <CircleHelp size={17} /> : <Sparkles size={17} />}</span>{toast.message}<button onClick={() => setToast(null)} aria-label="Tutup"><X size={15} /></button></div>}
    </div>
  )
}



export default App
