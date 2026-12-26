import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  ArrowRight, ArrowUpRight, BadgeCheck, Banknote, CakeSlice,
  Check, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, Clock3,
  CreditCard, FileCheck2, Heart, Instagram, LoaderCircle, LockKeyhole,
  LogIn, LogOut, Menu, Minus, Package, Plus, Search, ShieldCheck, ShoppingBag,
  ShoppingBasket, SlidersHorizontal, Sparkles, Star, Store, Trash2, Truck, UserRound,
  ImagePlus, KeyRound, Download, X, Wheat, type LucideIcon,
} from 'lucide-react'
import { supabase, isSupabaseConfigured } from './lib/supabase'
import { bitDifference, sha256 } from './lib/crypto'
import { caesarCipher, vigenereCipher, encryptAesGcm, decryptAesGcm, embedLsbMessage, extractLsbMessage } from './lib/crypto-suite'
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
        <div className="announcement"><Sparkles size={13} /> Freshly baked every day <span className="announcement-dot">·</span> Made with love in Bekasi</div>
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
        <img src={product.image_url || 'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=900&q=85'} alt={product.name} loading="lazy" />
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
  return <div className="modal-backdrop drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><aside className="cart-drawer"><div className="drawer-head"><div><span className="eyebrow-mini">YOUR LITTLE TREATS</span><h2>Shopping bag <span>({cart.reduce((sum, line) => sum + line.quantity, 0)})</span></h2></div><button className="icon-button" onClick={onClose}><X size={19} /></button></div>{cart.length ? <><div className="drawer-items">{cart.map((line) => <div className="drawer-item" key={line.product.id}><img src={line.product.image_url} alt={line.product.name} /><div className="drawer-item-info"><strong>{line.product.name}</strong><small>{formatRupiah(line.product.price)}</small><div className="qty-control"><button onClick={() => onChange(line.product.id, line.quantity - 1)}><Minus size={13} /></button><span>{line.quantity}</span><button onClick={() => onChange(line.product.id, line.quantity + 1)} disabled={line.quantity >= line.product.stock}><Plus size={13} /></button></div></div><div className="drawer-item-total">{formatRupiah(line.product.price * line.quantity)}<button onClick={() => onChange(line.product.id, 0)} aria-label="Hapus item"><Trash2 size={14} /></button></div></div>)}</div><div className="drawer-summary"><div><span>Subtotal</span><strong>{formatRupiah(subtotal)}</strong></div><div><span>Delivery</span><strong>{fee ? formatRupiah(fee) : 'FREE'}</strong></div>{subtotal < 150000 && <p><Truck size={14} /> Belanja {formatRupiah(150000 - subtotal)} lagi untuk gratis ongkir.</p>}<div className="drawer-total"><span>Total</span><strong>{formatRupiah(subtotal + fee)}</strong></div><button className="button-primary checkout-button" onClick={onCheckout}>Lanjut checkout <ArrowRight size={17} /></button><span className="secure-note"><LockKeyhole size={12} /> Secure checkout · Freshly packed for you</span></div></> : <div className="cart-empty"><div className="empty-icon"><ShoppingBasket size={26} /></div><h3>Your bag is feeling light.</h3><p>Tambahkan sedikit kebahagiaan dari menu kami.</p><button className="button-primary" onClick={onClose}>Explore menu <ArrowRight size={16} /></button></div>}</aside></div>
}

