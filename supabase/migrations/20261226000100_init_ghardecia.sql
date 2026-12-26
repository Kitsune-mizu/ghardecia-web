-- Ghardecia Bakery: schema, role-based access, orders and SHA-256 integrity.
create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default 'Customer',
  role text not null default 'customer' check (role in ('admin', 'customer')),
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  category text not null,
  description text not null default '',
  price integer not null check (price >= 0),
  stock integer not null default 0 check (stock >= 0),
  image_url text not null default '',
  is_featured boolean not null default false,
  is_available boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  customer_name text not null,
  phone text not null,
  delivery_address text not null,
  notes text not null default '',
  payment_method text not null default 'transfer' check (payment_method in ('transfer', 'cod')),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'processing', 'ready', 'completed', 'cancelled')),
  subtotal integer not null default 0 check (subtotal >= 0),
  delivery_fee integer not null default 10000 check (delivery_fee >= 0),
  total integer not null default 0 check (total >= 0),
  integrity_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  product_name text not null,
  unit_price integer not null check (unit_price >= 0),
  quantity integer not null check (quantity > 0),
  line_total integer not null check (line_total >= 0),
  created_at timestamptz not null default now()
);

create index if not exists products_available_category_idx on public.products (is_available, category);
create index if not exists products_featured_idx on public.products (is_featured) where is_available = true;
create index if not exists orders_user_created_idx on public.orders (user_id, created_at desc);
create index if not exists orders_status_created_idx on public.orders (status, created_at desc);
create index if not exists order_items_order_id_idx on public.order_items (order_id);

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin'
  );
$$;

create or replace function private.order_integrity_payload(p_order_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'order_id', o.id::text,
    'user_id', o.user_id::text,
    'customer_name', o.customer_name,
    'phone', o.phone,
    'delivery_address', o.delivery_address,
    'notes', o.notes,
    'payment_method', o.payment_method,
    'subtotal', o.subtotal,
    'delivery_fee', o.delivery_fee,
    'total', o.total,
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'product_id', oi.product_id::text,
          'product_name', oi.product_name,
          'unit_price', oi.unit_price,
          'quantity', oi.quantity,
          'line_total', oi.line_total
        ) order by oi.product_name, oi.product_id
      )
      from public.order_items oi where oi.order_id = o.id
    ), '[]'::jsonb)
  )
  from public.orders o
  where o.id = p_order_id;
$$;

alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

create policy "profiles: read own or admin" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));

create policy "products: public reads available" on public.products
  for select to anon, authenticated
  using (is_available = true or (select private.is_admin()));
create policy "products: admin insert" on public.products
  for insert to authenticated
  with check ((select private.is_admin()));
create policy "products: admin update" on public.products
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy "products: admin delete" on public.products
  for delete to authenticated
  using ((select private.is_admin()));

create policy "orders: owner or admin reads" on public.orders
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "orders: admin updates" on public.orders
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "order items: order owner or admin reads" on public.order_items
  for select to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_id
        and (o.user_id = (select auth.uid()) or (select private.is_admin()))
    )
  );

-- Internal helpers are not exposed via the Supabase Data API.
grant usage on schema private to anon, authenticated;
grant execute on function private.is_admin() to anon, authenticated;
revoke all on function private.order_integrity_payload(uuid) from public, anon, authenticated;

