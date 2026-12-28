library:
Docker
Node
supabase cli

jalankan:
npm install

cek container:
docker ps --format "table {{.Names}}\t{{.Ports}}"

buat env: 
Copy-Item .env.example .env
notepad .env

VITE_SUPABASE_URL=http://127.0.0.1:54331
VITE_SUPABASE_ANON_KEY=YOUR_LOCAL_ANON_KEY

pasang scoop:
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
irm get.scoop.sh | iex

install supabase cli: 
scoop bucket add supabase https://github.com/supabase/scoop-bucket.git
scoop install supabase
supabase --version

jalankan supabase cli:
supabase start
supabase status

masukan auth keys bagian publisable ke env.

jalankan aplikasi:
npm run dev

Role	Email	Password
Admin	admin@ghardecia.test	BakeryAdmin!2026
Customer	customer@ghardecia.test	BakeryUser!2026


untuk menjalankan ulang di powershell kalau terjadi error:
$supabase = Join-Path $env:USERPROFILE "scoop\shims\supabase.exe"
& $supabase --version
& $supabase stop
& $supabase start
& $supabase status

simple:
$supabase = Join-Path $env:USERPROFILE "scoop\shims\supabase.exe"
cd A:\ghardecia-bakery
& $supabase start



$supabase = Join-Path $env:USERPROFILE 'scoop\shims\supabase.exe'
Test-Path $supabase
& $supabase functions serve media-assets --env-file supabase/functions/media-assets/.env

npx supabase db push --remote
npx supabase migration list --remote
cd A:\ghardecia-bakery
npx supabase functions deploy media-assets