function CheckoutModal({ cart, subtotal, fee, pending, onClose, onSubmit }: { cart: CartLine[]; subtotal: number; fee: number; pending: boolean; onClose: () => void; onSubmit: (details: { customerName: string; phone: string; address: string; notes: string; paymentMethod: 'transfer' | 'cod' }) => void }) {
  const [customerName, setCustomerName] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [notes, setNotes] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<'transfer' | 'cod'>('transfer')
  const submit = (event: FormEvent) => { event.preventDefault(); onSubmit({ customerName, phone, address, notes, paymentMethod }) }
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !pending) onClose() }}><div className="checkout-modal"><div className="modal-title-row"><div><span className="eyebrow-mini">ONE LAST STEP</span><h2>Complete your order</h2></div><button className="icon-button" onClick={onClose} disabled={pending}><X size={19} /></button></div><div className="checkout-layout"><form className="checkout-form" onSubmit={submit}><label>Nama penerima</label><input value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder="Nama lengkap" minLength={2} required /><label>Nomor WhatsApp</label><input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="08xxxxxxxxxx" minLength={8} required /><label>Alamat pengiriman</label><textarea value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Nama jalan, nomor rumah, kecamatan, kota..." minLength={8} rows={3} required /><label>Catatan (opsional)</label><textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Contoh: jangan terlalu manis, pagar warna putih..." rows={2} /><label>Metode pembayaran</label><div className="payment-options"><button type="button" className={paymentMethod === 'transfer' ? 'payment-option active' : 'payment-option'} onClick={() => setPaymentMethod('transfer')}><CreditCard size={17} /><span>Transfer bank<small>Konfirmasi manual</small></span>{paymentMethod === 'transfer' && <CheckCircle2 size={16} />}</button><button type="button" className={paymentMethod === 'cod' ? 'payment-option active' : 'payment-option'} onClick={() => setPaymentMethod('cod')}><Banknote size={17} /><span>Bayar di tempat<small>Cash on delivery</small></span>{paymentMethod === 'cod' && <CheckCircle2 size={16} />}</button></div><button className="button-primary place-order-button" type="submit" disabled={pending}>{pending ? <LoaderCircle className="spin" size={17} /> : <LockKeyhole size={16} />} Buat pesanan <ArrowRight size={16} /></button><span className="secure-note"><ShieldCheck size={13} /> Pesanan diverifikasi dengan SHA-256 integrity hash.</span></form><div className="checkout-summary"><h3>Order summary <span>{cart.length} items</span></h3>{cart.map((line) => <div className="checkout-product" key={line.product.id}><img src={line.product.image_url} alt={line.product.name} /><div><strong>{line.product.name}</strong><small>{line.quantity} × {formatRupiah(line.product.price)}</small></div><b>{formatRupiah(line.quantity * line.product.price)}</b></div>)}<div className="summary-line"><span>Subtotal</span><b>{formatRupiah(subtotal)}</b></div><div className="summary-line"><span>Delivery</span><b>{fee === 0 ? 'FREE' : formatRupiah(fee)}</b></div><div className="summary-line summary-grand"><span>Total</span><b>{formatRupiah(subtotal + fee)}</b></div><div className="checkout-delivery-note"><Truck size={16} /> Free delivery for orders above Rp150.000</div></div></div></div></div>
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
    {tab === 'overview' && <div className="admin-pane"><div className="admin-pane-title"><div><span className="eyebrow-mini">GOOD DAY, ADMIN</span><h2>Store overview</h2><p>Ringkasan performa toko saat ini.</p></div><button className="button-outline" onClick={() => { void reloadProducts(); void loadOrders() }}><LoaderCircle size={15} /> Refresh data</button></div><div className="stats-grid"><StatCard icon={ShoppingBag} label="Total pesanan" value={String(orders.length)} note="Semua transaksi" /><StatCard icon={Clock3} label="Perlu diproses" value={String(activeOrders)} note="Pesanan aktif" /><StatCard icon={CakeSlice} label="Produk aktif" value={String(products.filter((product) => product.is_available).length)} note="Di katalog" /><StatCard icon={Banknote} label="Total nilai pesanan" value={formatRupiah(totalRevenue)} note="Tidak termasuk pembatalan" /></div><div className="admin-lower-grid"><div className="admin-panel-card"><div className="panel-card-head"><div><h3>Pesanan terbaru</h3><p>Aktivitas transaksi terakhir</p></div><button className="text-link small" onClick={() => setTab('orders')}>Lihat semua <ArrowRight size={14} /></button></div>{orders.slice(0, 5).map((order) => <div className="mini-order-row" key={order.id}><div className="mini-order-icon"><ShoppingBag size={16} /></div><div className="mini-order-info"><strong>{shortOrderId(order.id)}</strong><small>{order.customer_name} · {formatDate(order.created_at)}</small></div><div className="mini-order-right"><strong>{formatRupiah(order.total)}</strong><StatusBadge status={order.status} /></div></div>)}{!orders.length && <div className="compact-empty">Belum ada pesanan masuk.</div>}</div><div className="admin-panel-card admin-shortcut-card"><div className="panel-card-head"><div><h3>Quick actions</h3><p>Akses cepat untuk operasional</p></div><Sparkles size={18} /></div><button onClick={() => { setEditing(null); setCreateOpen(true) }}><span><Plus size={16} /></span><div><strong>Tambah produk</strong><small>Masukkan menu baru ke katalog</small></div><ChevronRight size={17} /></button><button onClick={() => setTab('orders')}><span><Package size={16} /></span><div><strong>Kelola pesanan</strong><small>Perbarui status pesanan pelanggan</small></div><ChevronRight size={17} /></button><button onClick={() => setTab('crypto')}><span><ShieldCheck size={16} /></span><div><strong>Jalankan Crypto Lab</strong><small>Uji SHA-256 dan avalanche effect</small></div><ChevronRight size={17} /></button></div></div></div>}
    {tab === 'products' && <div className="admin-pane"><div className="admin-pane-title"><div><span className="eyebrow-mini">YOUR PRODUCT COLLECTION</span><h2>Kelola produk</h2><p>Atur menu, harga, stok, dan visibilitas produk.</p></div><button className="button-primary" onClick={() => { setEditing(null); setCreateOpen(true) }}><Plus size={16} /> Tambah produk</button></div><div className="admin-product-list">{products.map((product) => <div className="admin-product-row" key={product.id}><img src={product.image_url} alt={product.name} /><div className="admin-product-info"><strong>{product.name}</strong><small>{product.category} · {formatRupiah(product.price)}</small><span className={product.is_available ? 'availability available' : 'availability'}>{product.is_available ? '● Tampil di katalog' : '● Disembunyikan'} · Stok {product.stock}</span></div><div className="admin-product-actions"><button className="button-outline compact" onClick={() => { setEditing(product); setCreateOpen(true) }}>Edit</button><button className="icon-button danger-icon" onClick={() => void deleteProduct(product)} title="Hapus"><Trash2 size={16} /></button></div></div>)}</div></div>}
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
  const submit = (event: FormEvent) => { event.preventDefault(); onSave({ ...(product ? { id: product.id } : {}), name: name.trim(), category, description: description.trim(), price: Number(price), stock: Number(stock), image_url: imageUrl.trim(), is_featured: featured, is_available: available }) }
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><div className="product-modal"><div className="modal-title-row"><div><span className="eyebrow-mini">PRODUCT EDITOR</span><h2>{product ? 'Edit product' : 'Add a new treat'}</h2></div><button className="icon-button" onClick={onClose}><X size={18} /></button></div><form onSubmit={submit} className="product-edit-form"><div className="form-grid"><div className="full"><label>Nama produk</label><input value={name} onChange={(event) => setName(event.target.value)} required minLength={2} placeholder="Contoh: Roti Sobek Cokelat" /></div><div><label>Kategori</label><select value={category} onChange={(event) => setCategory(event.target.value)}>{categories.filter((categoryItem) => categoryItem !== 'Semua').map((item) => <option key={item}>{item}</option>)}</select></div><div><label>Harga (Rupiah)</label><input type="number" min="0" value={price} onChange={(event) => setPrice(event.target.value)} required /></div><div><label>Stok</label><input type="number" min="0" value={stock} onChange={(event) => setStock(event.target.value)} required /></div><div className="full"><label>URL gambar</label><input value={imageUrl} onChange={(event) => setImageUrl(event.target.value)} placeholder="https://..." /></div><div className="full"><label>Deskripsi</label><textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3} placeholder="Ceritakan rasa dan keunikan produk..." /></div></div><div className="toggle-row"><label><input type="checkbox" checked={featured} onChange={(event) => setFeatured(event.target.checked)} /> Produk favorit</label><label><input type="checkbox" checked={available} onChange={(event) => setAvailable(event.target.checked)} /> Tampilkan di katalog</label></div><div className="modal-actions"><button type="button" className="button-outline" onClick={onClose}>Batal</button><button type="submit" className="button-primary" disabled={saving}>{saving ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />} Simpan produk</button></div></form></div></div>
}


