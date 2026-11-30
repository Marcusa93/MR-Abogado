-- Caja: retiros de socios, pagos a abogados, categorías que reflejan lo que el estudio gasta
-- y acceso solo para perfiles activos.
--
-- 1) Los retiros de Marco y Facundo Castillo estaban cargados como gastos de "Sueldos": inflaban
--    los gastos y no se podía saber cuánto llevaba retirado cada uno. Pasan a caja_movimientos_socios
--    (retiro / aporte). El gasto original queda dado de baja (deleted_at) y referenciado.
-- 2) caja_socios guarda la participación de cada socio (50 / 50). Saldo de cada socio, por moneda:
--    participación × (ingresos − gastos) − retiros + aportes.
-- 3) gastos.beneficiario_id: a quién se le pagó (Bottini, Casadey, personal). Así queda el registro
--    de lo que cobró cada abogado.
-- 4) Categorías nuevas: 88 de 136 gastos estaban en "Otro".
-- Todo cambio sobre datos existentes queda en caja_reclasificacion_20261129 (antes / después).

-- ─── 0) Acceso: solo perfiles activos ───────────────────────────────────────
CREATE OR REPLACE FUNCTION public.can_access_caja()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(auth.jwt()->>'role', '') = 'service_role'
      OR COALESCE((
        SELECT tiene_acceso_caja AND activo FROM public.profiles WHERE id = auth.uid()
      ), false);
$function$;

-- ─── 1) Registro de lo que se reclasifica ───────────────────────────────────
CREATE TABLE IF NOT EXISTS public.caja_reclasificacion_20261129 (
  id          bigserial PRIMARY KEY,
  tabla       text NOT NULL,
  registro_id uuid NOT NULL,
  campo       text NOT NULL,
  antes       text,
  despues     text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.caja_reclasificacion_20261129 ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS caja_reclasificacion_select ON public.caja_reclasificacion_20261129;
CREATE POLICY caja_reclasificacion_select ON public.caja_reclasificacion_20261129
  FOR SELECT USING (public.can_access_caja());

INSERT INTO public.caja_reclasificacion_20261129 (tabla, registro_id, campo, antes, despues)
SELECT 'profiles', id, 'tiene_acceso_caja', 'true', 'false'
FROM public.profiles WHERE tiene_acceso_caja AND NOT activo;
UPDATE public.profiles SET tiene_acceso_caja = false WHERE tiene_acceso_caja AND NOT activo;

-- ─── 2) Categorías ──────────────────────────────────────────────────────────
ALTER TABLE public.gastos DROP CONSTRAINT IF EXISTS gastos_categoria_check;
ALTER TABLE public.gastos ADD CONSTRAINT gastos_categoria_check CHECK (categoria IN (
  'timbrado', 'tasas_bonos', 'oficios', 'pericia', 'cedulas', 'cartas_documento', 'viaticos',
  'fotocopias', 'estacionamiento', 'alquiler', 'servicios', 'impuestos', 'software',
  'libreria_insumos', 'cafeteria_limpieza', 'mantenimiento', 'equipamiento', 'comidas_eventos',
  'sueldos', 'pagos_abogados', 'honorarios_externos', 'libros_bibliografia', 'otro'
));
ALTER TABLE public.gastos_fijos DROP CONSTRAINT IF EXISTS gastos_fijos_categoria_check;
ALTER TABLE public.gastos_fijos ADD CONSTRAINT gastos_fijos_categoria_check CHECK (categoria IN (
  'timbrado', 'tasas_bonos', 'oficios', 'pericia', 'cedulas', 'cartas_documento', 'viaticos',
  'fotocopias', 'estacionamiento', 'alquiler', 'servicios', 'impuestos', 'software',
  'libreria_insumos', 'cafeteria_limpieza', 'mantenimiento', 'equipamiento', 'comidas_eventos',
  'sueldos', 'pagos_abogados', 'honorarios_externos', 'libros_bibliografia', 'otro'
));

-- ─── 3) A quién se le pagó ──────────────────────────────────────────────────
ALTER TABLE public.gastos
  ADD COLUMN IF NOT EXISTS beneficiario_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_gastos_beneficiario
  ON public.gastos(beneficiario_id, fecha) WHERE beneficiario_id IS NOT NULL AND deleted_at IS NULL;
