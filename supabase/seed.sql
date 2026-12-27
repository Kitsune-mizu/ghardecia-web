-- Local demo accounts. Passwords are for localhost coursework only.
-- admin@ghardecia.test / BakeryAdmin!2026
-- customer@ghardecia.test / BakeryUser!2026
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, phone_change, phone_change_token, reauthentication_token
)
values
(
  '00000000-0000-0000-0000-000000000000', 'a1000000-0000-4000-8000-000000000001',
  'authenticated', 'authenticated', 'admin@ghardecia.test',
  extensions.crypt('BakeryAdmin!2026', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{"full_name":"Ghardecia Admin"}'::jsonb, now(), now(), '', '', '', '', '', '', '', ''
),
(
  '00000000-0000-0000-0000-000000000000', 'a2000000-0000-4000-8000-000000000002',
  'authenticated', 'authenticated', 'customer@ghardecia.test',
  extensions.crypt('BakeryUser!2026', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{"full_name":"Demo Customer"}'::jsonb, now(), now(), '', '', '', '', '', '', '', ''
)
on conflict (id) do nothing;

insert into auth.identities (
  id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
)
values
(
  gen_random_uuid(), 'a1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001',
  '{"sub":"a1000000-0000-4000-8000-000000000001","email":"admin@ghardecia.test","email_verified":true}'::jsonb,
  'email', now(), now(), now()
),
(
  gen_random_uuid(), 'a2000000-0000-4000-8000-000000000002', 'a2000000-0000-4000-8000-000000000002',
  '{"sub":"a2000000-0000-4000-8000-000000000002","email":"customer@ghardecia.test","email_verified":true}'::jsonb,
  'email', now(), now(), now()
)
on conflict (provider_id, provider) do nothing;

insert into public.profiles (id, full_name, role)
values
  ('a1000000-0000-4000-8000-000000000001', 'Ghardecia Admin', 'admin'),
  ('a2000000-0000-4000-8000-000000000002', 'Demo Customer', 'customer')
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role;

insert into public.products (slug, name, category, description, price, stock, image_url, is_featured)
values
  ('roti-unyil', 'Roti Unyil', 'Roti', 'Roti mungil dengan tekstur lembut dan isian yang kaya rasa. Cocok untuk teman berbagi.', 6500, 48, 'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=900&q=85', true),
  ('pie-buah', 'Pie Buah', 'Pastry', 'Kulit pie renyah dengan vla lembut dan topping buah segar.', 12000, 30, 'https://images.unsplash.com/photo-1488477181946-6428a0291777?auto=format&fit=crop&w=900&q=85', true),
  ('soes-vanilla', 'Soes Vanilla', 'Pastry', 'Kue soes ringan dengan isian krim vanilla yang lembut.', 8000, 36, 'https://images.unsplash.com/photo-1551024506-0bccd828d307?auto=format&fit=crop&w=900&q=85', false),
  ('roti-sobek', 'Roti Sobek', 'Roti', 'Roti keluarga yang empuk, nikmat disobek dan dinikmati bersama.', 28000, 18, 'https://images.unsplash.com/photo-1608198093002-ad4e005484df?auto=format&fit=crop&w=900&q=85', true),
  ('cinnamon-roll', 'Cinnamon Roll', 'Pastry', 'Gulungan roti kayu manis dengan glaze manis yang wangi.', 18000, 22, 'https://images.unsplash.com/photo-1509365465985-25d11c17e812?auto=format&fit=crop&w=900&q=85', true),
  ('donat-gula', 'Donat Gula', 'Donat', 'Donat klasik yang empuk dengan taburan gula halus.', 9000, 40, 'https://images.unsplash.com/photo-1551024506-0bccd828d307?auto=format&fit=crop&w=900&q=85', false),
  ('pudding-cup', 'Pudding Cup', 'Dessert', 'Puding lembut dalam cup praktis untuk pencuci mulut.', 10000, 25, 'https://images.unsplash.com/photo-1488477181946-6428a0291777?auto=format&fit=crop&w=900&q=85', false),
  ('birthday-box', 'Celebration Box', 'Hampers', 'Pilihan pastry untuk hadiah kecil dan momen spesial.', 82000, 10, 'https://images.unsplash.com/photo-1608198093002-ad4e005484df?auto=format&fit=crop&w=900&q=85', true)
on conflict (slug) do update set
  name = excluded.name,
  category = excluded.category,
  description = excluded.description,
  price = excluded.price,
  image_url = excluded.image_url,
  is_featured = excluded.is_featured,
  is_available = true,
  updated_at = now();