-- Creates an order transactionally. Product prices and stock are re-read on the database.
create or replace function public.create_order(
  p_customer_name text,
  p_phone text,
  p_delivery_address text,
  p_notes text,
  p_payment_method text,
  p_items jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  v_order_id uuid;
  v_line jsonb;
  v_product record;
  v_quantity integer;
  v_subtotal integer := 0;
  v_delivery_fee integer;
  v_total integer;
  v_hash text;
  v_item_count integer := 0;
  v_payload jsonb;
begin
  if (select auth.uid()) is null then
    raise exception 'Silakan login sebelum membuat pesanan.';
  end if;
  if length(trim(coalesce(p_customer_name, ''))) < 2 then
    raise exception 'Nama penerima wajib diisi.';
  end if;
  if length(trim(coalesce(p_phone, ''))) < 8 then
    raise exception 'Nomor telepon tidak valid.';
  end if;
  if length(trim(coalesce(p_delivery_address, ''))) < 8 then
    raise exception 'Alamat pengiriman terlalu singkat.';
  end if;
  if p_payment_method not in ('transfer', 'cod') then
    raise exception 'Metode pembayaran tidak valid.';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Keranjang masih kosong.';
  end if;
  if jsonb_array_length(p_items) > 30 then
    raise exception 'Terlalu banyak jenis produk dalam satu pesanan.';
  end if;

  insert into public.orders (
    user_id, customer_name, phone, delivery_address, notes, payment_method,
    status, subtotal, delivery_fee, total
  ) values (
    (select auth.uid()), trim(p_customer_name), trim(p_phone), trim(p_delivery_address),
    coalesce(trim(p_notes), ''), p_payment_method, 'pending', 0, 10000, 10000
  ) returning id into v_order_id;

  for v_line in select value from jsonb_array_elements(p_items)
  loop
    v_quantity := (v_line ->> 'quantity')::integer;
    if v_quantity < 1 or v_quantity > 50 then
      raise exception 'Jumlah produk harus antara 1 sampai 50.';
    end if;

    select p.id, p.name, p.price, p.stock
      into v_product
      from public.products p
      where p.id = (v_line ->> 'product_id')::uuid
        and p.is_available = true
      for update;

    if not found then
      raise exception 'Salah satu produk sudah tidak tersedia.';
    end if;
    if v_product.stock < v_quantity then
      raise exception 'Stok % tidak mencukupi. Sisa stok: %.', v_product.name, v_product.stock;
    end if;

    insert into public.order_items (order_id, product_id, product_name, unit_price, quantity, line_total)
    values (v_order_id, v_product.id, v_product.name, v_product.price, v_quantity, v_product.price * v_quantity);

    update public.products
      set stock = stock - v_quantity, updated_at = now()
      where id = v_product.id;

    v_subtotal := v_subtotal + (v_product.price * v_quantity);
    v_item_count := v_item_count + 1;
  end loop;

  if v_item_count = 0 then
    raise exception 'Keranjang masih kosong.';
  end if;

  v_delivery_fee := case when v_subtotal >= 150000 then 0 else 10000 end;
  v_total := v_subtotal + v_delivery_fee;

  update public.orders
    set subtotal = v_subtotal,
        delivery_fee = v_delivery_fee,
        total = v_total,
        updated_at = now()
    where id = v_order_id;

  v_payload := private.order_integrity_payload(v_order_id);
  v_hash := encode(extensions.digest(convert_to(v_payload::text, 'UTF8'), 'sha256'), 'hex');
  update public.orders set integrity_hash = v_hash where id = v_order_id;

  return v_order_id;
end;
$$;

create or replace function public.verify_order_integrity(p_order_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  v_saved_hash text;
  v_actual_hash text;
  v_owner uuid;
begin
  select o.integrity_hash, o.user_id
    into v_saved_hash, v_owner
    from public.orders o
    where o.id = p_order_id;
  if not found then
    raise exception 'Pesanan tidak ditemukan.';
  end if;
  if v_owner <> (select auth.uid()) and not private.is_admin() then
    raise exception 'Tidak memiliki akses untuk memeriksa pesanan ini.';
  end if;
  v_actual_hash := encode(
    extensions.digest(convert_to(private.order_integrity_payload(p_order_id)::text, 'UTF8'), 'sha256'),
    'hex'
  );
  return coalesce(v_saved_hash = v_actual_hash, false);
end;
$$;

revoke all on function public.create_order(text, text, text, text, text, jsonb) from public, anon;
grant execute on function public.create_order(text, text, text, text, text, jsonb) to authenticated;
revoke all on function public.verify_order_integrity(uuid) from public, anon;
grant execute on function public.verify_order_integrity(uuid) to authenticated;

-- Data API table privileges; RLS still decides which rows are visible or mutable.
grant select on public.products to anon, authenticated;
grant insert, update, delete on public.products to authenticated;
grant select on public.profiles, public.orders, public.order_items to authenticated;
grant update on public.orders to authenticated;