ALTER TABLE public.gastos_fijos
  ADD COLUMN IF NOT EXISTS beneficiario_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;
COMMENT ON COLUMN public.gastos.beneficiario_id IS
  'Persona del estudio que cobró este pago (abogado o empleado). Los retiros de socios no van acá: van a caja_movimientos_socios.';

-- ─── 4) Socios y sus movimientos ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.caja_socios (
  socio_id    uuid PRIMARY KEY REFERENCES public.profiles(id),
  porcentaje  numeric(5, 2) NOT NULL CHECK (porcentaje > 0 AND porcentaje <= 100),
  activo      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.caja_socios IS
  'Socios que se reparten el resultado de la caja (ingresos − gastos) y su porcentaje. Se edita solo por SQL.';
ALTER TABLE public.caja_socios ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS caja_socios_select ON public.caja_socios;
CREATE POLICY caja_socios_select ON public.caja_socios FOR SELECT USING (public.can_access_caja());

INSERT INTO public.caja_socios (socio_id, porcentaje) VALUES
  ('ceb22752-726c-4377-8f40-2bdccc8c8bbb', 50),  -- Marco Rossi
  ('166e1402-107f-4ec6-934a-7bc0b7ff7b65', 50)   -- Facundo Manuel Castillo
ON CONFLICT (socio_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.caja_movimientos_socios (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  socio_id         uuid NOT NULL REFERENCES public.profiles(id),
  tipo             text NOT NULL CHECK (tipo IN ('retiro', 'aporte')),
  fecha            date NOT NULL DEFAULT CURRENT_DATE,
  monto            numeric(14, 2) NOT NULL CHECK (monto > 0),
  moneda           public.moneda_caja NOT NULL DEFAULT 'ARS',
  descripcion      text,
  gasto_id         uuid REFERENCES public.gastos(id) ON DELETE SET NULL,
  ingreso_id       uuid REFERENCES public.ingresos(id) ON DELETE SET NULL,
  gasto_origen_id  uuid REFERENCES public.gastos(id) ON DELETE SET NULL,
  cargado_por      uuid NOT NULL REFERENCES public.profiles(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz
);
COMMENT ON TABLE public.caja_movimientos_socios IS
  'Retiros (el socio se lleva plata del estudio, incluido un cobro que se quedó: ingreso_id) y aportes '
  '(el socio pone plata o paga un gasto del estudio de su bolsillo: gasto_id). No son gastos ni ingresos. '
  'gasto_origen_id: estaba cargado como gasto antes del 29/11/2026.';
CREATE INDEX IF NOT EXISTS idx_mov_socios_fecha ON public.caja_movimientos_socios(socio_id, fecha) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_mov_socios_gasto ON public.caja_movimientos_socios(gasto_id) WHERE gasto_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_mov_socios_ingreso ON public.caja_movimientos_socios(ingreso_id) WHERE ingreso_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_mov_socios_updated_at ON public.caja_movimientos_socios;
CREATE TRIGGER trg_mov_socios_updated_at
  BEFORE UPDATE ON public.caja_movimientos_socios
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.caja_movimientos_socios ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS caja_mov_socios ON public.caja_movimientos_socios;
CREATE POLICY caja_mov_socios ON public.caja_movimientos_socios
  FOR ALL USING (public.can_access_caja()) WITH CHECK (public.can_access_caja());

-- ─── 5) Retiros que estaban cargados como "Sueldos" ─────────────────────────
WITH r(gasto_id, socio_id) AS (VALUES
  ('073c005a-6975-473e-838c-334acef7e8e0'::uuid, '166e1402-107f-4ec6-934a-7bc0b7ff7b65'::uuid), -- 06/07 "facundo castillo"
  ('20e2a54b-212d-4716-9c55-990e0cf46ef4', '166e1402-107f-4ec6-934a-7bc0b7ff7b65'),             -- 10/08 "facundo"
  ('8174cda6-e246-444c-afe9-fcbe873cb78a', '166e1402-107f-4ec6-934a-7bc0b7ff7b65'),             -- 25/08 "retiro facundo 300 usd ..."
  ('6c4d853d-d1aa-41ef-a12c-aafefed17fd6', '166e1402-107f-4ec6-934a-7bc0b7ff7b65'),             -- 18/09 "facu castillo"
  ('cdcb391b-2fbb-400c-a204-a9bb55b4d755', '166e1402-107f-4ec6-934a-7bc0b7ff7b65'),             -- 16/10 "facu"
  ('aa360464-55fd-42f2-9536-bd2719121589', 'ceb22752-726c-4377-8f40-2bdccc8c8bbb'),             -- 29/07 "marco"
  ('bcdec95d-6e01-4606-b7bf-3b70fe7817a6', 'ceb22752-726c-4377-8f40-2bdccc8c8bbb'),             -- 25/08 "marco"
  ('576a12c1-8e2c-46ab-bd4f-0e4468d8b7a9', 'ceb22752-726c-4377-8f40-2bdccc8c8bbb'),             -- 18/09 "marco"
  ('83e1d21b-5585-4f86-ae90-e6002fd788ef', 'ceb22752-726c-4377-8f40-2bdccc8c8bbb')              -- 19/10 "marco"
), ins AS (
  INSERT INTO public.caja_movimientos_socios
    (socio_id, tipo, fecha, monto, moneda, descripcion, gasto_origen_id, cargado_por, created_at)
  SELECT r.socio_id, 'retiro', g.fecha, g.monto, g.moneda, g.descripcion, g.id, g.cargado_por, g.created_at
  FROM r JOIN public.gastos g ON g.id = r.gasto_id
  WHERE g.deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.caja_movimientos_socios m WHERE m.gasto_origen_id = g.id)
  RETURNING gasto_origen_id
), log AS (
  INSERT INTO public.caja_reclasificacion_20261129 (tabla, registro_id, campo, antes, despues)
  SELECT 'gastos', gasto_origen_id, 'deleted_at', NULL, 'pasado a caja_movimientos_socios (retiro)' FROM ins
  RETURNING registro_id
)
UPDATE public.gastos SET deleted_at = now() WHERE id IN (SELECT registro_id FROM log);

-- ─── 6) A quién se le pagó (historia) ───────────────────────────────────────
WITH b(gasto_id, persona_id, categoria) AS (VALUES
  -- Facundo Casadey
  ('41b657a5-8650-4585-9088-06500bc1d7a1'::uuid, 'd03604d0-1d20-42c7-95d2-fbacde7bec65'::uuid, 'pagos_abogados'),
  ('d5f4f83a-4977-461b-b74f-3d58e93310eb', 'd03604d0-1d20-42c7-95d2-fbacde7bec65', 'pagos_abogados'),
  ('584f9bb0-fcac-4269-9522-687870a4cbd1', 'd03604d0-1d20-42c7-95d2-fbacde7bec65', 'pagos_abogados'),
  ('c6af39cb-187f-423d-9987-c5f07943eafe', 'd03604d0-1d20-42c7-95d2-fbacde7bec65', 'pagos_abogados'),
  ('49c3dbc2-7c63-4275-a69a-fb54773423b4', 'd03604d0-1d20-42c7-95d2-fbacde7bec65', 'pagos_abogados'),
  -- Francisco Bottini
  ('3f0f8320-e857-4320-ac95-b65584b988bb', '45d522c7-7a09-4704-99de-eb40a8509976', 'pagos_abogados'),
  ('4b2317f6-88da-4202-8ecb-4b866abefbeb', '45d522c7-7a09-4704-99de-eb40a8509976', 'pagos_abogados'),
  -- Samira Cassara (sueldo)
  ('be7f02ba-6458-45ad-8e1e-381950918bfa', 'e8bb7562-e6ae-48f8-a186-3f4a20c3ae0b', 'sueldos'),
  ('9bf96b5b-7564-49ae-b5e7-5f96b9c95c94', 'e8bb7562-e6ae-48f8-a186-3f4a20c3ae0b', 'sueldos'),
  ('564acc67-e75c-4f38-8b36-27f01def06d1', 'e8bb7562-e6ae-48f8-a186-3f4a20c3ae0b', 'sueldos'),
  ('4b07ea4e-0a69-41df-9695-db7091c02811', 'e8bb7562-e6ae-48f8-a186-3f4a20c3ae0b', 'sueldos'),
  ('075a9348-9f80-4c3e-8862-9dad21d92d84', 'e8bb7562-e6ae-48f8-a186-3f4a20c3ae0b', 'sueldos')
), log AS (
  INSERT INTO public.caja_reclasificacion_20261129 (tabla, registro_id, campo, antes, despues)
  SELECT 'gastos', g.id, 'categoria/beneficiario', g.categoria || ' / ' || COALESCE(g.beneficiario_id::text, '-'),
         b.categoria || ' / ' || b.persona_id::text
  FROM b JOIN public.gastos g ON g.id = b.gasto_id
  WHERE g.deleted_at IS NULL AND g.beneficiario_id IS NULL
  RETURNING registro_id
)
UPDATE public.gastos g SET beneficiario_id = b.persona_id, categoria = b.categoria
FROM b WHERE g.id = b.gasto_id AND g.id IN (SELECT registro_id FROM log);

