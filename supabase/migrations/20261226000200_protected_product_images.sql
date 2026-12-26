-- Store only encrypted Google Drive references and encrypted file names in Supabase.
create table if not exists public.product_image_assets (
  id uuid primary key default gen_random_uuid(),
  drive_file_id text not null unique,
  filename_ciphertext text not null,
  mime_type text not null default 'image/png' check (mime_type = 'image/png'),
  byte_size bigint not null check (byte_size > 0 and byte_size <= 26214400),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

alter table public.product_image_assets enable row level security;

-- No client policies or table grants are intentionally created.
-- The media-assets Edge Function accesses this table with its server-only service key,
-- validates admin role from public.profiles, and serves decrypted images only for published products.
revoke all on public.product_image_assets from public, anon, authenticated;
grant all on public.product_image_assets to service_role;
