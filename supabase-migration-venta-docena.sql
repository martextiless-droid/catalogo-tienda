-- Agrega soporte para referencias de venta exclusiva por docena (múltiplos de 12)
-- manteniendo compatibilidad total con las referencias existentes (tramos 1, 6, 12 y 120).
BEGIN;

ALTER TABLE public.productos
  ADD COLUMN IF NOT EXISTS venta_por_docena boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS multiplo_venta integer NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'productos_multiplo_venta_check'
      AND conrelid = 'public.productos'::regclass
  ) THEN
    ALTER TABLE public.productos
      ADD CONSTRAINT productos_multiplo_venta_check
      CHECK (
        multiplo_venta >= 1
        AND (NOT venta_por_docena OR multiplo_venta = 12)
      );
  END IF;
END $$;

COMMENT ON COLUMN public.productos.venta_por_docena IS
  'Indica si la referencia se vende exclusivamente por docena (paquetes de 12 unidades).';
COMMENT ON COLUMN public.productos.multiplo_venta IS
  'Múltiplo obligatorio de venta al cotizar/agregar al carrito (1 por defecto; 12 cuando venta_por_docena es true).';

-- Permite que el administrador elimine tramos de 1 y 6 unidades cuando una referencia pasa a venta por docena.
GRANT DELETE ON TABLE public.precios TO authenticated;

DROP POLICY IF EXISTS "Admin autorizado puede eliminar precios" ON public.precios;
CREATE POLICY "Admin autorizado puede eliminar precios"
  ON public.precios
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = 'c1fd6ad7-15be-42a6-b239-0564bb34cba5'::uuid);

NOTIFY pgrst, 'reload schema';
COMMIT;
