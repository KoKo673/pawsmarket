-- Recreate the one clinic whose three products were orphaned.
--
-- «کلینیک دامپزشکی فلی وت» and its earlier copy both went out as duplicates
-- of each other, and each carried three products — but after both were
-- deleted the products pointed at a store id that no longer existed. It is
-- a real clinic (address, opening hours, description all present in the
-- backup), so the row is restored under its original id and the products
-- reattach themselves.
INSERT INTO stores (id, name, address, location, created_at, category,
                    description, opens_at, closes_at, slug, image_url,
                    categories, enriched_at, search_text, code, code_utm)
VALUES (
  10210,
  'کلینیک دامپزشکی فلی وت',
  'خیابان کمانی، tehran',
  ST_SetSRID(ST_MakePoint(51.4316, 35.7414), 4326),
  '2026-10-06 15:25:09.58+00'::timestamptz,
  'vet',
  '«کلینیک دامپزشکی فلی وت» — کلینیک دامپزشکی در خیابان کمانی؛ معاینه، واکسیناسیون و درمان تحت نظر دامپزشک.',
  '08:00', '20:00',
  'klynyk-dampzshky-fly-vt-2',
  'images/stores/generated/vet-a.jpg',
  ARRAY['معاینه و درمان', 'واکسیناسیون', 'غذای درمانی', 'مکمل و دارو'],
  '2026-10-29 11:58:05.821449+00'::timestamptz,
  'کلینیک دامپزشکی فلی وت vet «کلینیک دامپزشکی فلی وت» — کلینیک دامپزشکی در خیابان کمانی؛ معاینه، واکسیناسیون و درمان تحت نظر دامپزشک.',
  paws_short_code(10210),
  'w8z'
)
ON CONFLICT (id) DO NOTHING
RETURNING id, name;

SELECT 'orphan_products_after' AS check, count(*) AS n
FROM products WHERE store_id IS NOT NULL
  AND store_id NOT IN (SELECT id FROM stores);
