-- 1. Event trigger hanya boleh berjalan sebagai trigger,
-- bukan dipanggil langsung melalui RPC oleh client.
REVOKE ALL ON FUNCTION public.rls_auto_enable()
FROM PUBLIC, anon, authenticated, service_role;


-- 2. Batasi RPC checkout hanya untuk pengguna login.
REVOKE ALL ON FUNCTION public.create_order(
  text, text, text, text, text, jsonb
)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.create_order(
  text, text, text, text, text, jsonb
) TO authenticated;

ALTER FUNCTION public.create_order(
  text, text, text, text, text, jsonb
) SET search_path = '';


-- 3. Batasi pemeriksaan integritas hanya untuk pengguna login.
REVOKE ALL ON FUNCTION public.verify_order_integrity(uuid)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.verify_order_integrity(uuid)
TO authenticated;

ALTER FUNCTION public.verify_order_integrity(uuid)
SET search_path = '';


-- 4. Tambahkan indeks untuk foreign key yang belum terindeks.
CREATE INDEX IF NOT EXISTS order_items_product_id_idx
ON public.order_items (product_id);

CREATE INDEX IF NOT EXISTS product_image_assets_created_by_idx
ON public.product_image_assets (created_by);


-- 5. Dokumentasikan fungsi yang memang memiliki hak khusus.
COMMENT ON FUNCTION public.rls_auto_enable() IS
'Trigger-only helper. Direct client execution is revoked.';

COMMENT ON FUNCTION public.create_order(
  text, text, text, text, text, jsonb
) IS
'Authenticated checkout RPC. SECURITY DEFINER is required for atomic stock validation and order creation.';

COMMENT ON FUNCTION public.verify_order_integrity(uuid) IS
'Authenticated order-integrity verification RPC with owner/admin validation.';