-- ─── 7) Categorías de la historia (solo coincidencias claras; lo dudoso queda en "Otro") ──
WITH c AS (
  SELECT id, categoria AS antes,
    CASE
      WHEN id IN ('d618dd9d-a03d-4694-a90f-f04d6300e940', '275e324e-e0aa-4848-8905-322fdeb9aeef') THEN 'viaticos'
      WHEN id IN ('a5c9558b-f71a-41b6-b62b-9f0f50db9c3b', '70bf94c2-fd45-439d-a430-0bc0fbf50ffa') THEN 'comidas_eventos'
      WHEN id = 'a75219dd-86ce-4da5-bdb5-f84965493a9f' THEN 'alquiler'
      WHEN id IN ('d36261b3-0662-4de8-998c-8c39e8f6353a', '03e0f900-e986-47b6-8149-dd794a1b53d1') THEN 'equipamiento'
      WHEN categoria <> 'otro' THEN NULL
      WHEN descripcion ~* '(carta|^cd |formulario carta)' THEN 'cartas_documento'
      WHEN descripcion ~* '(tasa|bono|planilla fiscal)' THEN 'tasas_bonos'
      WHEN descripcion ~* 'diligenciamiento de oficio' THEN 'oficios'
      WHEN descripcion ~* '(movilidad|envio documentacion)' THEN 'viaticos'
      WHEN descripcion ~* '(expensas|gastos departamento)' THEN 'alquiler'
      WHEN descripcion ~* '(muebles|computadora)' THEN 'equipamiento'
      WHEN descripcion ~* '(reparacion|electricista)' THEN 'mantenimiento'
      WHEN descripcion ~* '(toner|resma|libreria|carpetas|tarjeta)' THEN 'libreria_insumos'
      WHEN descripcion ~* '(almuerzo|desayuno|torta|quincho|carniceria|gaseosas|snack|tragos|propina)' THEN 'comidas_eventos'
      WHEN descripcion ~* '(cafe|café|capsulas|super|limpieza|soda|toallas|jarras|quiosco)' THEN 'cafeteria_limpieza'
    END AS despues
  FROM public.gastos
  WHERE deleted_at IS NULL
), log AS (
  INSERT INTO public.caja_reclasificacion_20261129 (tabla, registro_id, campo, antes, despues)
  SELECT 'gastos', id, 'categoria', antes, despues FROM c WHERE despues IS NOT NULL AND despues <> antes
  RETURNING registro_id, despues
)
UPDATE public.gastos g SET categoria = log.despues FROM log WHERE g.id = log.registro_id;

