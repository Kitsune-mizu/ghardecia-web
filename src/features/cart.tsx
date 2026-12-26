import { useState } from 'react'
import { type FormEvent } from 'react'
import { ArrowRight, Banknote, CheckCircle2, CreditCard, LoaderCircle, LockKeyhole, Minus, Plus, ShieldCheck, ShoppingBasket, Trash2, Truck, X } from 'lucide-react'
import { productImageSource } from '../lib/secure-media'
import { formatRupiah } from '../lib/format'
import { type CartLine, type Order, type OrderStatus } from '../types'

export function CartDrawer({ cart, onClose, onChange, onCheckout, onExplore }: { cart: CartLine[]; onClose: () => void; onChange: (id: string, quantity: number) => void; onCheckout: () => void; onExplore: () => void }) {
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

export function CheckoutModal({ cart, subtotal, fee, pending, onClose, onSubmit }: { cart: CartLine[]; subtotal: number; fee: number; pending: boolean; onClose: () => void; onSubmit: (details: { customerName: string; phone: string; address: string; notes: string; paymentMethod: 'transfer' | 'cod' }) => void }) {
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

