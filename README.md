# Ghardecia Bakery — Web App UAS

Aplikasi web UMKM bakery berbasis React + TypeScript + Vite dengan Supabase lokal sebagai database dan autentikasi.

## Fitur aplikasi

### Pelanggan
- Katalog produk, pencarian, kategori, harga, dan stok.
- Keranjang belanja dengan ubah jumlah dan hapus item.
- Checkout dengan alamat, nomor WhatsApp, catatan, dan pilihan pembayaran.
- Riwayat pesanan dan status pesanan.
- Verifikasi integritas pesanan menggunakan SHA-256.

### Admin
- Login berdasarkan role yang tersimpan pada tabel `profiles`.
- Dashboard ringkasan pesanan, produk, dan nilai transaksi.
- Tambah, edit, hapus, tampilkan/sembunyikan produk, serta atur stok.
- Kelola status pesanan pelanggan.
- Security & Crypto Lab: SHA-256/Avalanche Effect, Caesar Cipher, Vigenère Cipher, AES-256-GCM, dan Steganografi Gambar LSB dengan pengukuran MSE/PSNR.

### Keamanan dan database
- Supabase Auth untuk autentikasi email/password.
- Role `admin` dan `customer` tersimpan di database, bukan dari metadata browser.
- Row Level Security (RLS) membatasi data profil, pesanan, dan detail pesanan.
- Pembuatan pesanan dilakukan lewat fungsi database `create_order`; harga dan stok diambil ulang dari tabel produk agar nilai dari browser tidak menjadi sumber harga.
- Hash SHA-256 dibuat dari snapshot pesanan setelah transaksi dibuat. Fungsi `verify_order_integrity` menghitung ulang hash untuk memeriksa perubahan data.

## Persyaratan

- Node.js 20.19+ atau 22.12+
- npm
- Docker Desktop / Docker Engine
- Supabase CLI

Supabase lokal ditujukan untuk pengembangan dan demonstrasi, bukan untuk menerima trafik produksi.

## Menjalankan aplikasi di Windows PowerShell

### 1. Ekstrak folder dan masuk ke proyek

```powershell
cd ghardecia-bakery
```

### 2. Install dependency frontend

```powershell
npm install
Copy-Item .env.example .env
```

Buka file `.env` dan isi URL API lokal serta Publishable/anon key setelah Supabase berjalan.

### 3. Jalankan Supabase lokal

Pastikan Docker Desktop sudah aktif, lalu jalankan:

```powershell
supabase start
```

Jika ini pertama kali dijalankan, Supabase akan mengunduh image Docker yang dibutuhkan.

### 4. Terapkan migration dan seed data

```powershell
supabase db reset
```

Perintah tersebut membangun schema dari migration dan memasukkan akun serta produk demo dari `supabase/seed.sql`.

### 5. Ambil URL dan anon key lokal

```powershell
supabase status -o env
```

Salin nilai `API_URL` dan `ANON_KEY` (Publishable Key untuk frontend) dari hasil perintah tersebut. Buat file `.env` di root proyek berdasarkan `.env.example`:

```env
VITE_SUPABASE_URL=http://127.0.0.1:54331
VITE_SUPABASE_ANON_KEY=ISI_DENGAN_ANON_KEY_LOKAL
```

Gunakan anon/publishable key lokal, **jangan** memasukkan `service_role` atau secret key ke frontend.

### 6. Jalankan aplikasi

Buka terminal pertama:

```powershell
npm run dev
```

Buka browser ke `http://localhost:5173`.

Supabase Studio lokal tersedia di `http://127.0.0.1:54333`. API lokal berjalan di port `54331` dan PostgreSQL di port `54332` (terpisah dari instance Hi-B).

## Akun demo lokal

| Role | Email | Password |
|---|---|---|
| Admin | `admin@ghardecia.test` | `BakeryAdmin!2026` |
| Customer | `customer@ghardecia.test` | `BakeryUser!2026` |

Akun demo dibuat hanya untuk database lokal UAS. Jangan gunakan password tersebut untuk sistem publik.

## Pengujian

```powershell
npm run typecheck
npm run build
```

Di aplikasi, masuk menggunakan akun admin lalu buka **Admin → Crypto Lab**. Modul tersedia: (1) SHA-256 dengan pengujian avalanche effect; (2) Caesar/Vigenère untuk enkripsi dan dekripsi klasik; (3) AES-256-GCM dengan passphrase, PBKDF2-SHA-256, salt dan IV acak; (4) steganografi gambar LSB untuk menyisipkan/mengekstrak pesan serta mengukur MSE dan PSNR. Caesar/Vigenère hanya untuk pembelajaran. AES di Crypto Lab adalah demo browser dan tidak otomatis mengenkripsi kolom pesanan database. Gunakan PNG untuk menjaga pesan LSB.

Pelanggan dapat membuka **Pesanan Saya → Verify SHA-256**. Admin dapat melakukan verifikasi pada halaman **Admin → Pesanan**.

## Struktur folder

```text
src/
  App.tsx                 # storefront, login, dashboard, checkout
  styles.css              # styling responsive
  types.ts                # tipe data aplikasi
  lib/
    supabase.ts           # Supabase client
    crypto.ts             # SHA-256 dan avalanche effect
    crypto-suite.ts       # Caesar, Vigenere, AES-256-GCM, LSB
    vite-env.d.ts         # Tipe import.meta.env dari Vite
    format.ts             # format Rupiah dan tanggal
supabase/
  config.toml             # konfigurasi local Supabase
  migrations/             # schema, RLS, fungsi database
  seed.sql                 # akun demo dan produk contoh
```