type CryptoTab = 'hash' | 'classical' | 'aes' | 'steganography'

function CryptoLab() {
  const [activeTool, setActiveTool] = useState<CryptoTab>('hash')
  const tools: { key: CryptoTab; label: string; description: string; icon: LucideIcon }[] = [
    { key: 'hash', label: 'SHA-256', description: 'Hash & integritas', icon: ShieldCheck },
    { key: 'classical', label: 'Cipher klasik', description: 'Caesar & Vigenère', icon: KeyRound },
    { key: 'aes', label: 'AES-256-GCM', description: 'Enkripsi simetris', icon: LockKeyhole },
    { key: 'steganography', label: 'Steganografi', description: 'Pesan di dalam gambar', icon: ImagePlus },
  ]

  return (
    <div className="admin-pane crypto-pane">
      <div className="admin-pane-title">
        <div><span className="eyebrow-mini">CRYPTOGRAPHY PLAYGROUND</span><h2>Security & Crypto Lab</h2><p>Praktikum kriptografi klasik, modern, dan steganografi untuk demonstrasi UAS.</p></div>
        <span className="crypto-algo-pill"><ShieldCheck size={14} /> 4 MODUL AKTIF</span>
      </div>
      <div className="crypto-tool-nav" role="tablist" aria-label="Modul laboratorium kriptografi">
        {tools.map(({ key, label, description, icon: Icon }) => (
          <button key={key} role="tab" aria-selected={activeTool === key} className={activeTool === key ? 'crypto-tool-tab active' : 'crypto-tool-tab'} onClick={() => setActiveTool(key)}>
            <span className="crypto-tool-icon"><Icon size={17} /></span><span><strong>{label}</strong><small>{description}</small></span>
          </button>
        ))}
      </div>
      {activeTool === 'hash' && <Sha256Lab />}
      {activeTool === 'classical' && <ClassicalCipherLab />}
      {activeTool === 'aes' && <AesGcmLab />}
      {activeTool === 'steganography' && <SteganographyLab />}
    </div>
  )
}

