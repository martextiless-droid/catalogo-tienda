-- Acceso multiusuario al POS con roles de administrador y vendedor.
BEGIN;

CREATE TABLE IF NOT EXISTS public.pos_usuarios (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  nombre text NOT NULL DEFAULT '',
  rol text NOT NULL CHECK (rol IN ('admin','vendedor')),
  activo boolean NOT NULL DEFAULT true,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.pos_usuarios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pos_usuarios FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pos_usuarios TO service_role;

INSERT INTO public.pos_usuarios(user_id,nombre,rol,activo)
VALUES ('c1fd6ad7-15be-42a6-b239-0564bb34cba5'::uuid,'Administrador principal','admin',true)
ON CONFLICT (user_id) DO UPDATE SET rol='admin',activo=true,actualizado_en=now();

CREATE OR REPLACE FUNCTION public.pos_es_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS (SELECT 1 FROM public.pos_usuarios u WHERE u.user_id=(SELECT auth.uid()) AND u.activo AND u.rol='admin')
$$;
CREATE OR REPLACE FUNCTION public.pos_puede_vender()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS (SELECT 1 FROM public.pos_usuarios u WHERE u.user_id=(SELECT auth.uid()) AND u.activo AND u.rol IN ('admin','vendedor'))
$$;
CREATE OR REPLACE FUNCTION public.pos_rol_actual()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT u.rol FROM public.pos_usuarios u WHERE u.user_id=(SELECT auth.uid()) AND u.activo LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.pos_es_admin(),public.pos_puede_vender(),public.pos_rol_actual() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pos_es_admin(),public.pos_puede_vender(),public.pos_rol_actual() TO authenticated;

ALTER TABLE public.pos_ventas ADD COLUMN IF NOT EXISTS vendedor uuid DEFAULT auth.uid();
ALTER TABLE public.pos_cotizaciones ADD COLUMN IF NOT EXISTS vendedor uuid DEFAULT auth.uid();
CREATE INDEX IF NOT EXISTS pos_ventas_vendedor_fecha ON public.pos_ventas(vendedor,creada_en DESC);
CREATE INDEX IF NOT EXISTS pos_cotizaciones_vendedor_fecha ON public.pos_cotizaciones(vendedor,creada_en DESC);

-- Reemplaza las comprobaciones ligadas a la cuenta anterior en funciones POS.
-- Solo las funciones que registran ventas, consultan saldo de cliente o gestionan
-- cotizaciones aceptan también vendedores; las demás quedan solo para admin.
DO $$
DECLARE f record; definicion text; autorizacion text;
BEGIN
  FOR f IN
    SELECT p.oid,p.proname,p.prosrc
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname LIKE 'pos_%'
      AND p.prosrc LIKE '%auth.uid() IS DISTINCT FROM ''c1fd6ad7-15be-42a6-b239-0564bb34cba5''::uuid%'
  LOOP
    autorizacion := CASE WHEN f.proname IN (
      'pos_existencia','pos_registrar_venta','pos_registrar_venta_detallada',
      'pos_obtener_cuenta_cliente','pos_vincular_cliente_venta'
    ) THEN 'NOT public.pos_puede_vender()' ELSE 'NOT public.pos_es_admin()' END;
    definicion := pg_get_functiondef(f.oid);
    definicion := replace(definicion,
      'auth.uid() IS DISTINCT FROM ''c1fd6ad7-15be-42a6-b239-0564bb34cba5''::uuid',
      autorizacion);
    EXECUTE definicion;
  END LOOP;
END $$;

-- Cotizaciones: vendedores solo consultan y modifican las propias.
CREATE OR REPLACE FUNCTION public.pos_guardar_cotizacion(p_cotizacion jsonb,p_id bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  v_items jsonb:=COALESCE(p_cotizacion->'items','[]'::jsonb);
  v_total numeric(14,2); v_estado text; v_result jsonb; v_id bigint; v_vendedor uuid;
BEGIN
  IF NOT public.pos_puede_vender() THEN RAISE EXCEPTION 'No autorizado'; END IF;
  IF jsonb_typeof(v_items)<>'array' OR jsonb_array_length(v_items)=0 THEN RAISE EXCEPTION 'Agrega productos a la cotización'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_items) x
    WHERE COALESCE(NULLIF(x->>'producto_id','')::bigint,0)<=0
       OR COALESCE(NULLIF(x->>'cantidad','')::integer,0)<=0
       OR COALESCE(NULLIF(x->>'precio_unitario','')::numeric,-1)<0) THEN
    RAISE EXCEPTION 'Revisa productos, cantidades y precios de la cotización';
  END IF;
  SELECT COALESCE(sum((x->>'cantidad')::numeric*(x->>'precio_unitario')::numeric),0)
    INTO v_total FROM jsonb_array_elements(v_items) x;
  IF p_id IS NULL THEN
    INSERT INTO public.pos_cotizaciones(cliente,nivel_precio,items,entrega,observacion,subtotal,vendedor)
      VALUES(COALESCE(p_cotizacion->'cliente','{}'::jsonb),NULLIF(p_cotizacion->>'nivel_precio',''),v_items,
        COALESCE(p_cotizacion->'entrega','{}'::jsonb),NULLIF(btrim(p_cotizacion->>'observacion'),''),v_total,auth.uid())
      RETURNING id INTO v_id;
    UPDATE public.pos_cotizaciones SET numero='COT-'||lpad(v_id::text,6,'0') WHERE id=v_id;
  ELSE
    SELECT estado,vendedor INTO v_estado,v_vendedor FROM public.pos_cotizaciones
      WHERE id=p_id AND (vendedor=auth.uid() OR public.pos_es_admin()) FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Cotización no encontrada o no autorizada'; END IF;
    IF v_estado<>'pendiente' THEN RAISE EXCEPTION 'Solo se pueden modificar cotizaciones pendientes'; END IF;
    UPDATE public.pos_cotizaciones SET cliente=COALESCE(p_cotizacion->'cliente','{}'::jsonb),
      nivel_precio=NULLIF(p_cotizacion->>'nivel_precio',''),items=v_items,
      entrega=COALESCE(p_cotizacion->'entrega','{}'::jsonb),
      observacion=NULLIF(btrim(p_cotizacion->>'observacion'),''),subtotal=v_total,actualizada_en=now()
      WHERE id=p_id;
    v_id:=p_id;
  END IF;
  SELECT to_jsonb(c) INTO v_result FROM public.pos_cotizaciones c WHERE c.id=v_id;
  RETURN v_result;
