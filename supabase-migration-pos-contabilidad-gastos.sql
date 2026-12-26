-- Refactor contable del módulo de gastos, compras, P&G, cartera/balance y exportación para el contador.
-- Migración no destructiva e idempotente: conserva todos los registros históricos y audita cualquier reclasificación.
BEGIN;

-- 1. Nuevas columnas contables y de auditoría en pos_gastos
ALTER TABLE public.pos_gastos
  ADD COLUMN IF NOT EXISTS fecha_contable date,
  ADD COLUMN IF NOT EXISTS naturaleza_reporte text NOT NULL DEFAULT 'OPEX_VAR',
  ADD COLUMN IF NOT EXISTS cuenta_puc text NOT NULL DEFAULT '5195',
  ADD COLUMN IF NOT EXISTS centro_costo text NOT NULL DEFAULT 'ADMIN',
  ADD COLUMN IF NOT EXISTS estado_soporte text NOT NULL DEFAULT 'PENDIENTE',
  ADD COLUMN IF NOT EXISTS id_referencia text,
  ADD COLUMN IF NOT EXISTS clasificacion_historica jsonb;

-- 2. Ampliar categorías permitidas manteniendo 100% compatibilidad con las 10 existentes
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.pos_gastos'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%categoria%'
  LOOP
    EXECUTE format('ALTER TABLE public.pos_gastos DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.pos_gastos
  ADD CONSTRAINT pos_gastos_categoria_check CHECK (
    categoria IN (
      'compra_mercancia','arriendo','nomina','seguridad_social','servicios',
      'transporte','empaques','comisiones','impuestos','mantenimiento',
      'compras_menores','otro'
    )
  );

ALTER TABLE public.pos_gastos
  DROP CONSTRAINT IF EXISTS pos_gastos_naturaleza_reporte_check,
  ADD CONSTRAINT pos_gastos_naturaleza_reporte_check CHECK (
    naturaleza_reporte IN ('INVENTARIO','OPEX_FIJO','OPEX_VAR','NOMINA','BALANCE')
  );

ALTER TABLE public.pos_gastos
  DROP CONSTRAINT IF EXISTS pos_gastos_centro_costo_check,
  ADD CONSTRAINT pos_gastos_centro_costo_check CHECK (
    centro_costo IN ('BODEGA','TIENDA','ONLINE','ADMIN')
  );

ALTER TABLE public.pos_gastos
  DROP CONSTRAINT IF EXISTS pos_gastos_estado_soporte_check,
  ADD CONSTRAINT pos_gastos_estado_soporte_check CHECK (
    estado_soporte IN ('FE','CUENTA_COBRO','COMPROBANTE','PENDIENTE')
  );

-- 3. Backfill de fecha_contable e id_referencia para históricos
UPDATE public.pos_gastos
SET fecha_contable = fecha
WHERE fecha_contable IS NULL;

ALTER TABLE public.pos_gastos
  ALTER COLUMN fecha_contable SET DEFAULT (now() AT TIME ZONE 'America/Bogota')::date,
  ALTER COLUMN fecha_contable SET NOT NULL;

-- 4. Reclasificación histórica NO destructiva (idempotente: solo registros sin auditoría previa)
WITH clasificados AS (
  SELECT
    g.id,
    CASE
      -- Compras de mercancía / proveedores de inventario (Vanilla, Pijamas 6098, Satin 4006, etc.)
      WHEN g.categoria = 'compra_mercancia'
        OR (
          g.categoria IN ('compras_menores','otro')
          AND (COALESCE(g.tercero,'') || ' ' || COALESCE(g.concepto,'') || ' ' || COALESCE(g.nota,'')) ~*
              '(vanilla|pijama|sat[ií]n|6098|4006|mercanc[ií]a|confecci[oó]n|telas|lote|docena|prenda|camiseta|jogger|b[aá]sica)'
        )
        THEN 'INVENTARIO'
      -- Seguridad social y nómina
      WHEN g.categoria IN ('nomina','seguridad_social')
        OR (COALESCE(g.tercero,'') || ' ' || COALESCE(g.concepto,'')) ~*
           '(gisela|valentina|sura|\beps\b|\barl\b|\bpila\b|seguridad\s+social|n[oó]mina|salario|quincena|sueldo|aportes)'
        THEN 'NOMINA'
      -- Gastos fijos (arriendo, servicios públicos/tech, impuestos)
      WHEN g.categoria IN ('arriendo','servicios','impuestos')
        OR (COALESCE(g.tercero,'') || ' ' || COALESCE(g.concepto,'')) ~*
           '(arriendo|edificio\s+henrry|henrry\s*501|\bepm\b|\btigo\b|supabase|internet|energ[ií]a|acueducto|hosting|dominio|impuesto|\bica\b|\bdian\b)'
        THEN 'OPEX_FIJO'
      -- Variables operativos (transporte/domicilios, empaques, comisiones, mantenimiento, compras menores de oficina)
      ELSE 'OPEX_VAR'
    END AS nueva_naturaleza,
    CASE
      WHEN g.categoria = 'compra_mercancia'
        OR (
          g.categoria IN ('compras_menores','otro')
          AND (COALESCE(g.tercero,'') || ' ' || COALESCE(g.concepto,'') || ' ' || COALESCE(g.nota,'')) ~*
              '(vanilla|pijama|sat[ií]n|6098|4006|mercanc[ií]a|confecci[oó]n|telas|lote|docena|prenda|camiseta|jogger|b[aá]sica)'
        )
        THEN '1435'
      WHEN g.categoria = 'seguridad_social'
        OR (COALESCE(g.tercero,'') || ' ' || COALESCE(g.concepto,'')) ~*
           '(sura|\beps\b|\barl\b|\bpila\b|seguridad\s+social|salud|pensi[oó]n|aportes)'
        THEN '2370'
      WHEN g.categoria = 'nomina'
        OR (COALESCE(g.tercero,'') || ' ' || COALESCE(g.concepto,'')) ~*
           '(gisela|valentina|n[oó]mina|salario|quincena|sueldo)'
        THEN '5105'
      WHEN g.categoria = 'arriendo'
        OR (COALESCE(g.tercero,'') || ' ' || COALESCE(g.concepto,'')) ~* '(arriendo|edificio\s+henrry|henrry\s*501)'
        THEN '5120'
      WHEN g.categoria = 'servicios'
        OR (COALESCE(g.tercero,'') || ' ' || COALESCE(g.concepto,'')) ~*
           '(\bepm\b|\btigo\b|supabase|internet|energ[ií]a|acueducto|hosting|dominio|software)'
        THEN '5135'
      WHEN g.categoria = 'impuestos'
        OR (COALESCE(g.tercero,'') || ' ' || COALESCE(g.concepto,'')) ~* '(impuesto|\bica\b|\bdian\b|predial|c[aá]mara)'
        THEN '5115'
      WHEN g.categoria = 'transporte'
        OR (COALESCE(g.tercero,'') || ' ' || COALESCE(g.concepto,'')) ~* '(domicilio|flete|env[ií]o|transport|mensajer)'
        THEN '5235'
      WHEN g.categoria = 'comisiones'
        OR (COALESCE(g.tercero,'') || ' ' || COALESCE(g.concepto,'')) ~* '(comisi[oó]n|pasarela|dat[aá]fono|wompi|bold)'
        THEN '5295'
      WHEN g.categoria = 'empaques'
        OR (COALESCE(g.tercero,'') || ' ' || COALESCE(g.concepto,'')) ~* '(empaque|bolsa|cinta|etiqueta)'
        THEN '5295'
      WHEN g.categoria = 'mantenimiento'
        THEN '5145'
      ELSE '5195'
    END AS nueva_cuenta_puc,
    CASE
      WHEN g.categoria = 'compra_mercancia'
        OR (
          g.categoria IN ('compras_menores','otro')
          AND (COALESCE(g.tercero,'') || ' ' || COALESCE(g.concepto,'') || ' ' || COALESCE(g.nota,'')) ~*
              '(vanilla|pijama|sat[ií]n|6098|4006|mercanc[ií]a|confecci[oó]n|telas|lote|docena|prenda|camiseta|jogger|b[aá]sica)'
        )
        OR g.categoria = 'empaques'
        THEN 'BODEGA'
      WHEN (COALESCE(g.tercero,'') || ' ' || COALESCE(g.concepto,'')) ~* '(supabase|hosting|dominio|meta|ads|online|web|domicilio|env[ií]o|comisi[oó]n|pasarela)'
        OR g.categoria IN ('transporte','comisiones')
        THEN 'ONLINE'
      WHEN g.categoria IN ('arriendo','nomina','mantenimiento')
        OR (COALESCE(g.tercero,'') || ' ' || COALESCE(g.concepto,'')) ~* '(edificio\s+henrry|gisela|valentina)'
        THEN 'TIENDA'
      ELSE 'ADMIN'
    END AS nuevo_centro_costo,
    CASE
      WHEN NULLIF(btrim(COALESCE(g.numero_soporte,'')), '') IS NULL
        OR btrim(g.numero_soporte) ~* '^(no\s*hay|sin\s*soporte|n/?a|ninguno|pendiente|-+|\.+)$'
        THEN 'PENDIENTE'
      WHEN btrim(g.numero_soporte) ~* '(^|\b)(fe|fve|fv|fac|sett|fc)\s*[-#]?\s*[0-9]'
        OR btrim(g.numero_soporte) ~* 'factura\s+electr'
        THEN 'FE'
      WHEN btrim(g.numero_soporte) ~* '(cuenta\s+de\s+cobro|\bcc\b)'
        THEN 'CUENTA_COBRO'
      ELSE 'COMPROBANTE'
    END AS nuevo_estado_soporte,
    CASE
      WHEN g.categoria = 'compra_mercancia'
        OR (
          g.categoria IN ('compras_menores','otro')
          AND (COALESCE(g.tercero,'') || ' ' || COALESCE(g.concepto,'') || ' ' || COALESCE(g.nota,'')) ~*
              '(vanilla|pijama|sat[ií]n|6098|4006|mercanc[ií]a|confecci[oó]n|telas|lote|docena|prenda|camiseta|jogger|b[aá]sica)'
        )
        THEN 'reclasificado_proveedor_inventario'
      WHEN g.categoria IN ('nomina','seguridad_social')
        OR (COALESCE(g.tercero,'') || ' ' || COALESCE(g.concepto,'')) ~* '(gisela|valentina|sura|\beps\b|\barl\b|\bpila\b|seguridad\s+social)'
        THEN 'reclasificado_nomina_seguridad_social'
      WHEN g.categoria IN ('arriendo','servicios','impuestos')
        OR (COALESCE(g.tercero,'') || ' ' || COALESCE(g.concepto,'')) ~* '(arriendo|edificio\s+henrry|\bepm\b|\btigo\b|supabase)'
        THEN 'reclasificado_opex_fijo'
      ELSE 'clasificado_opex_var_por_defecto'
    END AS regla_aplicada
  FROM public.pos_gastos g
  WHERE g.clasificacion_historica IS NULL
)
UPDATE public.pos_gastos g
SET
  naturaleza_reporte = c.nueva_naturaleza,
  cuenta_puc = c.nueva_cuenta_puc,
  centro_costo = c.nuevo_centro_costo,
  estado_soporte = c.nuevo_estado_soporte,
  id_referencia = COALESCE(NULLIF(btrim(g.id_referencia), ''), 'GASTO-' || g.id),
  clasificacion_historica = jsonb_build_object(
    'categoria_original', g.categoria,
    'numero_soporte_original', g.numero_soporte,
    'fecha_original', g.fecha,
    'tercero_original', g.tercero,
    'reclasificado_en', now(),
    'regla', c.regla_aplicada
  )
FROM clasificados c
WHERE g.id = c.id;

CREATE INDEX IF NOT EXISTS pos_gastos_fecha_contable_idx
  ON public.pos_gastos(fecha_contable DESC, id DESC);
CREATE INDEX IF NOT EXISTS pos_gastos_naturaleza_fecha_idx
  ON public.pos_gastos(naturaleza_reporte, fecha_contable DESC);

-- 5. Actualizar RPCs de registro y edición de gastos (compatibles con multi-admin y llamadas anteriores)
DROP FUNCTION IF EXISTS public.pos_registrar_gasto(date,text,text,numeric,text,text,text,text,text,text,text);
DROP FUNCTION IF EXISTS public.pos_registrar_gasto(date,text,text,numeric,text,text,text,text,text,text,text,text,text,text,text,text,date);

CREATE OR REPLACE FUNCTION public.pos_registrar_gasto(
  p_fecha date,
  p_categoria text,
  p_concepto text,
  p_monto numeric,
  p_medio text,
  p_tercero text DEFAULT NULL,
  p_documento_tercero text DEFAULT NULL,
  p_numero_soporte text DEFAULT NULL,
  p_banco text DEFAULT NULL,
  p_referencia_pago text DEFAULT NULL,
  p_nota text DEFAULT NULL,
  p_naturaleza_reporte text DEFAULT 'OPEX_VAR',
  p_cuenta_puc text DEFAULT '5195',
  p_centro_costo text DEFAULT 'ADMIN',
  p_estado_soporte text DEFAULT 'PENDIENTE',
  p_id_referencia text DEFAULT NULL,
  p_fecha_contable date DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  v_caja_id bigint;
  v_gasto_id bigint;
  v_movimiento_id bigint;
  v_fecha_contable date := COALESCE(p_fecha_contable, p_fecha);
  v_naturaleza text := COALESCE(NULLIF(btrim(p_naturaleza_reporte),''), 'OPEX_VAR');
  v_puc text := COALESCE(NULLIF(btrim(p_cuenta_puc),''), '5195');
  v_centro text := COALESCE(NULLIF(btrim(p_centro_costo),''), 'ADMIN');
  v_soporte text := COALESCE(NULLIF(btrim(p_estado_soporte),''), 'PENDIENTE');
BEGIN
  IF NOT public.pos_es_admin() THEN RAISE EXCEPTION 'No autorizado'; END IF;
  IF v_fecha_contable IS NULL THEN RAISE EXCEPTION 'Indica la fecha contable del movimiento'; END IF;
  IF p_categoria NOT IN (
    'compra_mercancia','arriendo','nomina','seguridad_social','servicios',
    'transporte','empaques','comisiones','impuestos','mantenimiento',
    'compras_menores','otro'
  ) THEN RAISE EXCEPTION 'Selecciona una categoría válida'; END IF;
  IF v_naturaleza NOT IN ('INVENTARIO','OPEX_FIJO','OPEX_VAR','NOMINA','BALANCE') THEN
    RAISE EXCEPTION 'Selecciona una naturaleza de reporte válida';
  END IF;
  IF v_centro NOT IN ('BODEGA','TIENDA','ONLINE','ADMIN') THEN
    RAISE EXCEPTION 'Selecciona un centro de costo válido';
  END IF;
  IF v_soporte NOT IN ('FE','CUENTA_COBRO','COMPROBANTE','PENDIENTE') THEN
    RAISE EXCEPTION 'Selecciona un estado de soporte válido';
  END IF;
  IF NULLIF(btrim(p_tercero),'') IS NULL THEN
    RAISE EXCEPTION 'Indica el proveedor o beneficiario';
  END IF;
  IF NULLIF(btrim(p_concepto),'') IS NULL OR p_monto IS NULL OR p_monto <= 0 THEN
    RAISE EXCEPTION 'Escribe el concepto y un valor mayor que cero';
  END IF;
  IF p_medio NOT IN ('efectivo','transferencia','tarjeta','otro') THEN
    RAISE EXCEPTION 'Selecciona una forma de pago válida';
  END IF;
  IF p_medio = 'transferencia' AND (NULLIF(btrim(p_banco),'') IS NULL OR NULLIF(btrim(p_referencia_pago),'') IS NULL) THEN
    RAISE EXCEPTION 'La transferencia necesita banco y comprobante';
  END IF;
  IF p_medio = 'efectivo' THEN
    SELECT id INTO v_caja_id FROM public.pos_cajas WHERE estado='abierta' ORDER BY id DESC LIMIT 1 FOR UPDATE;
    IF v_caja_id IS NULL THEN RAISE EXCEPTION 'Abre la caja para registrar un egreso pagado en efectivo'; END IF;
  END IF;

  INSERT INTO public.pos_gastos(
    fecha, fecha_contable, categoria, naturaleza_reporte, cuenta_puc, centro_costo,
    estado_soporte, id_referencia, concepto, tercero, documento_tercero, numero_soporte,
    monto, medio, banco, referencia_pago, nota
  )
  VALUES(
    v_fecha_contable, v_fecha_contable, p_categoria, v_naturaleza, v_puc, v_centro,
    v_soporte, NULLIF(btrim(p_id_referencia),''), btrim(p_concepto), btrim(p_tercero),
    NULLIF(btrim(p_documento_tercero),''), NULLIF(btrim(p_numero_soporte),''), p_monto, p_medio,
    CASE WHEN p_medio='transferencia' THEN NULLIF(btrim(p_banco),'') ELSE NULL END,
    CASE WHEN p_medio='transferencia' THEN NULLIF(btrim(p_referencia_pago),'') ELSE NULL END,
    NULLIF(btrim(p_nota),'')
  )
  RETURNING id INTO v_gasto_id;

  IF NULLIF(btrim(p_id_referencia),'') IS NULL THEN
    UPDATE public.pos_gastos SET id_referencia = 'GASTO-' || v_gasto_id WHERE id = v_gasto_id;
  END IF;

  IF p_medio = 'efectivo' THEN
    INSERT INTO public.pos_movimientos_caja(caja_id,tipo,direccion,monto,gasto_id,nota)
    VALUES(v_caja_id,'retiro','egreso',p_monto,v_gasto_id,
      CASE WHEN v_naturaleza='INVENTARIO' THEN 'Compra inv. ' ELSE 'Gasto ' END || v_gasto_id || ' · ' || btrim(p_concepto))
    RETURNING id INTO v_movimiento_id;
    UPDATE public.pos_gastos SET caja_movimiento_id = v_movimiento_id WHERE id = v_gasto_id;
  END IF;

  RETURN jsonb_build_object(
    'id', v_gasto_id,
    'fecha', v_fecha_contable,
    'fecha_contable', v_fecha_contable,
    'naturaleza_reporte', v_naturaleza,
    'cuenta_puc', v_puc,
    'centro_costo', v_centro,
    'estado_soporte', v_soporte,
    'monto', p_monto,
    'medio', p_medio,
    'caja_movimiento_id', v_movimiento_id
  );
END;
$$;

DROP FUNCTION IF EXISTS public.pos_actualizar_gasto(bigint,date,text,text,numeric,text,text,text,text,text,text);
DROP FUNCTION IF EXISTS public.pos_actualizar_gasto(bigint,date,text,text,numeric,text,text,text,text,text,text,text,text,text,text,text,date);

CREATE OR REPLACE FUNCTION public.pos_actualizar_gasto(
  p_id bigint,
  p_fecha date,
  p_categoria text,
  p_concepto text,
  p_monto numeric,
  p_tercero text DEFAULT NULL,
  p_documento_tercero text DEFAULT NULL,
  p_numero_soporte text DEFAULT NULL,
  p_banco text DEFAULT NULL,
  p_referencia_pago text DEFAULT NULL,
  p_nota text DEFAULT NULL,
  p_naturaleza_reporte text DEFAULT NULL,
  p_cuenta_puc text DEFAULT NULL,
  p_centro_costo text DEFAULT NULL,
  p_estado_soporte text DEFAULT NULL,
  p_id_referencia text DEFAULT NULL,
  p_fecha_contable date DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  v_gasto public.pos_gastos%ROWTYPE;
  v_fecha_contable date;
  v_naturaleza text;
  v_puc text;
  v_centro text;
  v_soporte text;
BEGIN
  IF NOT public.pos_es_admin() THEN RAISE EXCEPTION 'No autorizado'; END IF;
  SELECT * INTO v_gasto FROM public.pos_gastos WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se encontró el gasto que quieres modificar'; END IF;

  v_fecha_contable := COALESCE(p_fecha_contable, p_fecha, v_gasto.fecha_contable, v_gasto.fecha);
  v_naturaleza := COALESCE(NULLIF(btrim(p_naturaleza_reporte),''), v_gasto.naturaleza_reporte, 'OPEX_VAR');
  v_puc := COALESCE(NULLIF(btrim(p_cuenta_puc),''), v_gasto.cuenta_puc, '5195');
  v_centro := COALESCE(NULLIF(btrim(p_centro_costo),''), v_gasto.centro_costo, 'ADMIN');
  v_soporte := COALESCE(NULLIF(btrim(p_estado_soporte),''), v_gasto.estado_soporte, 'PENDIENTE');

  IF v_fecha_contable IS NULL OR p_categoria NOT IN (
    'compra_mercancia','arriendo','nomina','seguridad_social','servicios',
    'transporte','empaques','comisiones','impuestos','mantenimiento',
    'compras_menores','otro'
  ) THEN RAISE EXCEPTION 'Revisa la fecha y la categoría del movimiento'; END IF;
  IF v_naturaleza NOT IN ('INVENTARIO','OPEX_FIJO','OPEX_VAR','NOMINA','BALANCE') THEN
    RAISE EXCEPTION 'Selecciona una naturaleza de reporte válida';
  END IF;
  IF v_centro NOT IN ('BODEGA','TIENDA','ONLINE','ADMIN') THEN
    RAISE EXCEPTION 'Selecciona un centro de costo válido';
  END IF;
  IF v_soporte NOT IN ('FE','CUENTA_COBRO','COMPROBANTE','PENDIENTE') THEN
    RAISE EXCEPTION 'Selecciona un estado de soporte válido';
  END IF;
  IF NULLIF(btrim(p_tercero),'') IS NULL THEN
    RAISE EXCEPTION 'Indica el proveedor o beneficiario';
  END IF;
  IF NULLIF(btrim(p_concepto),'') IS NULL OR p_monto IS NULL OR p_monto <= 0 THEN
    RAISE EXCEPTION 'Escribe el concepto y un valor mayor que cero';
  END IF;
  IF v_gasto.medio = 'transferencia' AND (NULLIF(btrim(p_banco),'') IS NULL OR NULLIF(btrim(p_referencia_pago),'') IS NULL) THEN
    RAISE EXCEPTION 'La transferencia necesita banco y comprobante';
  END IF;

  UPDATE public.pos_gastos SET
    fecha = v_fecha_contable,
    fecha_contable = v_fecha_contable,
    categoria = p_categoria,
    naturaleza_reporte = v_naturaleza,
    cuenta_puc = v_puc,
    centro_costo = v_centro,
    estado_soporte = v_soporte,
    id_referencia = COALESCE(NULLIF(btrim(p_id_referencia),''), v_gasto.id_referencia, 'GASTO-' || p_id),
    concepto = btrim(p_concepto),
    monto = p_monto,
    tercero = btrim(p_tercero),
    documento_tercero = NULLIF(btrim(p_documento_tercero),''),
    numero_soporte = NULLIF(btrim(p_numero_soporte),''),
    banco = CASE WHEN v_gasto.medio='transferencia' THEN NULLIF(btrim(p_banco),'') ELSE NULL END,
    referencia_pago = CASE WHEN v_gasto.medio='transferencia' THEN NULLIF(btrim(p_referencia_pago),'') ELSE NULL END,
    nota = NULLIF(btrim(p_nota),'')
  WHERE id = p_id;

  IF v_gasto.caja_movimiento_id IS NOT NULL THEN
    UPDATE public.pos_movimientos_caja SET
      monto = p_monto,
      nota = CASE WHEN v_naturaleza='INVENTARIO' THEN 'Compra inv. ' ELSE 'Gasto ' END || p_id || ' · ' || btrim(p_concepto)
    WHERE id = v_gasto.caja_movimiento_id AND gasto_id = p_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'No se pudo actualizar el movimiento de caja vinculado al gasto'; END IF;
  END IF;

  RETURN jsonb_build_object(
    'id', p_id,
    'fecha', v_fecha_contable,
    'fecha_contable', v_fecha_contable,
    'naturaleza_reporte', v_naturaleza,
    'cuenta_puc', v_puc,
    'centro_costo', v_centro,
    'estado_soporte', v_soporte,
    'monto', p_monto,
    'medio', v_gasto.medio
  );
END;
$$;

-- 6. RPC informativa de Balance / Cartera (créditos y contra entregas pendientes + saldos a favor)
CREATE OR REPLACE FUNCTION public.pos_resumen_cartera_balance()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE
  v_cod_pendiente numeric(14,2) := 0;
  v_cod_ventas bigint := 0;
  v_cred_pendiente numeric(14,2) := 0;
  v_cred_ventas bigint := 0;
  v_saldos_favor numeric(14,2) := 0;
  v_clientes_saldo bigint := 0;
BEGIN
  IF NOT public.pos_es_admin() THEN RAISE EXCEPTION 'No autorizado'; END IF;

  WITH cartera AS (
    SELECT
      v.id,
      GREATEST(
        COALESCE((SELECT sum(p.valor) FROM public.pos_pagos p WHERE p.venta_id = v.id AND p.medio = 'contra_entrega'), 0)
        - COALESCE((SELECT sum(r.monto) FROM public.pos_recaudos_contra_entrega r WHERE r.venta_id = v.id), 0),
        0
      ) AS cod_pend,
      GREATEST(
        COALESCE((SELECT sum(p.valor) FROM public.pos_pagos p WHERE p.venta_id = v.id AND p.medio = 'credito'), 0)
        - COALESCE((SELECT sum(r.monto) FROM public.pos_recaudos_credito r WHERE r.venta_id = v.id), 0),
        0
      ) AS cred_pend
    FROM public.pos_ventas v
    WHERE v.estado <> 'anulada'
  )
  SELECT
    COALESCE(sum(cod_pend), 0),
    count(*) FILTER (WHERE cod_pend > 0),
    COALESCE(sum(cred_pend), 0),
    count(*) FILTER (WHERE cred_pend > 0)
  INTO v_cod_pendiente, v_cod_ventas, v_cred_pendiente, v_cred_ventas
  FROM cartera;

  WITH saldos AS (
    SELECT
      cliente_id,
      COALESCE(sum(
        CASE
          WHEN tipo = 'abono' THEN monto
          WHEN tipo IN ('uso_abono','anulacion_abono') THEN -monto
          ELSE 0
        END
      ), 0) AS saldo
    FROM public.pos_movimientos_cuenta_cliente
    GROUP BY cliente_id
  )
  SELECT
    COALESCE(sum(saldo) FILTER (WHERE saldo > 0), 0),
    count(*) FILTER (WHERE saldo > 0)
  INTO v_saldos_favor, v_clientes_saldo
  FROM saldos;

  RETURN jsonb_build_object(
    'contra_entrega_pendiente', v_cod_pendiente,
    'ventas_contra_entrega_pendientes', v_cod_ventas,
    'creditos_pendientes', v_cred_pendiente,
    'ventas_credito_pendientes', v_cred_ventas,
    'cartera_total_pendiente', v_cod_pendiente + v_cred_pendiente,
    'saldos_favor_clientes', v_saldos_favor,
    'clientes_con_saldo_favor', v_clientes_saldo
  );
END;
$$;

REVOKE ALL ON FUNCTION
  public.pos_registrar_gasto(date,text,text,numeric,text,text,text,text,text,text,text,text,text,text,text,text,date),
  public.pos_actualizar_gasto(bigint,date,text,text,numeric,text,text,text,text,text,text,text,text,text,text,text,date),
  public.pos_resumen_cartera_balance()
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.pos_registrar_gasto(date,text,text,numeric,text,text,text,text,text,text,text,text,text,text,text,text,date),
  public.pos_actualizar_gasto(bigint,date,text,text,numeric,text,text,text,text,text,text,text,text,text,text,text,date),
  public.pos_resumen_cartera_balance()
TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
