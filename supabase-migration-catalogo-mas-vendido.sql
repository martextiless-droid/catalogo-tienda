-- Expone al catálogo solo el producto líder y sus unidades netas por periodo.
-- Usa las ventas del POS, descuenta devoluciones y excluye ventas anuladas.
BEGIN;

CREATE OR REPLACE FUNCTION public.catalogo_productos_mas_vendidos()
RETURNS TABLE(
  periodo text,
  producto_id bigint,
  referencia text,
  nombre text,
  imagen_url text,
  imagenes_url text[],
  unidades bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH reloj AS (
    SELECT timezone('America/Bogota', now()) AS ahora_local
  ), periodos AS (
    SELECT 'semana'::text AS periodo, date_trunc('week', ahora_local) AS inicio_local, ahora_local AS fin_local FROM reloj
    UNION ALL
    SELECT 'mes', date_trunc('month', ahora_local), ahora_local FROM reloj
    UNION ALL
    SELECT 'anio', date_trunc('year', ahora_local), ahora_local FROM reloj
  ), unidades_netas AS (
    SELECT
      pr.periodo,
      vi.producto_id,
      sum(GREATEST(vi.cantidad::bigint - COALESCE(devueltas.cantidad, 0), 0))::bigint AS unidades
    FROM periodos pr
    JOIN public.pos_ventas v
      ON v.creada_en >= (pr.inicio_local AT TIME ZONE 'America/Bogota')
     AND v.creada_en <  (pr.fin_local AT TIME ZONE 'America/Bogota')
     AND v.estado <> 'anulada'
    JOIN public.pos_venta_items vi ON vi.venta_id = v.id
    JOIN public.productos producto
      ON producto.id = vi.producto_id
     AND COALESCE(producto.publicado, false)
     AND NOT COALESCE(producto.eliminado, false)
    LEFT JOIN LATERAL (
      SELECT sum(di.cantidad)::bigint AS cantidad
      FROM public.pos_devoluciones d
      JOIN public.pos_devolucion_items di ON di.devolucion_id = d.id
      WHERE d.venta_id = v.id AND di.venta_item_id = vi.id
    ) devueltas ON true
    GROUP BY pr.periodo, vi.producto_id
  ), lideres AS (
    SELECT
      un.periodo,
      un.producto_id,
      un.unidades,
      row_number() OVER (PARTITION BY un.periodo ORDER BY un.unidades DESC, un.producto_id) AS posicion
    FROM unidades_netas un
    WHERE un.unidades > 0
  )
  SELECT
    l.periodo,
    p.id,
    p.referencia,
    p.nombre,
    p.imagen_url,
    p.imagenes_url,
    l.unidades
  FROM lideres l
  JOIN public.productos p ON p.id = l.producto_id
  WHERE l.posicion = 1
    AND COALESCE(p.publicado, false)
    AND NOT COALESCE(p.eliminado, false)
  ORDER BY CASE l.periodo WHEN 'semana' THEN 1 WHEN 'mes' THEN 2 ELSE 3 END;
$$;

REVOKE ALL ON FUNCTION public.catalogo_productos_mas_vendidos() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalogo_productos_mas_vendidos() TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