END $$;

CREATE OR REPLACE FUNCTION public.pos_marcar_cotizacion_vendida(p_cotizacion_id bigint,p_venta_id bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_estado text; v_dueño_cot uuid; v_dueño_venta uuid; v_result jsonb;
BEGIN
  IF NOT public.pos_puede_vender() THEN RAISE EXCEPTION 'No autorizado'; END IF;
  SELECT vendedor INTO v_dueño_venta FROM public.pos_ventas WHERE id=p_venta_id;
  IF NOT FOUND OR (v_dueño_venta<>auth.uid() AND NOT public.pos_es_admin()) THEN RAISE EXCEPTION 'Venta no encontrada o no autorizada'; END IF;
  SELECT estado,vendedor INTO v_estado,v_dueño_cot FROM public.pos_cotizaciones WHERE id=p_cotizacion_id FOR UPDATE;
  IF NOT FOUND OR (v_dueño_cot<>auth.uid() AND NOT public.pos_es_admin()) THEN RAISE EXCEPTION 'Cotización no encontrada o no autorizada'; END IF;
  IF v_estado='vendida' AND EXISTS(SELECT 1 FROM public.pos_cotizaciones WHERE id=p_cotizacion_id AND venta_id=p_venta_id) THEN
    SELECT to_jsonb(c) INTO v_result FROM public.pos_cotizaciones c WHERE c.id=p_cotizacion_id; RETURN v_result;
  END IF;
  IF v_estado<>'pendiente' THEN RAISE EXCEPTION 'La cotización ya no está pendiente'; END IF;
  UPDATE public.pos_cotizaciones SET estado='vendida',venta_id=p_venta_id,actualizada_en=now() WHERE id=p_cotizacion_id;
  SELECT to_jsonb(c) INTO v_result FROM public.pos_cotizaciones c WHERE c.id=p_cotizacion_id;
  RETURN v_result;
END $$;

CREATE OR REPLACE FUNCTION public.pos_cancelar_cotizacion(p_cotizacion_id bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_result jsonb;
BEGIN
  IF NOT public.pos_puede_vender() THEN RAISE EXCEPTION 'No autorizado'; END IF;
  UPDATE public.pos_cotizaciones SET estado='cancelada',actualizada_en=now()
    WHERE id=p_cotizacion_id AND estado='pendiente'
      AND (vendedor=auth.uid() OR public.pos_es_admin());
  IF NOT FOUND THEN RAISE EXCEPTION 'Cotización pendiente no encontrada o no autorizada'; END IF;
  SELECT to_jsonb(c) INTO v_result FROM public.pos_cotizaciones c WHERE c.id=p_cotizacion_id;
  RETURN v_result;
END $$;

-- Stock resumido y lector de códigos: no expone costos ni historial a vendedores.
CREATE OR REPLACE FUNCTION public.pos_stock_disponible()
RETURNS TABLE(producto_id bigint,variante_id bigint,cantidad integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.pos_puede_vender() THEN RAISE EXCEPTION 'No autorizado'; END IF;
  RETURN QUERY SELECT m.producto_id,m.variante_id,COALESCE(sum(m.cantidad),0)::integer
    FROM public.pos_movimientos_inventario m GROUP BY m.producto_id,m.variante_id;
END $$;

CREATE OR REPLACE FUNCTION public.pos_codigos_barras()
RETURNS TABLE(producto_id bigint,codigo_barras text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.pos_puede_vender() THEN RAISE EXCEPTION 'No autorizado'; END IF;
  RETURN QUERY SELECT c.producto_id,c.codigo_barras FROM public.pos_producto_config c WHERE c.codigo_barras IS NOT NULL;
END $$;
REVOKE ALL ON FUNCTION public.pos_stock_disponible(),public.pos_codigos_barras() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pos_stock_disponible(),public.pos_codigos_barras() TO authenticated;

-- Sustituye las políticas antiguas y define el alcance de cada rol.
DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT schemaname,tablename,policyname FROM pg_policies
    WHERE schemaname='public' AND tablename = ANY(ARRAY[
      'pos_producto_config','pos_producto_precios_clase','pos_ventas','pos_venta_items','pos_pagos',
      'pos_movimientos_inventario','pos_devoluciones','pos_devolucion_items','pos_cotizaciones',
      'pos_clientes','pos_producto_variantes','pos_cambios','pos_recaudos_contra_entrega','pos_gastos'
    ])
  LOOP EXECUTE format('DROP POLICY %I ON %I.%I',p.policyname,p.schemaname,p.tablename); END LOOP;
END $$;

CREATE POLICY "POS config solo admin" ON public.pos_producto_config FOR SELECT TO authenticated USING (public.pos_es_admin());
CREATE POLICY "POS config administra admin" ON public.pos_producto_config FOR ALL TO authenticated USING (public.pos_es_admin()) WITH CHECK (public.pos_es_admin());
CREATE POLICY "POS precios clase roles activos" ON public.pos_producto_precios_clase FOR SELECT TO authenticated USING (public.pos_puede_vender());
CREATE POLICY "POS precios clase administra admin" ON public.pos_producto_precios_clase FOR ALL TO authenticated USING (public.pos_es_admin()) WITH CHECK (public.pos_es_admin());
CREATE POLICY "POS ventas propias o admin" ON public.pos_ventas FOR SELECT TO authenticated USING (public.pos_es_admin() OR vendedor=(SELECT auth.uid()));
CREATE POLICY "POS items venta propia o admin" ON public.pos_venta_items FOR SELECT TO authenticated USING (public.pos_es_admin() OR EXISTS(SELECT 1 FROM public.pos_ventas v WHERE v.id=venta_id AND v.vendedor=(SELECT auth.uid())));
CREATE POLICY "POS pagos venta propia o admin" ON public.pos_pagos FOR SELECT TO authenticated USING (public.pos_es_admin() OR EXISTS(SELECT 1 FROM public.pos_ventas v WHERE v.id=venta_id AND v.vendedor=(SELECT auth.uid())));
CREATE POLICY "POS clientes lectura equipo" ON public.pos_clientes FOR SELECT TO authenticated USING (public.pos_puede_vender());
CREATE POLICY "POS clientes administra admin" ON public.pos_clientes FOR ALL TO authenticated USING (public.pos_es_admin()) WITH CHECK (public.pos_es_admin());
CREATE POLICY "POS variantes lectura equipo" ON public.pos_producto_variantes FOR SELECT TO authenticated USING (public.pos_puede_vender());
CREATE POLICY "POS variantes administra admin" ON public.pos_producto_variantes FOR ALL TO authenticated USING (public.pos_es_admin()) WITH CHECK (public.pos_es_admin());
CREATE POLICY "POS cotizaciones propias o admin" ON public.pos_cotizaciones FOR SELECT TO authenticated USING (public.pos_es_admin() OR vendedor=(SELECT auth.uid()));
CREATE POLICY "POS movimientos admin" ON public.pos_movimientos_inventario FOR SELECT TO authenticated USING (public.pos_es_admin());
CREATE POLICY "POS devoluciones admin" ON public.pos_devoluciones FOR SELECT TO authenticated USING (public.pos_es_admin());
CREATE POLICY "POS devolucion items admin" ON public.pos_devolucion_items FOR SELECT TO authenticated USING (public.pos_es_admin());
CREATE POLICY "POS cambios admin" ON public.pos_cambios FOR SELECT TO authenticated USING (public.pos_es_admin());
CREATE POLICY "POS recaudos admin" ON public.pos_recaudos_contra_entrega FOR SELECT TO authenticated USING (public.pos_es_admin());
CREATE POLICY "POS gastos admin" ON public.pos_gastos FOR SELECT TO authenticated USING (public.pos_es_admin());

COMMIT;