-- Gastos fijos: Sami ya no trabaja en el estudio; Expensas y Muebles a su categoría.
WITH f(id, campo, despues) AS (VALUES
  ('07c8e90c-a98e-41c9-8125-7f6bf96b60c6'::uuid, 'activo', 'false'),
  ('c3e9301c-1261-4469-87be-8e9e24a857d2', 'categoria', 'alquiler'),
  ('3d17cc5e-34e2-4f3a-b147-a20dfa30b240', 'categoria', 'equipamiento')
)
INSERT INTO public.caja_reclasificacion_20261129 (tabla, registro_id, campo, antes, despues)
SELECT 'gastos_fijos', gf.id, f.campo, CASE f.campo WHEN 'activo' THEN gf.activo::text ELSE gf.categoria END, f.despues
FROM f JOIN public.gastos_fijos gf ON gf.id = f.id;

UPDATE public.gastos_fijos SET activo = false,
  beneficiario_id = 'e8bb7562-e6ae-48f8-a186-3f4a20c3ae0b',
  notas = COALESCE(NULLIF(btrim(notas), '') || ' · ', '') || 'Dejó el estudio en noviembre de 2026'
WHERE id = '07c8e90c-a98e-41c9-8125-7f6bf96b60c6' AND activo;
UPDATE public.gastos_fijos SET categoria = 'alquiler' WHERE id = 'c3e9301c-1261-4469-87be-8e9e24a857d2';
UPDATE public.gastos_fijos SET categoria = 'equipamiento' WHERE id = '3d17cc5e-34e2-4f3a-b147-a20dfa30b240';

