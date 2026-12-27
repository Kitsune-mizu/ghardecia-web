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

Akun demo dan panel pengisian otomatis hanya aktif pada development build (`npm run dev`). Jangan menjalankan seed lokal pada database produksi dan jangan memakai kredensial demo untuk deployment. Crypto Lab menyimpan proses aktif serta riwayat pada IndexedDB browser lokal; data ini tidak dikirim ke server hanya karena disimpan sebagai riwayat. Pada perangkat bersama, gunakan **Reset riwayat** setelah selesai.

## Crypto Lab — perlindungan foto produk

Crypto Lab mempunyai tiga halaman yang mengikuti satu alur kerja:

1. **Proses gambar** — pilih satu gambar sekali saja, isi teks tersembunyi dan/atau deskripsi, lalu lengkapi metadata PNG: Title, Author, Source/Origin, dan Copyright.
2. **Uji & dekripsi** — periksa gambar apakah memiliki payload steganografi, baca metadata PNG, bandingkan dengan gambar asli, atau dekripsi file `.enc` kembali menjadi PNG dengan nama normal.
3. **Galeri Drive** — tampilkan aset terenkripsi yang terdaftar dari Crypto Lab. Nama file aslinya dibuka dari metadata terenkripsi oleh backend, dan thumbnail didekripsi saat diminta.

### Alur sisipkan dan analisis

- Steganografi LSB menyimpan teks dan/atau deskripsi di bit RGB gambar. Minimal salah satu dari keduanya harus diisi.
- Hasil disimpan sebagai PNG, kemudian ditambahkan metadata PNG standar melalui chunk `iTXt` dan paket XMP: Title, Description, Author, Source, Copyright, dan Comment.
- Halaman menampilkan perbandingan foto asli dan PNG keluaran. Analisis mencakup resolusi, total piksel, ukuran file, kapasitas dan jumlah byte payload, MSE, PSNR, MAE, jumlah piksel berubah, persentase piksel berubah, serta fingerprint SHA-256. Grafik membandingkan ukuran file dan persentase perubahan piksel.
- Setelah proses selesai, pilih **Simpan PNG lokal** atau **Lanjut ke enkripsi**. Tombol lanjut otomatis meneruskan PNG hasil; file tidak perlu dipilih ulang.

**Penting tentang metadata:** deskripsi tidak lagi hanya berada di payload LSB. Nilai Description/Author/Source juga ditulis ke metadata PNG iTXt dan XMP sehingga aplikasi pembaca metadata dapat menginspeksinya. Dukungan Windows Explorer terhadap metadata PNG berbeda-beda; tidak semua field selalu tampil pada tab Details. Tab Digital Signatures bukan tempat untuk deskripsi gambar. Untuk hasil yang konsisten, gunakan halaman **Uji & dekripsi** di aplikasi ini atau aplikasi pemeriksa PNG/XMP.

### Alur enkripsi dan penyimpanan

- Tahap enkripsi menerima PNG dari langkah sisipkan secara otomatis.
- Backend mengenkripsi seluruh PNG beserta nama file aslinya menggunakan AES-256-GCM. Kunci 256-bit hanya ada pada secret Edge Function; browser tidak pernah menerima kuncinya.
- Sesudah enkripsi, aplikasi memperlihatkan ukuran file .enc, algoritma, IV/authentication envelope, dan fingerprint SHA-256.
- **Simpan file .enc lokal** mengunduh hasil terenkripsi ke perangkat. **Simpan file terenkripsi ke Drive** mengirim blob .enc tersebut ke backend, memverifikasi envelope, kemudian menyimpannya ke Google Drive menggunakan nama acak `<uuid>.enc`. Nama normal disimpan sebagai ciphertext di Supabase.
- Preview dari Drive didekripsi sementara di backend ketika admin memintanya. PNG tidak ditulis sebagai file permanen di server.

### Riwayat dan reset

Proses aktif, Blob gambar asli, PNG hasil, file .enc, metadata, dan daftar maksimal 40 aktivitas disimpan di **IndexedDB browser**. Reload halaman tidak menghapus pekerjaan. Penyimpanan berlaku pada browser/perangkat dan origin yang sama; menghapus data situs/browser atau berganti perangkat dapat menghilangkannya. Tombol **Reset riwayat** menghapus pekerjaan aktif dan daftar riwayat pada browser tersebut. Reset tidak menghapus file yang sudah disimpan ke Drive.

### Uji gambar dan dekripsi

- Pilih satu gambar untuk membaca metadata PNG dan mencari payload LSB. Foto asli kedua bersifat opsional untuk menghitung MSE, MAE, PSNR, pixel delta, dan persentase piksel yang berubah.
- Bila payload terdeteksi, aplikasi menampilkan teks dan deskripsi yang diekstrak.
- Pilih file `.enc` pada bagian dekripsi. Edge Function memeriksa authentication tag AES-GCM, lalu mengembalikan PNG dan nama aslinya. Preview dan tombol **Simpan gambar hasil dekripsi** tersedia setelah berhasil. File yang didekripsi tidak otomatis dimasukkan lagi ke Drive.
- SHA-256 adalah checksum/fingerprint untuk mendeteksi perubahan byte, bukan tanda tangan digital berbasis sertifikat.

### Foto untuk katalog produk

Pada **Admin → Produk → Tambah/Edit Produk**, foto hanya dapat ditentukan melalui URL HTTP/HTTPS atau galeri aset terenkripsi dari Drive. Upload file lokal dinonaktifkan pada form produk.

Galeri mengambil daftar aset yang dibuat dan dicatat melalui Crypto Lab, otomatis mendekripsi nama file, lalu memuat thumbnail melalui endpoint backend yang terautentikasi. Saat aset dipilih, database produk menyimpan referensi `ghardecia-asset:<uuid>`; katalog meminta gambar melalui Edge Function. Server hanya menyajikan aset untuk produk yang tersedia atau admin yang terautentikasi.

### Algoritma dan batasan

- **LSB** menjaga teks/deskripsi dalam payload piksel, namun bukan watermark tahan manipulasi. Crop, resize, filter, atau kompresi ulang dapat merusak payload.
- **PNG iTXt + XMP** menyimpan metadata yang dapat diperiksa oleh aplikasi yang kompatibel. Mengedit/mengekspor ulang gambar melalui aplikasi tertentu dapat membuang metadata tersebut.
- **AES-256-GCM** melindungi isi gambar dan nama file saat disimpan sebagai .enc. Setelah gambar ditampilkan sebagai PNG di browser/katalog, pengguna tetap dapat menyimpan atau mengambil screenshot.
- **SHA-256** tetap dipakai terpisah untuk integritas pesanan dan fingerprint file.

Lenis digunakan untuk transisi scroll yang lebih halus di seluruh aplikasi. Versi paket yang dikunci saat perubahan ini adalah 1.3.32.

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
    crypto-suite.ts        # LSB, metadata PNG iTXt/XMP, perbandingan piksel dan SHA-256
    crypto-history.ts      # Penyimpanan workflow dan riwayat Crypto Lab di IndexedDB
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