function Sha256Lab() {
  const [inputA, setInputA] = useState('Ghardecia Bakery')
  const [inputB, setInputB] = useState('Ghardecia Bakery!')
  const [hashA, setHashA] = useState('')
  const [hashB, setHashB] = useState('')
  const [calculating, setCalculating] = useState(false)
  const result = bitDifference(hashA, hashB)
  const runTest = async () => {
    setCalculating(true)
    try {
      const [a, b] = await Promise.all([sha256(inputA), sha256(inputB)])
      setHashA(a); setHashB(b)
    } finally { setCalculating(false) }
  }
  useEffect(() => { void runTest() }, [])

  return (
    <div className="crypto-module">
      <div className="crypto-intro"><div className="crypto-intro-icon"><LockKeyhole size={22} /></div><div><strong>Secure order integrity</strong><p>Setiap transaksi dibuat dengan checksum SHA-256 di database. Admin dan pelanggan dapat memverifikasi bahwa data pesanan masih cocok dengan hash yang tersimpan.</p></div></div>
      <div className="crypto-test-card">
        <div className="crypto-card-head"><div><span className="eyebrow-mini">TEST 01 / AVALANCHE EFFECT</span><h3>One small change. A new fingerprint.</h3><p>Ubah satu karakter pada teks B lalu bandingkan hasil hash.</p></div><span className="test-number">01</span></div>
        <div className="crypto-input-grid">
          <div><label>Input A — Original text</label><textarea value={inputA} onChange={(event) => setInputA(event.target.value)} rows={2} /><span>Plain text A</span></div>
          <div><label>Input B — Modified text</label><textarea value={inputB} onChange={(event) => setInputB(event.target.value)} rows={2} /><span>Plain text B</span></div>
        </div>
        <button className="button-primary run-crypto" onClick={() => void runTest()} disabled={calculating}>{calculating ? <LoaderCircle size={16} className="spin" /> : <Sparkles size={16} />} Generate SHA-256 hash</button>
        <div className="hash-output-grid"><HashOutput label="SHA-256 · INPUT A" value={hashA} /><HashOutput label="SHA-256 · INPUT B" value={hashB} /></div>
        {hashA && hashB && <div className="avalanche-result"><div className="avalanche-stat"><strong>{result.changed}<small> / {result.total}</small></strong><span>Bit berbeda</span></div><div className="avalanche-visual"><div className="avalanche-title"><span>AVALANCHE SCORE</span><strong>{result.percentage.toFixed(2)}%</strong></div><div className="progress-track"><div style={{ width: result.percentage + '%' }} /></div><p>Perubahan kecil pada input menghasilkan perubahan besar pada output hash. Nilai ideal secara statistik mendekati 50%.</p></div><span className="avalanche-check"><CheckCircle2 size={17} /> Test complete</span></div>}
      </div>
      <div className="crypto-notes"><div><BadgeCheck size={17} /><strong>One-way function</strong><p>Hash SHA-256 tidak dirancang untuk dikembalikan menjadi teks aslinya.</p></div><div><FileCheck2 size={17} /><strong>Integrity check</strong><p>Hash pesanan dihitung dari snapshot data transaksi pada database.</p></div><div><ShieldCheck size={17} /><strong>Repeatable test</strong><p>Input sama akan menghasilkan hash yang sama pada setiap pengujian.</p></div></div>
    </div>
  )
}

