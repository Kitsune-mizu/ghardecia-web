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
- Security & Crypto Lab untuk foto produk: Steganografi LSB dan enkripsi file AES-256-GCM terhubung ke Google Drive melalui Supabase Edge Function. SHA-256 tetap digunakan untuk integritas pesanan.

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

Jika perintah `supabase` tidak ada di PATH Windows, tentukan executable CLI secara dinamis untuk akun Windows saat ini:

```powershell
$supabase = Join-Path $env:USERPROFILE 'scoop\shims\supabase.exe'
```

Pastikan Docker Desktop sudah aktif, lalu jalankan:

```powershell
& $supabase start
```

Jika ini pertama kali dijalankan, Supabase akan mengunduh image Docker yang dibutuhkan.

### 4. Terapkan migration yang belum dijalankan

```powershell
& $supabase migration up --local
```

Perintah ini menerapkan perubahan schema baru tanpa menghapus database dan data lokal yang sudah ada. Untuk memeriksa status migration, gunakan `& $supabase migration list --local`.

### 5. Ambil URL dan anon key lokal

```powershell
& $supabase status -o env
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

## Crypto Lab — perlindungan foto produk

Crypto Lab memakai dua algoritma untuk melindungi foto:

1. **Steganografi gambar LSB** menyisipkan dua field tersembunyi ke kanal RGB paling rendah: (a) teks/hak cipta dan (b) deskripsi gambar. Kedua field bukan teks yang terlihat di atas foto. Keduanya tersimpan dalam payload piksel PNG, bukan metadata EXIF, lalu dapat dibaca lewat menu khusus.
2. **AES-256-GCM** mengenkripsi seluruh payload PNG dan nama file di Supabase Edge Function. File Drive diberi nama acak berakhiran `.enc`; nama asli disimpan sebagai ciphertext. Kunci AES hanya ada di secret backend.

SHA-256 tetap digunakan terpisah untuk integritas pesanan. Caesar dan Vigenère tidak dipakai pada alur foto.

### Menu Crypto Lab

- **Sisipkan teks**: upload foto asli, masukkan teks tersembunyi dan deskripsi tersembunyi, kemudian klik Sisipkan. Hasil menampilkan foto asli vs PNG hasil serta MSE/PSNR.
  - **Simpan ke lokal** hanya mengunduh PNG yang berisi teks + deskripsi LSB. Tidak ada upload, enkripsi AES, atau penyimpanan server pada pilihan ini.
  - **Kirim ke Drive** mengirim PNG ke Edge Function. Server mengenkripsi foto dan nama file, kemudian mengunggah berkas `.enc` ke folder Google Drive.
- **AES & Google Drive**: menampilkan galeri asset terenkripsi dan tombol untuk meminta server mendekripsi foto ke pratinjau admin.
- **Baca & bandingkan**: upload dua file secara terpisah (foto asli dan PNG hasil steganografi), ekstrak teks/deskripsi LSB, lalu bandingkan gambar. Jika resolusi sama, MSE/PSNR dihitung dari piksel RGB; jika berbeda, ukuran ditampilkan dan metrik piksel dilewati.

Menu pembaca hanya memproses file di browser. File tidak dikirim ke Supabase/Drive dan tidak disimpan otomatis. URL preview sementara dibersihkan saat gambar diganti, pilihan dibersihkan, atau menu ditutup. Dengan demikian file hanya berada di memori tab selama digunakan.

### Alur foto untuk katalog

`Foto asli → isi teks + deskripsi dengan LSB → PNG → pilih tujuan`

- Lokal: `PNG ber-watermark → download ke perangkat`.
- Drive: `PNG ber-watermark → AES-256-GCM (file + nama) → Drive (.enc) → dekripsi di server saat katalog meminta gambar`.

Saat foto Drive dipilih pada **Admin → Produk → Tambah/Edit Produk**, database menyimpan referensi `ghardecia-asset:<uuid>`. Halaman katalog meminta gambar melalui Edge Function. Server hanya menyajikan foto kepada publik apabila asset terpasang pada produk yang tersedia; admin yang login dapat melihat pratinjau asset yang belum dipublikasikan.

> Catatan keamanan: LSB bukan watermark tahan manipulasi. Crop, resize, filter, atau kompresi ulang dapat merusak bit tersembunyi. Saat foto ditampilkan di katalog, gambar sudah didekripsi sehingga pengunjung masih dapat menyimpan atau mengambil screenshot. Pesan tersembunyi menjadi bukti pendukung asal gambar, bukan jaminan anti-salin mutlak.


### Menyiapkan Google Drive dan Edge Function

1. Aktifkan **Google Drive API** pada project Google Cloud dan buat folder khusus untuk foto terenkripsi. Untuk akun Gmail pribadi, gunakan folder di **My Drive** milik akun yang akan memberi izin OAuth.
2. Siapkan kredensial Google. **Rekomendasi untuk Gmail pribadi:** buat OAuth Client ID bertipe Web Application dan tambahkan `https://developers.google.com/oauthplayground` sebagai Authorized redirect URI. Buka [OAuth 2.0 Playground](https://developers.google.com/oauthplayground/), aktifkan **Use your own OAuth credentials**, pilih flow **Server-side** dan access type **Offline**, lalu masukkan Client ID/Secret. Authorize scope `https://www.googleapis.com/auth/drive`, tukarkan authorization code, lalu salin refresh token. Gunakan kredensial sendiri agar token tidak mengikuti masa uji coba singkat milik kredensial bawaan Playground.
3. Alternatif untuk Google Workspace: gunakan **Service Account** dan folder dalam **Shared Drive** yang memberi akun tersebut izin sesuai kebutuhan. Service Account tidak mempunyai kuota penyimpanan pribadi dan tidak dapat memiliki file di My Drive; jangan gunakan mode ini untuk folder My Drive personal.
4. Salin `supabase/functions/media-assets/.env.example` menjadi `supabase/functions/media-assets/.env`. Buat AES master key acak 32 byte. Di PowerShell:

