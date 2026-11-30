-- Caja: gastos fijos que paga un socio de su bolsillo (Marco paga solo Google y Web + VPS + Hosteo).
-- (1) Los gastos de software ya cargados se le anotan como aporte a Marco.
-- (2) gastos_fijos.pagado_por: el socio que lo paga; al registrarlo se le anota el aporte.
-- (3) gastos_fijos.automatico: se registra solo cada mes, el día de "vigente desde" (tope 28),
--     con un cron diario. Así no depende de que alguien se acuerde.

-- ─── 1) Columnas ────────────────────────────────────────────────────────────
ALTER TABLE public.gastos_fijos
  ADD COLUMN IF NOT EXISTS pagado_por uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS automatico boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.gastos_fijos.pagado_por IS
  'Socio que lo paga de su bolsillo (tarjeta, débito). Al registrarlo se le anota un aporte por el mismo monto. NULL = lo paga la caja.';
COMMENT ON COLUMN public.gastos_fijos.automatico IS
  'Se registra solo cada mes (caja_registrar_fijos_automaticos), el día de fecha_inicio (tope 28).';

UPDATE public.gastos_fijos SET pagado_por = 'ceb22752-726c-4377-8f40-2bdccc8c8bbb', automatico = true
WHERE id IN ('be886b44-1b39-4646-a966-315a45a34df2',   -- Google @estudio
             '890dc342-9cf2-40ca-903a-26fbc7ddec82');  -- Web + VPS + Hosteo

-- ─── 2) Aportes de Marco por el software ya cargado ─────────────────────────
WITH s(gasto_id) AS (VALUES
  ('e7e937fe-77b3-4b81-8c4f-b87924aa8511'::uuid),  -- 06/07 Google @estudio US$ 20
  ('0d1a373e-d0f2-497b-ac60-01ed47c1fd22'),        -- 06/07 Web + VPS + Hosteo US$ 80
  ('a3fd04d8-e106-46f9-a376-ba0270a0ecf9'),        -- 11/08 Google @estudio US$ 20
  ('8606822e-1bbd-4089-aeb2-772e812d1526'),        -- 11/08 Web + VPS + Hosteo US$ 40
  ('aee7288d-388b-4703-956c-2649e9bc6a7e'),        -- 18/09 "90 dolares" $ 135.000 (cargado por Facundo)
  ('edae60cf-0807-48ac-921b-4c2ff6866dc0')         -- 21/10 "60 usd - 1500 cotizacion" $ 90.000 (cargado por Facundo)
), ins AS (
  INSERT INTO public.caja_movimientos_socios (socio_id, tipo, fecha, monto, moneda, descripcion, gasto_id, cargado_por)
  SELECT 'ceb22752-726c-4377-8f40-2bdccc8c8bbb', 'aporte', g.fecha, g.monto, g.moneda,
         'Pagó ' || COALESCE(NULLIF(btrim(g.descripcion), ''), 'software'), g.id, 'ceb22752-726c-4377-8f40-2bdccc8c8bbb'
  FROM s JOIN public.gastos g ON g.id = s.gasto_id
  WHERE g.deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.caja_movimientos_socios m WHERE m.gasto_id = g.id AND m.deleted_at IS NULL)
  RETURNING gasto_id
)
INSERT INTO public.caja_reclasificacion_20261129 (tabla, registro_id, campo, antes, despues)
SELECT 'gastos', gasto_id, 'pagado_por', 'caja', 'Marco Rossi (aporte)' FROM ins;

-- ─── 3) Gastos fijos del mes: quién lo paga y si es automático ──────────────
DROP FUNCTION IF EXISTS public.gastos_fijos_pendientes_mes(int, int);
CREATE FUNCTION public.gastos_fijos_pendientes_mes(
  p_year  int DEFAULT NULL,
  p_month int DEFAULT NULL
)
RETURNS TABLE (
  gasto_fijo_id      uuid,
  descripcion        text,
  monto              numeric,
  moneda             public.moneda_caja,
  categoria          text,
  notas              text,
  beneficiario_id    uuid,
  monto_total        numeric,
  porcentaje_estudio numeric,
  compartido_con     text,
  pagado_por         uuid,
  automatico         boolean,
  fecha_inicio       date,
  estado             text,
  monto_registrado   numeric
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
         gf.monto_total, gf.porcentaje_estudio, gf.compartido_con, gf.pagado_por, gf.automatico, gf.fecha_inicio,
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

-- ─── 4) Registro automático mensual ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.caja_registrar_fijos_automaticos()
RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_hoy   date := (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date;
  v_ini   date := date_trunc('month', v_hoy)::date;
  v_fin   date := (date_trunc('month', v_hoy) + interval '1 month')::date;
  v_n     int  := 0;
  v_fecha date;
  v_gasto uuid;
  f       record;
BEGIN
  FOR f IN
    SELECT gf.* FROM public.gastos_fijos gf
    WHERE gf.activo AND gf.automatico
      AND gf.fecha_inicio < v_fin
      AND (gf.fecha_fin IS NULL OR gf.fecha_fin >= v_ini)
      AND NOT EXISTS (
        SELECT 1 FROM public.gastos g
        WHERE g.gasto_fijo_id = gf.id AND g.fecha >= v_ini AND g.fecha < v_fin AND g.deleted_at IS NULL
      )
  LOOP
    v_fecha := make_date(EXTRACT(YEAR FROM v_hoy)::int, EXTRACT(MONTH FROM v_hoy)::int,
                         LEAST(EXTRACT(DAY FROM f.fecha_inicio)::int, 28));
    CONTINUE WHEN v_fecha > v_hoy OR v_fecha < f.fecha_inicio;

    INSERT INTO public.gastos (fecha, monto, moneda, categoria, descripcion, gasto_fijo_id, beneficiario_id,
                               recuperable, cargado_por)
    VALUES (v_fecha, f.monto, f.moneda, f.categoria, f.descripcion || ' · registro automático', f.id, f.beneficiario_id,
            false, COALESCE(f.pagado_por, f.created_by))
    RETURNING id INTO v_gasto;

    IF f.pagado_por IS NOT NULL THEN
      INSERT INTO public.caja_movimientos_socios (socio_id, tipo, fecha, monto, moneda, descripcion, gasto_id, cargado_por)
      VALUES (f.pagado_por, 'aporte', v_fecha, f.monto, f.moneda, 'Pagó ' || f.descripcion, v_gasto, f.pagado_por);
    END IF;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END $$;
REVOKE EXECUTE ON FUNCTION public.caja_registrar_fijos_automaticos() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'caja-fijos-automaticos') THEN
    PERFORM cron.unschedule('caja-fijos-automaticos');
  END IF;
END $$;
-- 09:00 de Argentina
SELECT cron.schedule('caja-fijos-automaticos', '0 12 * * *', $$SELECT public.caja_registrar_fijos_automaticos()$$);
