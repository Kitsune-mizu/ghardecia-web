import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  ArrowRight, ArrowUpRight, Banknote, CakeSlice,
  Check, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, Clock3,
  CreditCard, FileCheck2, Heart, Instagram, LoaderCircle, LockKeyhole,
  LogIn, LogOut, Menu, Minus, Package, Plus, Search, ShieldCheck, ShoppingBag,
  ShoppingBasket, SlidersHorizontal, Sparkles, Star, Store, Trash2, Truck, UserRound,
  ImagePlus, KeyRound, Download, X, Wheat, type LucideIcon,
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

type Page = 'shop' | 'login' | 'orders' | 'admin'
type ToastState = { message: string; tone: 'success' | 'error' | 'info' } | null

function App() {
  const [page, setPage] = useState<Page>('shop')
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [products, setProducts] = useState<Product[]>([])
  const [productsLoading, setProductsLoading] = useState(true)
  const [cart, setCart] = useState<CartLine[]>([])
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
    if (page === 'admin' && profile?.role !== 'admin') setPage('shop')
    if (page === 'orders' && !session) setPage('login')
  }, [page, profile, session])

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

  const isAdminWorkspace = page === 'admin' && profile?.role === 'admin'

  return (
    <div className={`app-shell ${isAdminWorkspace ? 'app-shell-admin' : ''}`}>
      {!isAdminWorkspace && (
        <div className="announcement"><Sparkles size={13} /> Freshly baked every day <span className="announcement-dot">·</span> Made with love in Banjaran</div>
      )}
      {isAdminWorkspace ? (
        <AdminTopbar profile={profile} onSignOut={handleSignOut} onStorefront={() => setPage('shop')} />
      ) : (
      <header className="site-header">
        <div className="header-inner">
          <button className="brand" onClick={goHome} aria-label="Ghardecia Bakery beranda">
            <span className="brand-mark"><Wheat size={22} strokeWidth={1.6} /></span>
            <span className="brand-word"><strong>ghardecia</strong><small>BAKERY & PASTRY</small></span>
          </button>
          <nav className={`main-nav ${mobileMenuOpen ? 'open' : ''}`}>
            <button className={page === 'shop' ? 'nav-link active' : 'nav-link'} onClick={goHome}>Beranda</button>
            <button className="nav-link" onClick={() => { goHome(); document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' }) }}>Menu Kami</button>
            {session && <button className={page === 'orders' ? 'nav-link active' : 'nav-link'} onClick={() => { setPage('orders'); setMobileMenuOpen(false) }}>Pesanan Saya</button>}
            {profile?.role === 'admin' && <button className={page === 'admin' ? 'nav-link active' : 'nav-link'} onClick={() => { setPage('admin'); setMobileMenuOpen(false) }}>Admin</button>}
          </nav>
          <div className="header-actions">
            <button className="icon-button cart-trigger" onClick={() => setCartOpen(true)} aria-label="Buka keranjang">
              <ShoppingBag size={19} />{cartCount > 0 && <span className="cart-count">{cartCount}</span>}
            </button>
            {session ? (
              <div className="account-action">
                <button className="account-pill" onClick={() => profile?.role === 'admin' ? setPage('admin') : setPage('orders')}>
                  <span className="avatar"><UserRound size={15} /></span><span className="account-name">{profile?.full_name?.split(' ')[0] ?? 'Akun'}</span>
                </button>
                <button className="icon-button signout-button" title="Keluar" onClick={handleSignOut}><LogOut size={17} /></button>
              </div>
            ) : <button className="login-button" onClick={goToLogin}><UserRound size={16} /> Masuk</button>}
            <button className="mobile-menu-button" onClick={() => setMobileMenuOpen((open) => !open)} aria-label="Menu"><Menu size={21} /></button>
          </div>
        </div>
      </header>
      )}
      {!isSupabaseConfigured && (
        <div className="setup-banner"><CircleHelp size={17} /> Supabase belum terhubung. Salin <code>.env.example</code> menjadi <code>.env</code> dan isi local anon key sebelum menjalankan fitur database.</div>
      )}

      <main>
        {page === 'shop' && (
          <>
            <section className="hero-section">
              <div className="hero-copy">
                <div className="eyebrow"><span /> THE LITTLE JOY IN EVERY BITE</div>
                <h1>Hangat dari oven,<br /><em>dekat di hati.</em></h1>
                <p>Roti dan pastry pilihan yang dibuat dengan sepenuh hati. Temukan rasa favoritmu, dan jadikan hari terasa lebih istimewa.</p>
                <div className="hero-actions">
                  <button className="button-primary" onClick={() => document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' })}>Jelajahi Menu <ArrowRight size={17} /></button>
                  <span className="hero-note"><span className="hero-note-icon"><Heart size={14} fill="currentColor" /></span> Freshly baked with love</span>
                </div>
                <div className="hero-trust"><div className="trust-avatars"><span>G</span><span>B</span><span>♡</span></div><div><strong>Small batch, big love</strong><small>Dibuat segar untuk setiap momen</small></div></div>
              </div>
              <div className="hero-visual">
                <div className="hero-image-wrap"><img src="https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=1200&q=90" alt="Aneka roti segar dari oven" /></div>
                <div className="hero-sticker"><span>BAKED</span><strong>with</strong><span>♡ LOVE ♡</span></div>
                <div className="hero-float-card"><span className="float-card-icon"><Star size={15} fill="currentColor" /></span><div><strong>Freshly made</strong><small>Setiap hari untukmu</small></div></div>
                <span className="hero-spark hero-spark-one">✳</span><span className="hero-spark hero-spark-two">✳</span>
              </div>
            </section>

            <section className="value-strip">
              <ValueItem icon={Wheat} title="Bahan pilihan" description="Kualitas jadi prioritas" />
              <ValueItem icon={Clock3} title="Fresh setiap hari" description="Dipanggang dengan cinta" />
              <ValueItem icon={Heart} title="Dibuat sepenuh hati" description="Untuk momen terbaikmu" />
              <ValueItem icon={Truck} title="Siap diantar" description="Praktis sampai rumah" />
            </section>

            <section className="catalog-section section-wrap" id="catalog">
              <div className="section-heading">
                <div><div className="eyebrow"><span /> SOMETHING DELICIOUS</div><h2>Temukan <em>favoritmu.</em></h2><p>Setiap gigitan punya cerita. Pilih yang paling kamu suka.</p></div>
                <div className="catalog-search"><Search size={17} /><input aria-label="Cari produk" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Cari roti favorit..." /><SlidersHorizontal size={16} /></div>
              </div>
              <div className="category-row">
                {categories.map((category) => <button key={category} onClick={() => setSelectedCategory(category)} className={selectedCategory === category ? 'category-chip selected' : 'category-chip'}>{category}</button>)}
              </div>
              {productsLoading ? <div className="loading-products"><LoaderCircle className="spin" size={23} /> Menyiapkan menu terbaik...</div> : filteredProducts.length ? (
                <div className="product-grid">
                  {filteredProducts.map((product, index) => <ProductCard key={product.id} product={product} index={index} onAdd={addToCart} />)}
                </div>
              ) : (
                <div className="empty-products"><div className="empty-icon"><CakeSlice size={25} /></div><h3>{products.length ? 'Belum ada produk yang cocok' : 'Menu sedang disiapkan'}</h3><p>{products.length ? 'Coba kata kunci atau kategori lain.' : 'Pastikan Supabase lokal sudah berjalan dan data seed sudah dimasukkan.'}</p></div>
              )}
              <div className="catalog-bottom"><span>Showing <strong>{filteredProducts.length}</strong> delicious treats</span><button onClick={() => { setSelectedCategory('Semua'); setSearchQuery('') }}>Lihat semua menu <ArrowRight size={15} /></button></div>
            </section>

            <section className="story-section">
              <div className="story-image"><img src="https://images.unsplash.com/photo-1555507036-ab1f4038808a?auto=format&fit=crop&w=1100&q=85" alt="Pastry yang baru dipanggang" /><span className="story-image-tag">A LITTLE HAPPINESS</span></div>
              <div className="story-copy"><div className="eyebrow"><span /> OUR LITTLE STORY</div><h2>Bukan sekadar roti,<br /><em>ini tentang rasa.</em></h2><p>Kami percaya hal sederhana bisa membawa kebahagiaan. Dari aroma roti yang baru matang hingga gigitan pertama yang lembut, setiap produk dibuat untuk menghadirkan momen kecil yang berarti.</p><div className="signature">Made with love <span>♡</span></div><button className="text-link" onClick={() => document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' })}>Temukan menu kami <ArrowUpRight size={16} /></button></div>
            </section>

            <section className="quote-section"><span className="quote-mark">“</span><p>Good things take time.<br /><em>Great bread takes love.</em></p><div className="quote-rule" /><span className="quote-caption">A LITTLE NOTE FROM GHARDECIA</span></section>
          </>
        )}

        {page === 'login' && <LoginPage onSuccess={(nextProfile) => { setProfile(nextProfile); setPage(nextProfile.role === 'admin' ? 'admin' : 'shop') }} notify={notify} />}
        {page === 'orders' && session && <OrdersPage notify={notify} />}
        {page === 'admin' && profile?.role === 'admin' && <AdminPage products={products} reloadProducts={loadProducts} notify={notify} />}
      </main>

      {!isAdminWorkspace && (
      <footer className="site-footer">
        <div className="footer-main"><div className="footer-brand"><div className="brand"><span className="brand-mark"><Wheat size={22} /></span><span className="brand-word"><strong>ghardecia</strong><small>BAKERY & PASTRY</small></span></div><p>A little happiness, freshly baked for you. Terima kasih sudah menjadi bagian dari cerita kami.</p><a className="instagram-link" href="https://www.instagram.com/ghardeciabakery/" target="_blank" rel="noreferrer"><Instagram size={17} /> @ghardeciabakery</a></div><div className="footer-links"><strong>Explore</strong><button onClick={goHome}>Beranda</button><button onClick={() => { goHome(); document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' }) }}>Menu Kami</button>{session && <button onClick={() => setPage('orders')}>Pesanan Saya</button>}</div><div className="footer-contact"><strong>Say hello</strong><p>Freshly baked, made with love.<br />Bekasi, Indonesia</p><span>Mon — Sun · 08.00 — 17.00</span></div><div className="footer-note">Baked for your little moments <span>♡</span></div></div>
        <div className="footer-bottom"><span>© {new Date().getFullYear()} Ghardecia Bakery. Made with love.</span><span>Freshly baked · Always delightful</span></div>
      </footer>
      )}

      {!isAdminWorkspace && cartOpen && <CartDrawer cart={cart} onClose={() => setCartOpen(false)} onChange={updateCartQuantity} onCheckout={() => { setCartOpen(false); setCheckoutOpen(true) }} />}
      {!isAdminWorkspace && checkoutOpen && <CheckoutModal cart={cart} subtotal={cartSubtotal} fee={cartSubtotal >= 150000 ? 0 : deliveryFee} pending={pending} onClose={() => setCheckoutOpen(false)} onSubmit={placeOrder} />}
      {toast && <div className={`toast toast-${toast.tone}`}><span className="toast-icon">{toast.tone === 'success' ? <CheckCircle2 size={17} /> : toast.tone === 'error' ? <CircleHelp size={17} /> : <Sparkles size={17} />}</span>{toast.message}<button onClick={() => setToast(null)} aria-label="Tutup"><X size={15} /></button></div>}
      {!authReady && <div className="boot-overlay"><div className="boot-mark"><Wheat size={26} /></div><span>ghardecia</span><LoaderCircle size={19} className="spin" /></div>}
    </div>
  )
}


function AdminTopbar({ profile, onSignOut, onStorefront }: {
  profile: Profile | null
  onSignOut: () => Promise<void>
  onStorefront: () => void
}) {
  return (
    <header className="admin-topbar">
      <div className="admin-topbar-inner">
        <div className="admin-topbar-brand">
          <span className="brand-mark"><Wheat size={22} strokeWidth={1.6} /></span>
          <span className="brand-word"><strong>ghardecia</strong><small>BAKERY & PASTRY</small></span>
          <span className="admin-brand-divider" />
          <span className="admin-brand-context"><strong>ADMIN CONSOLE</strong><small>Store operations</small></span>
        </div>
        <div className="admin-topbar-actions">
          <span className="admin-topbar-state"><span /> Workspace aktif</span>
          <div className="admin-topbar-user">
            <span className="avatar"><UserRound size={15} /></span>
            <span><strong>{profile?.full_name ?? 'Administrator'}</strong><small>Administrator</small></span>
          </div>
          <button className="admin-topbar-store" onClick={onStorefront}><Store size={15} /> Lihat toko</button>
          <button className="admin-topbar-logout" onClick={() => void onSignOut()}><LogOut size={15} /> Keluar</button>
        </div>
      </div>
    </header>
  )
}

function ValueItem({ icon: Icon, title, description }: { icon: LucideIcon; title: string; description: string }) {
  return <div className="value-item"><span className="value-icon"><Icon size={19} strokeWidth={1.7} /></span><div><strong>{title}</strong><small>{description}</small></div></div>
}

function ProductCard({ product, index, onAdd }: { product: Product; index: number; onAdd: (product: Product) => void }) {
  return (
    <article className="product-card" style={{ animationDelay: `${index * 55}ms` }}>
      <div className="product-image-wrap">
        <img src={productImageSource(product.image_url)} alt={product.name} loading="lazy" />
        {product.is_featured && <span className="product-tag"><Sparkles size={11} /> FAVORITE</span>}
        <button className="quick-add" onClick={() => onAdd(product)} disabled={product.stock < 1} aria-label={`Tambah ${product.name}`}><Plus size={19} /></button>
        {product.stock < 1 && <span className="sold-overlay">Sold out</span>}
      </div>
      <div className="product-content"><div className="product-category">{product.category}</div><div className="product-name-row"><h3>{product.name}</h3><span className="product-price">{formatRupiah(product.price)}</span></div><p>{product.description}</p><div className="product-bottom"><span><span className="stock-dot" /> {product.stock > 0 ? `Ready · ${product.stock} left` : 'Out of stock'}</span><button onClick={() => onAdd(product)} disabled={product.stock < 1}>Add to bag <ArrowUpRight size={14} /></button></div></div>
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

function CartDrawer({ cart, onClose, onChange, onCheckout }: { cart: CartLine[]; onClose: () => void; onChange: (id: string, quantity: number) => void; onCheckout: () => void }) {
  const subtotal = cart.reduce((sum, line) => sum + line.product.price * line.quantity, 0)
  const fee = subtotal >= 150000 ? 0 : subtotal > 0 ? deliveryFee : 0
  return <div className="modal-backdrop drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><aside className="cart-drawer"><div className="drawer-head"><div><span className="eyebrow-mini">YOUR LITTLE TREATS</span><h2>Shopping bag <span>({cart.reduce((sum, line) => sum + line.quantity, 0)})</span></h2></div><button className="icon-button" onClick={onClose}><X size={19} /></button></div>{cart.length ? <><div className="drawer-items">{cart.map((line) => <div className="drawer-item" key={line.product.id}><img src={productImageSource(line.product.image_url)} alt={line.product.name} /><div className="drawer-item-info"><strong>{line.product.name}</strong><small>{formatRupiah(line.product.price)}</small><div className="qty-control"><button onClick={() => onChange(line.product.id, line.quantity - 1)}><Minus size={13} /></button><span>{line.quantity}</span><button onClick={() => onChange(line.product.id, line.quantity + 1)} disabled={line.quantity >= line.product.stock}><Plus size={13} /></button></div></div><div className="drawer-item-total">{formatRupiah(line.product.price * line.quantity)}<button onClick={() => onChange(line.product.id, 0)} aria-label="Hapus item"><Trash2 size={14} /></button></div></div>)}</div><div className="drawer-summary"><div><span>Subtotal</span><strong>{formatRupiah(subtotal)}</strong></div><div><span>Delivery</span><strong>{fee ? formatRupiah(fee) : 'FREE'}</strong></div>{subtotal < 150000 && <p><Truck size={14} /> Belanja {formatRupiah(150000 - subtotal)} lagi untuk gratis ongkir.</p>}<div className="drawer-total"><span>Total</span><strong>{formatRupiah(subtotal + fee)}</strong></div><button className="button-primary checkout-button" onClick={onCheckout}>Lanjut checkout <ArrowRight size={17} /></button><span className="secure-note"><LockKeyhole size={12} /> Secure checkout · Freshly packed for you</span></div></> : <div className="cart-empty"><div className="empty-icon"><ShoppingBasket size={26} /></div><h3>Your bag is feeling light.</h3><p>Tambahkan sedikit kebahagiaan dari menu kami.</p><button className="button-primary" onClick={onClose}>Explore menu <ArrowRight size={16} /></button></div>}</aside></div>
}

function CheckoutModal({ cart, subtotal, fee, pending, onClose, onSubmit }: { cart: CartLine[]; subtotal: number; fee: number; pending: boolean; onClose: () => void; onSubmit: (details: { customerName: string; phone: string; address: string; notes: string; paymentMethod: 'transfer' | 'cod' }) => void }) {
  const [customerName, setCustomerName] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [notes, setNotes] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<'transfer' | 'cod'>('transfer')
  const submit = (event: FormEvent) => { event.preventDefault(); onSubmit({ customerName, phone, address, notes, paymentMethod }) }
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !pending) onClose() }}><div className="checkout-modal"><div className="modal-title-row"><div><span className="eyebrow-mini">ONE LAST STEP</span><h2>Complete your order</h2></div><button className="icon-button" onClick={onClose} disabled={pending}><X size={19} /></button></div><div className="checkout-layout"><form className="checkout-form" onSubmit={submit}><label>Nama penerima</label><input value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder="Nama lengkap" minLength={2} required /><label>Nomor WhatsApp</label><input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="08xxxxxxxxxx" minLength={8} required /><label>Alamat pengiriman</label><textarea value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Nama jalan, nomor rumah, kecamatan, kota..." minLength={8} rows={3} required /><label>Catatan (opsional)</label><textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Contoh: jangan terlalu manis, pagar warna putih..." rows={2} /><label>Metode pembayaran</label><div className="payment-options"><button type="button" className={paymentMethod === 'transfer' ? 'payment-option active' : 'payment-option'} onClick={() => setPaymentMethod('transfer')}><CreditCard size={17} /><span>Transfer bank<small>Konfirmasi manual</small></span>{paymentMethod === 'transfer' && <CheckCircle2 size={16} />}</button><button type="button" className={paymentMethod === 'cod' ? 'payment-option active' : 'payment-option'} onClick={() => setPaymentMethod('cod')}><Banknote size={17} /><span>Bayar di tempat<small>Cash on delivery</small></span>{paymentMethod === 'cod' && <CheckCircle2 size={16} />}</button></div><button className="button-primary place-order-button" type="submit" disabled={pending}>{pending ? <LoaderCircle className="spin" size={17} /> : <LockKeyhole size={16} />} Buat pesanan <ArrowRight size={16} /></button><span className="secure-note"><ShieldCheck size={13} /> Pesanan diverifikasi dengan SHA-256 integrity hash.</span></form><div className="checkout-summary"><h3>Order summary <span>{cart.length} items</span></h3>{cart.map((line) => <div className="checkout-product" key={line.product.id}><img src={productImageSource(line.product.image_url)} alt={line.product.name} /><div><strong>{line.product.name}</strong><small>{line.quantity} × {formatRupiah(line.product.price)}</small></div><b>{formatRupiah(line.quantity * line.product.price)}</b></div>)}<div className="summary-line"><span>Subtotal</span><b>{formatRupiah(subtotal)}</b></div><div className="summary-line"><span>Delivery</span><b>{fee === 0 ? 'FREE' : formatRupiah(fee)}</b></div><div className="summary-line summary-grand"><span>Total</span><b>{formatRupiah(subtotal + fee)}</b></div><div className="checkout-delivery-note"><Truck size={16} /> Free delivery for orders above Rp150.000</div></div></div></div></div>
}

function OrdersPage({ notify }: { notify: (message: string, tone?: NonNullable<ToastState>['tone']) => void }) {
  const [orders, setOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const [checking, setChecking] = useState<string | null>(null)
  const [verified, setVerified] = useState<Record<string, boolean>>({})
  const load = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase.from('orders').select('*, order_items(*)').order('created_at', { ascending: false })
    if (error) notify(error.message, 'error')
    setOrders((data ?? []) as Order[])
    setLoading(false)
  }, [notify])
  useEffect(() => { void load() }, [load])
  const verify = async (id: string) => {
    setChecking(id)
    const { data, error } = await supabase.rpc('verify_order_integrity', { p_order_id: id })
    setChecking(null)
    if (error) notify(error.message, 'error')
    else { setVerified((current) => ({ ...current, [id]: Boolean(data) })); notify(data ? 'Integritas data pesanan valid.' : 'Hash tidak cocok. Data mungkin berubah.', data ? 'success' : 'error') }
  }
  return <section className="page-section section-wrap"><div className="page-title-row"><div><div className="eyebrow"><span /> YOUR GHARDECIA JOURNEY</div><h1>Pesanan <em>saya.</em></h1><p>Terima kasih sudah memilih Ghardecia. Pantau pesanan dan statusnya di sini.</p></div><button className="button-outline" onClick={() => void load()}><LoaderCircle size={15} /> Refresh</button></div>{loading ? <div className="page-loading"><LoaderCircle size={22} className="spin" /> Memuat pesanan...</div> : orders.length ? <div className="orders-list">{orders.map((order) => <article className="order-card" key={order.id}><div className="order-card-head"><div><span className="order-id">{shortOrderId(order.id)}</span><small>{formatDate(order.created_at)}</small></div><StatusBadge status={order.status} /></div><div className="order-items-list">{order.order_items?.map((item) => <div key={item.id}><span>{item.quantity}× {item.product_name}</span><strong>{formatRupiah(item.line_total)}</strong></div>)}</div><div className="order-card-foot"><div><small>Total pembayaran</small><strong>{formatRupiah(order.total)}</strong></div><div className="order-card-actions"><button className="text-link small" onClick={() => void verify(order.id)} disabled={checking === order.id}>{checking === order.id ? <LoaderCircle size={14} className="spin" /> : <ShieldCheck size={15} />} {verified[order.id] ? 'Integrity valid' : 'Verify SHA-256'}</button><span className="payment-label">{order.payment_method === 'cod' ? 'Bayar di tempat' : 'Transfer bank'}</span></div></div></article>)}</div> : <div className="empty-orders"><div className="empty-icon"><Package size={25} /></div><h3>Belum ada pesanan.</h3><p>Pesanan pertamamu mungkin tinggal satu roti lagi.</p><span className="tiny-note">Kembali ke menu dan temukan favoritmu.</span></div>}</section>
}

function StatusBadge({ status }: { status: OrderStatus }) {
  const labels: Record<OrderStatus, string> = { pending: 'Menunggu', confirmed: 'Dikonfirmasi', processing: 'Diproses', ready: 'Siap diantar', completed: 'Selesai', cancelled: 'Dibatalkan' }
  return <span className={`status-badge status-${status}`}><span />{labels[status]}</span>
}

function AdminPage({ products, reloadProducts, notify }: { products: Product[]; reloadProducts: () => Promise<void>; notify: (message: string, tone?: NonNullable<ToastState>['tone']) => void }) {
  const [tab, setTab] = useState<'overview' | 'products' | 'orders' | 'crypto'>('overview')
  const [orders, setOrders] = useState<Order[]>([])
  const [ordersLoading, setOrdersLoading] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [verified, setVerified] = useState<Record<string, boolean>>({})
  const [verifyBusy, setVerifyBusy] = useState<string | null>(null)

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
    const { error } = await supabase.from('orders').update({ status, updated_at: new Date().toISOString() }).eq('id', orderId)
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
  const navItems: { key: typeof tab; label: string; icon: LucideIcon }[] = [
    { key: 'overview', label: 'Overview', icon: SlidersHorizontal },
    { key: 'products', label: 'Produk', icon: CakeSlice },
    { key: 'orders', label: 'Pesanan', icon: ShoppingBag },
    { key: 'crypto', label: 'Crypto Lab', icon: ShieldCheck },
  ]

  return <section className="admin-section section-wrap"><div className="admin-heading"><div><div className="eyebrow"><span /> GHARDECIA CONTROL ROOM</div><h1>Admin <em>workspace.</em></h1><p>Kelola toko, produk, pesanan, dan pengujian keamanan dalam satu tempat.</p></div><span className="admin-session"><span /> ADMIN SESSION ACTIVE</span></div><div className="admin-layout"><aside className="admin-sidebar"><div className="admin-side-label">WORKSPACE</div>{navItems.map(({ key, label, icon: Icon }) => <button key={key} className={tab === key ? 'admin-nav active' : 'admin-nav'} onClick={() => setTab(key)}><Icon size={17} />{label}{key === 'orders' && activeOrders > 0 && <span className="admin-nav-count">{activeOrders}</span>}</button>)}<div className="admin-side-bottom"><div className="admin-side-avatar"><ShieldCheck size={17} /></div><div><strong>Ghardecia Admin</strong><small>Administrator</small></div></div></aside><div className="admin-content">
    {tab === 'overview' && <div className="admin-pane"><div className="admin-pane-title"><div><span className="eyebrow-mini">GOOD DAY, ADMIN</span><h2>Store overview</h2><p>Ringkasan performa toko saat ini.</p></div><button className="button-outline" onClick={() => { void reloadProducts(); void loadOrders() }}><LoaderCircle size={15} /> Refresh data</button></div><div className="stats-grid"><StatCard icon={ShoppingBag} label="Total pesanan" value={String(orders.length)} note="Semua transaksi" /><StatCard icon={Clock3} label="Perlu diproses" value={String(activeOrders)} note="Pesanan aktif" /><StatCard icon={CakeSlice} label="Produk aktif" value={String(products.filter((product) => product.is_available).length)} note="Di katalog" /><StatCard icon={Banknote} label="Total nilai pesanan" value={formatRupiah(totalRevenue)} note="Tidak termasuk pembatalan" /></div><div className="admin-lower-grid"><div className="admin-panel-card"><div className="panel-card-head"><div><h3>Pesanan terbaru</h3><p>Aktivitas transaksi terakhir</p></div><button className="text-link small" onClick={() => setTab('orders')}>Lihat semua <ArrowRight size={14} /></button></div>{orders.slice(0, 5).map((order) => <div className="mini-order-row" key={order.id}><div className="mini-order-icon"><ShoppingBag size={16} /></div><div className="mini-order-info"><strong>{shortOrderId(order.id)}</strong><small>{order.customer_name} · {formatDate(order.created_at)}</small></div><div className="mini-order-right"><strong>{formatRupiah(order.total)}</strong><StatusBadge status={order.status} /></div></div>)}{!orders.length && <div className="compact-empty">Belum ada pesanan masuk.</div>}</div><div className="admin-panel-card admin-shortcut-card"><div className="panel-card-head"><div><h3>Quick actions</h3><p>Akses cepat untuk operasional</p></div><Sparkles size={18} /></div><button onClick={() => { setEditing(null); setCreateOpen(true) }}><span><Plus size={16} /></span><div><strong>Tambah produk</strong><small>Masukkan menu baru ke katalog</small></div><ChevronRight size={17} /></button><button onClick={() => setTab('orders')}><span><Package size={16} /></span><div><strong>Kelola pesanan</strong><small>Perbarui status pesanan pelanggan</small></div><ChevronRight size={17} /></button><button onClick={() => setTab('crypto')}><span><ShieldCheck size={16} /></span><div><strong>Jalankan Crypto Lab</strong><small>Lindungi foto dengan AES dan steganografi</small></div><ChevronRight size={17} /></button></div></div></div>}
    {tab === 'products' && <div className="admin-pane"><div className="admin-pane-title"><div><span className="eyebrow-mini">YOUR PRODUCT COLLECTION</span><h2>Kelola produk</h2><p>Atur menu, harga, stok, dan visibilitas produk.</p></div><button className="button-primary" onClick={() => { setEditing(null); setCreateOpen(true) }}><Plus size={16} /> Tambah produk</button></div><div className="admin-product-list">{products.map((product) => <div className="admin-product-row" key={product.id}><img src={productImageSource(product.image_url)} alt={product.name} /><div className="admin-product-info"><strong>{product.name}</strong><small>{product.category} · {formatRupiah(product.price)}</small><span className={product.is_available ? 'availability available' : 'availability'}>{product.is_available ? '● Tampil di katalog' : '● Disembunyikan'} · Stok {product.stock}</span></div><div className="admin-product-actions"><button className="button-outline compact" onClick={() => { setEditing(product); setCreateOpen(true) }}>Edit</button><button className="icon-button danger-icon" onClick={() => void deleteProduct(product)} title="Hapus"><Trash2 size={16} /></button></div></div>)}</div></div>}
    {tab === 'orders' && <div className="admin-pane"><div className="admin-pane-title"><div><span className="eyebrow-mini">ORDER MANAGEMENT</span><h2>Kelola pesanan</h2><p>Konfirmasi pembayaran dan perbarui proses pesanan.</p></div><button className="button-outline" onClick={() => void loadOrders()}><LoaderCircle size={15} /> Refresh</button></div>{ordersLoading ? <div className="page-loading"><LoaderCircle size={20} className="spin" /> Memuat...</div> : <div className="admin-orders-table"><div className="table-header"><span>ORDER / CUSTOMER</span><span>DATE</span><span>TOTAL</span><span>STATUS</span><span>ACTION</span></div>{orders.map((order) => <div className="table-row" key={order.id}><div className="table-order-cell"><strong>{shortOrderId(order.id)}</strong><small>{order.customer_name}<br />{order.phone}</small><small>{order.order_items?.map((item) => `${item.quantity}× ${item.product_name}`).join(', ')}</small></div><span className="table-date">{formatDate(order.created_at)}</span><strong className="table-total">{formatRupiah(order.total)}</strong><div className="table-status"><StatusBadge status={order.status} /><select value={order.status} onChange={(event) => void updateStatus(order.id, event.target.value as OrderStatus)} aria-label="Ubah status pesanan"><option value="pending">Menunggu</option><option value="confirmed">Dikonfirmasi</option><option value="processing">Diproses</option><option value="ready">Siap diantar</option><option value="completed">Selesai</option><option value="cancelled">Dibatalkan</option></select></div><button className="verify-mini" onClick={() => void verifyOrder(order.id)} disabled={verifyBusy === order.id}>{verifyBusy === order.id ? <LoaderCircle size={15} className="spin" /> : verified[order.id] ? <CheckCircle2 size={15} /> : <FileCheck2 size={15} />}<small>{verified[order.id] ? 'Valid' : 'Verify hash'}</small></button></div>)}{!orders.length && <div className="compact-empty">Belum ada pesanan untuk ditampilkan.</div>}</div>}</div>}
    {tab === 'crypto' && <CryptoLab />}
    </div></div>{createOpen && <ProductModal product={editing} saving={saving} onClose={() => { setCreateOpen(false); setEditing(null) }} onSave={saveProduct} />}</section>
}

function StatCard({ icon: Icon, label, value, note }: { icon: LucideIcon; label: string; value: string; note: string }) {
  return <div className="stat-card"><div className="stat-top"><span>{label}</span><Icon size={17} /></div><strong>{value}</strong><small>{note}</small></div>
}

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

  const selectedAssetName = assets.find((asset) => imageUrl === 'ghardecia-asset:' + asset.id)?.filename

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><div className="product-modal"><div className="modal-title-row"><div><span className="eyebrow-mini">PRODUCT EDITOR</span><h2>{product ? 'Edit product' : 'Add a new treat'}</h2></div><button className="icon-button" onClick={onClose}><X size={18} /></button></div><form onSubmit={submit} className="product-edit-form"><div className="form-grid"><div className="full"><label>Nama produk</label><input value={name} onChange={(event) => setName(event.target.value)} required minLength={2} placeholder="Contoh: Roti Sobek Cokelat" /></div><div><label>Kategori</label><select value={category} onChange={(event) => setCategory(event.target.value)}>{categories.filter((categoryItem) => categoryItem !== 'Semua').map((item) => <option key={item}>{item}</option>)}</select></div><div><label>Harga (Rupiah)</label><input type="number" min="0" value={price} onChange={(event) => setPrice(event.target.value)} required /></div><div><label>Stok</label><input type="number" min="0" value={stock} onChange={(event) => setStock(event.target.value)} required /></div><div className="full secure-product-image-field"><label>Foto produk (URL HTTP/HTTPS atau galeri Drive)</label><input type="url" value={imageUrl.startsWith('ghardecia-asset:') ? '' : imageUrl} onChange={(event) => { setImageUrl(event.target.value); setAssetPreview(''); setImageError('') }} placeholder="https://alamat-gambar.jpg" /><small className="crypto-file-note">Foto produk hanya boleh memakai URL gambar atau aset terenkripsi dari Drive. Upload file lokal dinonaktifkan pada form produk.</small><div className="crypto-actions"><button type="button" className="button-outline" onClick={() => void openAssetPicker()}><ImagePlus size={15} /> Buka galeri foto Drive</button><span>Nama file ditampilkan otomatis setelah didekripsi.</span></div>
      {selectedAssetName && <p className="crypto-file-note"><LockKeyhole size={14} /> Dipilih dari Drive: {selectedAssetName}</p>}
      {assetPreview && <img className="secure-product-preview" src={assetPreview} alt="Pratinjau foto produk yang sudah didekripsi" />}
      {assetError && <p className="crypto-error">{assetError}</p>}
      {imageError && <p className="crypto-error">{imageError}</p>}
      {assetPickerOpen && <div className="secure-asset-picker"><div className="secure-picker-heading"><strong>Galeri Drive · 12 foto terbaru</strong><button type="button" className="text-link small" onClick={() => setAssetPickerOpen(false)}>Tutup</button></div>{assetLoading ? <span className="crypto-file-note"><LoaderCircle size={14} className="spin" /> Memuat gambar dan mendekripsi preview...</span> : assets.length ? <div className="secure-picker-gallery">{assets.map((asset) => <button type="button" className="secure-picker-card" key={asset.id} onClick={() => chooseAsset(asset)}><span className="secure-picker-image">{assetPreviews[asset.id] ? <img src={assetPreviews[asset.id]} alt={asset.filename} /> : <LockKeyhole size={20} />}</span><strong>{asset.filename}</strong><small>{(asset.byte_size / 1024).toFixed(1)} KB · AES-256-GCM</small></button>)}</div> : !assetError ? <p className="crypto-file-note">Belum ada aset Drive dari Crypto Lab. Buat dan simpan file terenkripsi terlebih dahulu.</p> : null}</div>}
    </div><div className="full"><label>Deskripsi</label><textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3} placeholder="Ceritakan rasa dan keunikan produk..." /></div></div><div className="toggle-row"><label><input type="checkbox" checked={featured} onChange={(event) => setFeatured(event.target.checked)} /> Produk favorit</label><label><input type="checkbox" checked={available} onChange={(event) => setAvailable(event.target.checked)} /> Tampilkan di katalog</label></div><div className="modal-actions"><button type="button" className="button-outline" onClick={onClose}>Batal</button><button type="submit" className="button-primary" disabled={saving}>{saving ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />} Simpan produk</button></div></form></div></div>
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
  const maxSize = Math.max(originalBytes, resultBytes, 1)
  return <div className="crypto-chart-grid">
    <div className="crypto-chart-card"><div><strong>Ukuran file</strong><small>Perbandingan sebelum dan sesudah metadata ditulis</small></div>
      <div className="crypto-chart-row"><span>Asli</span><div className="crypto-chart-track"><i style={{ width: (originalBytes / maxSize * 100) + '%' }} /></div><b>{(originalBytes / 1024).toFixed(1)} KB</b></div>
      <div className="crypto-chart-row"><span>Hasil</span><div className="crypto-chart-track"><i style={{ width: (resultBytes / maxSize * 100) + '%' }} /></div><b>{(resultBytes / 1024).toFixed(1)} KB</b></div>
    </div>
    <div className="crypto-chart-card"><div><strong>Perubahan piksel</strong><small>Proporsi piksel RGB yang berubah karena LSB</small></div><div className="crypto-chart-gauge"><div style={{ width: Math.min(100, Math.max(0, changedPercent)) + '%' }} /><strong>{changedPercent.toFixed(4)}%</strong></div><small className="crypto-chart-footnote">Semakin kecil persentasenya, semakin sedikit piksel berbeda.</small></div>
  </div>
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
    <div className="crypto-actions"><button className="button-primary" onClick={() => void refresh()} disabled={loading}>{loading ? <LoaderCircle size={15} className="spin" /> : <LoaderCircle size={15} />} Muat galeri Drive</button><span>{assets.length} gambar terdaftar di Ghardecia</span></div>
    {error && <p className="crypto-error">{error}</p>}
    {assets.length ? <div className="crypto-drive-gallery">{assets.map((asset) => <article className={selected?.id === asset.id ? 'crypto-drive-card selected' : 'crypto-drive-card'} key={asset.id}><div className="crypto-drive-card-preview">{selected?.id === asset.id && preview ? <img src={preview} alt={asset.filename} /> : <LockKeyhole size={23} />}</div><div><strong>{asset.filename}</strong><small>{(asset.byte_size / 1024).toFixed(1)} KB · {new Date(asset.created_at).toLocaleString('id-ID')}</small><code>{asset.id}.enc</code></div><button className="button-outline compact" onClick={() => void openPreview(asset)} disabled={openingId === asset.id}>{openingId === asset.id ? <LoaderCircle size={14} className="spin" /> : <KeyRound size={14} />} Dekripsi & lihat</button></article>)}</div> : !loading && !error ? <div className="crypto-steg-placeholder secure-empty"><LockKeyhole size={26} /><strong>Belum ada file terenkripsi</strong><span>Gunakan langkah Proses Gambar dan simpan file .enc ke Drive.</span></div> : null}
    {preview && selected && <div className="secure-decrypted-preview"><div><strong>Pratinjau hasil dekripsi</strong><span>{selected.filename} · {selected.mime_type}</span></div><img src={preview} alt={selected.filename} /><a className="button-outline crypto-download" href={preview} download={selected.filename}><Download size={15} /> Simpan gambar normal</a></div>}
    <div className="crypto-warning"><ShieldCheck size={17} /><p><strong>Catatan galeri:</strong> galeri hanya menampilkan aset yang dibuat melalui Crypto Lab dan tercatat di Supabase, bukan semua file manual dalam folder Drive. Pilih aset di sini untuk dipakai sebagai foto produk.</p></div>
  </div>
}

function slugify(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || `product-${Date.now()}`
}

export default App