function ClassicalCipherLab() {
  const [algorithm, setAlgorithm] = useState<'caesar' | 'vigenere'>('caesar')
  const [mode, setMode] = useState<'encrypt' | 'decrypt'>('encrypt')
  const [input, setInput] = useState('Pesanan roti untuk Ghardecia!')
  const [shift, setShift] = useState('3')
  const [key, setKey] = useState('ROTI')
  const [output, setOutput] = useState('')
  const [error, setError] = useState('')
  const runCipher = () => {
    setError('')
    try {
      setOutput(algorithm === 'caesar' ? caesarCipher(input, Number(shift), mode) : vigenereCipher(input, key, mode))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Gagal memproses cipher.') }
  }
  return (
    <div className="crypto-module">
      <div className="crypto-module-heading"><div><span className="eyebrow-mini">CLASSICAL CRYPTOGRAPHY</span><h3>Substitution cipher playground</h3><p>Simulasikan proses enkripsi dan dekripsi pesan menggunakan algoritma klasik.</p></div><span className="crypto-algo-pill">EDUKASI</span></div>
      <div className="crypto-segmented"><button className={algorithm === 'caesar' ? 'selected' : ''} onClick={() => { setAlgorithm('caesar'); setOutput(''); setError('') }}>Caesar Cipher</button><button className={algorithm === 'vigenere' ? 'selected' : ''} onClick={() => { setAlgorithm('vigenere'); setOutput(''); setError('') }}>Vigenère Cipher</button></div>
      <div className="crypto-segmented crypto-mode-switch"><button className={mode === 'encrypt' ? 'selected' : ''} onClick={() => { setMode('encrypt'); setOutput('') }}>Enkripsi</button><button className={mode === 'decrypt' ? 'selected' : ''} onClick={() => { setMode('decrypt'); setOutput('') }}>Dekripsi</button></div>
      <div className="crypto-control-grid">
        <label className="crypto-field crypto-field-full"><span>{mode === 'encrypt' ? 'Pesan asli' : 'Pesan terenkripsi'}</span><textarea value={input} onChange={(event) => setInput(event.target.value)} rows={4} placeholder="Tulis pesan untuk diproses..." /></label>
        {algorithm === 'caesar' ? <label className="crypto-field"><span>Kunci pergeseran (0–25)</span><input type="number" min="0" max="25" value={shift} onChange={(event) => setShift(event.target.value)} /></label> : <label className="crypto-field"><span>Kata kunci (huruf A–Z)</span><input value={key} onChange={(event) => setKey(event.target.value)} placeholder="Contoh: ROTI" /></label>}
      </div>
      <div className="crypto-actions"><button className="button-primary" onClick={runCipher}><KeyRound size={15} /> {mode === 'encrypt' ? 'Enkripsi pesan' : 'Dekripsi pesan'}</button><span>Spasi, angka, dan tanda baca dipertahankan.</span></div>
      {error && <p className="crypto-error">{error}</p>}
      {output && <div className="crypto-result-block"><span>HASIL {mode === 'encrypt' ? 'ENKRIPSI' : 'DEKRIPSI'}</span><textarea readOnly value={output} rows={4} /></div>}
      <div className="crypto-warning"><ShieldCheck size={17} /><p><strong>Catatan keamanan:</strong> Caesar dan Vigenère hanya untuk pembelajaran, bukan untuk melindungi data transaksi nyata.</p></div>
    </div>
  )
}

function AesGcmLab() {
  const [plainText, setPlainText] = useState('Data pesanan: 2 Roti Unyil, atas nama pelanggan Ghardecia.')
  const [passphrase, setPassphrase] = useState('')
  const [payload, setPayload] = useState('')
  const [decrypted, setDecrypted] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const encrypt = async () => {
    setBusy(true); setError(''); setDecrypted('')
    try { setPayload(await encryptAesGcm(plainText, passphrase)) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Enkripsi AES gagal.') }
    finally { setBusy(false) }
  }
  const decrypt = async () => {
    setBusy(true); setError(''); setDecrypted('')
    try { setDecrypted(await decryptAesGcm(payload, passphrase)) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Dekripsi gagal. Periksa passphrase dan payload.') }
    finally { setBusy(false) }
  }
  return (
    <div className="crypto-module">
      <div className="crypto-module-heading"><div><span className="eyebrow-mini">MODERN CRYPTOGRAPHY</span><h3>AES-256-GCM encryption</h3><p>Enkripsi simetris dengan autentikasi data. Kunci diturunkan dari passphrase memakai PBKDF2-SHA-256.</p></div><span className="crypto-algo-pill">256-BIT KEY</span></div>
      <div className="crypto-intro"><div className="crypto-intro-icon"><LockKeyhole size={22} /></div><div><strong>Enkripsi lokal di browser</strong><p>Proses menggunakan Web Crypto API. Passphrase dan data uji tidak dikirim ke Supabase.</p></div></div>
      <div className="crypto-control-grid">
        <label className="crypto-field crypto-field-full"><span>Plaintext / data yang akan dienkripsi</span><textarea value={plainText} onChange={(event) => setPlainText(event.target.value)} rows={4} /></label>
        <label className="crypto-field"><span>Passphrase (minimal 8 karakter)</span><input type="password" autoComplete="new-password" value={passphrase} onChange={(event) => setPassphrase(event.target.value)} placeholder="Masukkan kata sandi uji" /></label>
      </div>
      <div className="crypto-actions"><button className="button-primary" onClick={() => void encrypt()} disabled={busy || passphrase.length < 8}>{busy ? <LoaderCircle size={15} className="spin" /> : <LockKeyhole size={15} />} Enkripsi AES</button><button className="button-outline" onClick={() => void decrypt()} disabled={busy || !payload || passphrase.length < 8}><KeyRound size={15} /> Dekripsi payload</button></div>
      {error && <p className="crypto-error">{error}</p>}
      <label className="crypto-field crypto-field-full crypto-payload-field"><span>Payload terenkripsi (JSON)</span><textarea value={payload} onChange={(event) => setPayload(event.target.value)} rows={7} spellCheck={false} placeholder="Hasil AES-256-GCM akan muncul di sini..." /></label>
      {decrypted && <div className="crypto-result-block"><span>HASIL DEKRIPSI</span><textarea readOnly value={decrypted} rows={4} /></div>}
      <div className="crypto-info-grid"><div><strong>AES-256</strong><p>Kunci simetris sepanjang 256 bit.</p></div><div><strong>GCM</strong><p>Authenticated encryption yang mendeteksi perubahan ciphertext.</p></div><div><strong>PBKDF2</strong><p>Salt acak, 210.000 iterasi, dan SHA-256 untuk menurunkan kunci.</p></div></div>
      <div className="crypto-warning"><ShieldCheck size={17} /><p>Ini modul demonstrasi enkripsi di browser; transaksi database tetap menggunakan RLS dan verifikasi SHA-256 yang sudah ada.</p></div>
    </div>
  )
}

function SteganographyLab() {
  const [cover, setCover] = useState<File | null>(null)
  const [message, setMessage] = useState('Catatan internal Ghardecia Bakery.')
  const [encodedImage, setEncodedImage] = useState('')
  const [metrics, setMetrics] = useState<{ mse: number; psnr: number; bytes: number } | null>(null)
  const [extracted, setExtracted] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const encode = async () => {
    if (!cover) { setError('Pilih gambar terlebih dahulu.'); return }
    if (!message.trim()) { setError('Pesan rahasia tidak boleh kosong.'); return }
    setBusy(true); setError(''); setEncodedImage(''); setExtracted('')
    try {
      const result = await embedLsbMessage(cover, message)
      const pngBlob = await fetch(result.dataUrl).then((response) => response.blob())
      const recovered = await extractLsbMessage(pngBlob)
      setEncodedImage(result.dataUrl)
      setMetrics({ mse: result.mse, psnr: result.psnr, bytes: result.bytes })
      setExtracted(recovered)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Gagal menyisipkan pesan ke gambar.') }
    finally { setBusy(false) }
  }
  return (
    <div className="crypto-module">
      <div className="crypto-module-heading"><div><span className="eyebrow-mini">IMAGE STEGANOGRAPHY</span><h3>Least Significant Bit (LSB)</h3><p>Sisipkan pesan UTF-8 pada bit terendah kanal warna RGB. Hasil disimpan sebagai PNG.</p></div><span className="crypto-algo-pill">LSB / PNG</span></div>
      <div className="crypto-steg-layout">
        <div className="crypto-steg-form">
          <label className="crypto-field crypto-field-full"><span>Gambar sampul</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { setCover(event.target.files?.[0] ?? null); setError(''); setEncodedImage(''); setMetrics(null); setExtracted('') }} /></label>
          {cover && <p className="crypto-file-note"><ImagePlus size={15} /> {cover.name} · {(cover.size / 1024).toFixed(1)} KB</p>}
          <label className="crypto-field crypto-field-full"><span>Pesan rahasia</span><textarea value={message} onChange={(event) => setMessage(event.target.value)} rows={4} maxLength={5000} placeholder="Tulis pesan yang ingin disembunyikan..." /></label>
          <div className="crypto-actions"><button className="button-primary" onClick={() => void encode()} disabled={busy || !cover}>{busy ? <LoaderCircle size={15} className="spin" /> : <ImagePlus size={15} />} Sisipkan pesan</button><span>Maksimal 5.000 karakter untuk demo.</span></div>
          {error && <p className="crypto-error">{error}</p>}
        </div>
        <div className="crypto-steg-result">{encodedImage ? <><img className="crypto-steg-preview" src={encodedImage} alt="PNG hasil steganografi" /><a className="button-outline crypto-download" href={encodedImage} download="ghardecia-secret-message.png"><Download size={15} /> Unduh PNG hasil</a></> : <div className="crypto-steg-placeholder"><ImagePlus size={27} /><strong>Preview hasil steganografi</strong><span>Gambar hasil akan tampil di sini.</span></div>}</div>
      </div>
      {metrics && <div className="crypto-steg-metrics"><div><span>UKURAN PESAN</span><strong>{metrics.bytes} byte</strong><small>Panjang pesan UTF-8</small></div><div><span>MSE</span><strong>{metrics.mse.toFixed(6)}</strong><small>Selisih kuadrat rata-rata piksel RGB</small></div><div><span>PSNR</span><strong>{metrics.psnr === Infinity ? '∞ dB' : metrics.psnr.toFixed(2) + ' dB'}</strong><small>Semakin tinggi, semakin mirip gambar</small></div></div>}
      {extracted && <div className="crypto-result-block"><span>PESAN YANG BERHASIL DIEKSTRAK</span><textarea readOnly value={extracted} rows={3} /></div>}
      <div className="crypto-warning"><ShieldCheck size={17} /><p>PNG menjaga bit pesan. Resize, kompresi JPEG, atau pengeditan gambar setelah penyisipan dapat merusak pesan tersembunyi.</p></div>
    </div>
  )
}

function HashOutput({ label, value }: { label: string; value: string }) {
  return <div className="hash-output"><span>{label}</span><code>{value || 'Calculating...'}</code></div>
}

function slugify(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || `product-${Date.now()}`
}

export default App