-- ─── 8) Gastos fijos del mes: monto realmente registrado y beneficiario ─────
DROP FUNCTION IF EXISTS public.gastos_fijos_pendientes_mes(int, int);
CREATE FUNCTION public.gastos_fijos_pendientes_mes(
  p_year  int DEFAULT NULL,
  p_month int DEFAULT NULL
)
RETURNS TABLE (
  gasto_fijo_id    uuid,
  descripcion      text,
  monto            numeric,
  moneda           public.moneda_caja,
  categoria        text,
  notas            text,
  beneficiario_id  uuid,
  estado           text,
  monto_registrado numeric
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_year       int  := COALESCE(p_year,  EXTRACT(YEAR  FROM CURRENT_DATE)::int);
  v_month      int  := COALESCE(p_month, EXTRACT(MONTH FROM CURRENT_DATE)::int);
  v_inicio_mes date := make_date(v_year, v_month, 1);
  v_fin_mes    date := (make_date(v_year, v_month, 1) + interval '1 month')::date;
BEGIN
  IF NOT public.can_access_caja() THEN
    RAISE EXCEPTION 'Sin acceso a caja' USING ERRCODE = 'P0403';
  END IF;

  RETURN QUERY
  SELECT gf.id, gf.descripcion, gf.monto, gf.moneda, gf.categoria, gf.notas, gf.beneficiario_id,
         CASE WHEN reg.total IS NULL THEN 'pendiente' ELSE 'registrado' END,
         reg.total
  FROM public.gastos_fijos gf
  LEFT JOIN LATERAL (
    SELECT sum(g.monto) AS total FROM public.gastos g
    WHERE g.gasto_fijo_id = gf.id AND g.fecha >= v_inicio_mes AND g.fecha < v_fin_mes AND g.deleted_at IS NULL
  ) reg ON true
  WHERE gf.activo = true
    AND gf.fecha_inicio < v_fin_mes
    AND (gf.fecha_fin IS NULL OR gf.fecha_fin >= v_inicio_mes)
  ORDER BY (reg.total IS NOT NULL), gf.descripcion;
END;
$$;
GRANT EXECUTE ON FUNCTION public.gastos_fijos_pendientes_mes(int, int) TO authenticated;

-- ─── 9) Aviso a la otra persona con acceso cuando se registra un retiro o aporte ──
CREATE OR REPLACE FUNCTION public.notify_caja_movimiento_socio()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_socio text;
  v_monto text := CASE WHEN NEW.moneda = 'USD' THEN 'US$ ' ELSE '$ ' END
                  || replace(to_char(NEW.monto, 'FM999G999G999G990'), ',', '.');
  v_desc  text := COALESCE(NULLIF(btrim(NEW.descripcion), ''), '');
  r record;
BEGIN
  SELECT btrim(initcap(nombre) || ' ' || initcap(apellido)) INTO v_socio FROM public.profiles WHERE id = NEW.socio_id;
  FOR r IN
    SELECT id FROM public.profiles
    WHERE tiene_acceso_caja = true AND activo = true AND id <> NEW.cargado_por
  LOOP
    INSERT INTO public.alertas (tipo, titulo, mensaje, destinatario_id, prioridad, origen)
    VALUES (
      'CUSTOM',
      CASE WHEN NEW.tipo = 'retiro' THEN 'Retiro de ' ELSE 'Aporte de ' END || COALESCE(v_socio, 'un socio'),
      v_monto || CASE WHEN v_desc <> '' THEN ' — ' || v_desc ELSE '' END,
      r.id, 'MEDIA', 'AUTOMATICA'
    );
  END LOOP;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_notify_mov_socio ON public.caja_movimientos_socios;
CREATE TRIGGER trg_notify_mov_socio
  AFTER INSERT ON public.caja_movimientos_socios
  FOR EACH ROW EXECUTE FUNCTION public.notify_caja_movimiento_socio();
