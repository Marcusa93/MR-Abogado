-- Caja: cambios de moneda como movimiento propio.
--
-- Vender dólares no es un ingreso ni un gasto: la plata pasa de USD a pesos. Se cargaban como
-- ingreso en pesos (y a veces un gasto en USD); cuando faltaba la salida en dólares, esos dólares
-- quedaban contados dos veces (Marco confirmó el 29/11/2026 que los US$ 1.000 y US$ 300 cambiados
-- ya estaban cargados como ingreso en dólares).
--
-- En la cuenta de socios, por moneda: resultado a repartir = ingresos − gastos ± cambios.

CREATE TABLE IF NOT EXISTS public.caja_cambios_moneda (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fecha             date NOT NULL DEFAULT CURRENT_DATE,
  sentido           text NOT NULL DEFAULT 'usd_a_ars' CHECK (sentido IN ('usd_a_ars', 'ars_a_usd')),
  monto_usd         numeric(14, 2) NOT NULL CHECK (monto_usd > 0),
  monto_ars         numeric(14, 2) NOT NULL CHECK (monto_ars > 0),
  descripcion       text,
  ingreso_origen_id uuid REFERENCES public.ingresos(id) ON DELETE SET NULL,
  gasto_origen_id   uuid REFERENCES public.gastos(id) ON DELETE SET NULL,
  cargado_por       uuid NOT NULL REFERENCES public.profiles(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  deleted_at        timestamptz
);
COMMENT ON TABLE public.caja_cambios_moneda IS
  'Compra o venta de dólares con plata de la caja. No es ingreso ni gasto: usd_a_ars resta monto_usd y suma monto_ars. '
  'ingreso_origen_id / gasto_origen_id: estaba cargado como ingreso o gasto antes del 29/11/2026.';
CREATE INDEX IF NOT EXISTS idx_cambios_moneda_fecha ON public.caja_cambios_moneda(fecha) WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_cambios_moneda_updated_at ON public.caja_cambios_moneda;
CREATE TRIGGER trg_cambios_moneda_updated_at
  BEFORE UPDATE ON public.caja_cambios_moneda
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.caja_cambios_moneda ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS caja_ver ON public.caja_cambios_moneda;
DROP POLICY IF EXISTS caja_cargar ON public.caja_cambios_moneda;
DROP POLICY IF EXISTS caja_modificar ON public.caja_cambios_moneda;
DROP POLICY IF EXISTS caja_borrar ON public.caja_cambios_moneda;
CREATE POLICY caja_ver ON public.caja_cambios_moneda FOR SELECT USING (public.can_access_caja());
CREATE POLICY caja_cargar ON public.caja_cambios_moneda FOR INSERT WITH CHECK (public.can_access_caja());
CREATE POLICY caja_modificar ON public.caja_cambios_moneda FOR UPDATE USING (public.can_admin_caja()) WITH CHECK (public.can_admin_caja());
CREATE POLICY caja_borrar ON public.caja_cambios_moneda FOR DELETE USING (public.can_admin_caja());

-- ─── Los tres cambios que estaban cargados como ingreso / gasto ─────────────
-- 15/07: US$ 800 → $ 1.200.000 (ingreso "cambio 800 dolares - romero hernan" + gasto USD "cambio a pesos")
-- 10/09: US$ 1.000 → $ 1.500.000 (ingreso "cambio 1000 usd romero - saldo 500"; faltaba la salida en USD)
-- 09/10: US$ 300 → $ 463.500 (ingreso "cambio 300 usd - (200 bernal - 100 financiera)"; faltaba la salida en USD)
WITH c(fecha, usd, ars, ingreso_id, gasto_id) AS (VALUES
  ('2026-07-15'::date, 800::numeric, 1200000::numeric, '5a3f1afb-d60f-4692-b239-351787cac5ea'::uuid, '1898f339-f6dd-4ed8-a135-9b24d308fe47'::uuid),
  ('2026-09-10', 1000, 1500000, 'd0727a5f-381c-4615-88b2-7e6a3e7d11ac', NULL),
  ('2026-10-09', 300, 463500, 'b63405d0-dd95-4a61-9918-4fb8c5478770', NULL)
), ins AS (
  INSERT INTO public.caja_cambios_moneda (fecha, sentido, monto_usd, monto_ars, descripcion, ingreso_origen_id, gasto_origen_id, cargado_por, created_at)
  SELECT c.fecha, 'usd_a_ars', c.usd, c.ars, i.descripcion, c.ingreso_id, c.gasto_id, i.cargado_por, i.created_at
  FROM c JOIN public.ingresos i ON i.id = c.ingreso_id
  WHERE i.deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.caja_cambios_moneda m WHERE m.ingreso_origen_id = c.ingreso_id)
  RETURNING ingreso_origen_id, gasto_origen_id
), log AS (
  INSERT INTO public.caja_reclasificacion_20261129 (tabla, registro_id, campo, antes, despues)
  SELECT 'ingresos', ingreso_origen_id, 'deleted_at', NULL, 'pasado a caja_cambios_moneda' FROM ins
  UNION ALL
  SELECT 'gastos', gasto_origen_id, 'deleted_at', NULL, 'pasado a caja_cambios_moneda' FROM ins WHERE gasto_origen_id IS NOT NULL
  RETURNING tabla, registro_id
), baja_ingresos AS (
  UPDATE public.ingresos SET deleted_at = now()
  WHERE id IN (SELECT registro_id FROM log WHERE tabla = 'ingresos')
  RETURNING id
)
UPDATE public.gastos SET deleted_at = now()
WHERE id IN (SELECT registro_id FROM log WHERE tabla = 'gastos');