```powershell
$bytes = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
[Convert]::ToBase64String($bytes)
```

5. Untuk Gmail pribadi, isi `AES_MASTER_KEY_BASE64`, `GOOGLE_DRIVE_FOLDER_ID`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, dan `GOOGLE_REFRESH_TOKEN`. Untuk Workspace Shared Drive, isi `AES_MASTER_KEY_BASE64`, `GOOGLE_DRIVE_FOLDER_ID`, dan `GOOGLE_SERVICE_ACCOUNT_JSON` (JSON service account satu baris). Pilih salah satu metode Google, bukan keduanya.
6. Pastikan migration database pada langkah 4 sudah diterapkan. Jalankan Edge Function lokal pada terminal PowerShell terpisah:

```powershell
$supabase = Join-Path $env:USERPROFILE 'scoop\shims\supabase.exe'
& $supabase functions serve media-assets --env-file supabase/functions/media-assets/.env
```

7. Jalankan frontend dengan `npm run dev`. Login admin, buka **Admin → Crypto Lab**, sisipkan pesan, lalu pilih **Enkripsi AES & simpan ke Google Drive**.

Untuk deploy, simpan secret yang dipilih di atas pada Supabase Dashboard → Edge Function Secrets, lalu deploy function `media-assets`. Konfigurasi menggunakan `verify_jwt = false` agar browser dapat meminta gambar katalog melalui `img`; endpoint sendiri tetap memeriksa JWT admin untuk upload, daftar, pratinjau dan penghapusan. Gambar publik hanya didekripsi jika asset tersebut terpasang pada produk yang tersedia.

Jika secret atau Google OAuth belum diatur, fitur Drive akan menampilkan error konfigurasi. Steganografi lokal masih dapat diuji secara mandiri sebelum integrasi Drive diaktifkan.


## Struktur folder utama

```text
src/
  App.tsx
  styles.css
  lib/
    supabase.ts
    crypto.ts              # SHA-256 untuk integritas pesanan
    crypto-suite.ts        # Steganografi gambar LSB
    secure-media.ts        # Galeri dan proxy foto terenkripsi
supabase/
  config.toml
  migrations/
  functions/
    media-assets/
      index.ts             # AES-256-GCM dan Google Drive API
      .env.example         # Template secrets lokal, tanpa kredensial asli
  seed.sql
```
