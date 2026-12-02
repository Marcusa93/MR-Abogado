-- Caja de cada expediente (02/12/2026): los abogados del expediente ven su contabilidad (ingresos, gastos, saldo) y
-- cargan movimientos por validar: un cobro o pago del cliente, un gasto, un recordatorio de algo que vence. Marco
-- los valida en Caja general y recién ahí se vuelven ingresos o gastos reales (caja_validar_pendiente). Quien tiene
-- acceso a la caja del estudio sigue cargando directo, como siempre.

-- ¿Es del expediente? Responsable, quien lo creó o miembro activo.
CREATE OR REPLACE FUNCTION public.es_del_expediente(p_expediente_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.expedientes e
    WHERE e.id = p_expediente_id AND e.deleted_at IS NULL
      AND (e.abogado_responsable_id = auth.uid() OR e.created_by = auth.uid())
  ) OR EXISTS (
    SELECT 1 FROM public.expediente_miembros m
    WHERE m.expediente_id = p_expediente_id AND m.profile_id = auth.uid() AND m.activo = true
  );
$$;
GRANT EXECUTE ON FUNCTION public.es_del_expediente(uuid) TO authenticated;

-- ¿Ve la contabilidad de este expediente? Caja del estudio, dirección o sus abogados.
CREATE OR REPLACE FUNCTION public.puede_ver_caja_expediente(p_expediente_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.can_access_caja()
      OR public.current_user_role() = 'DIRECTOR'
      OR public.es_del_expediente(p_expediente_id);
$$;
GRANT EXECUTE ON FUNCTION public.puede_ver_caja_expediente(uuid) TO authenticated;

CREATE TABLE IF NOT EXISTS public.caja_pendientes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expediente_id   uuid NOT NULL REFERENCES public.expedientes(id) ON DELETE CASCADE,
  tipo            text NOT NULL CHECK (tipo IN ('ingreso', 'gasto')),
  monto           numeric CHECK (monto IS NULL OR monto > 0),
  moneda          public.moneda_caja NOT NULL DEFAULT 'ARS',
  fecha           date NOT NULL DEFAULT (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date,
  categoria       text,          -- gasto: categoría de gastos; ingreso: tipo de ingresos
  descripcion     text NOT NULL CHECK (length(trim(descripcion)) > 0),
  recuperable     boolean NOT NULL DEFAULT false,
  estado          text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'validado', 'rechazado')),
  motivo_rechazo  text,
  gasto_id        uuid REFERENCES public.gastos(id) ON DELETE SET NULL,
  ingreso_id      uuid REFERENCES public.ingresos(id) ON DELETE SET NULL,
  creado_por      uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id),
  validado_por    uuid REFERENCES public.profiles(id),
  validado_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);

COMMENT ON TABLE public.caja_pendientes IS
  'Movimientos de un expediente que cargan sus abogados (cobros, pagos, gastos, recordatorios) para que Marco los valide en Caja general. Validado, queda el ingreso o gasto real en ingreso_id / gasto_id.';
COMMENT ON COLUMN public.caja_pendientes.fecha IS 'Cuándo pasó o cuándo vence (un recordatorio con fecha futura).';
COMMENT ON COLUMN public.caja_pendientes.monto IS 'Puede faltar en un recordatorio; para validarlo hace falta.';

CREATE INDEX IF NOT EXISTS caja_pendientes_estado_idx ON public.caja_pendientes (estado, fecha) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS caja_pendientes_expediente_idx ON public.caja_pendientes (expediente_id, created_at DESC) WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_caja_pendientes_updated_at ON public.caja_pendientes;
CREATE TRIGGER trg_caja_pendientes_updated_at
  BEFORE UPDATE ON public.caja_pendientes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.caja_pendientes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS caja_pendientes_ver ON public.caja_pendientes;
CREATE POLICY caja_pendientes_ver ON public.caja_pendientes FOR SELECT
  USING (deleted_at IS NULL AND public.puede_ver_caja_expediente(expediente_id));

-- Cargan los abogados del expediente (y quien tiene caja o dirección), siempre a su nombre y pendiente.
DROP POLICY IF EXISTS caja_pendientes_cargar ON public.caja_pendientes;
CREATE POLICY caja_pendientes_cargar ON public.caja_pendientes FOR INSERT
  WITH CHECK (creado_por = auth.uid() AND estado = 'pendiente' AND gasto_id IS NULL AND ingreso_id IS NULL
              AND public.puede_ver_caja_expediente(expediente_id));

-- Mientras está pendiente, quien lo cargó lo corrige o lo da de baja (deleted_at). Validar o rechazar va por
-- caja_validar_pendiente / caja_rechazar_pendiente (solo Marco).
DROP POLICY IF EXISTS caja_pendientes_corregir ON public.caja_pendientes;
CREATE POLICY caja_pendientes_corregir ON public.caja_pendientes FOR UPDATE
  USING (estado = 'pendiente' AND deleted_at IS NULL AND (creado_por = auth.uid() OR public.can_admin_caja()))
  WITH CHECK (estado = 'pendiente' AND gasto_id IS NULL AND ingreso_id IS NULL
              AND (creado_por = auth.uid() OR public.can_admin_caja()));

-- Validar: crea el ingreso o el gasto real del expediente (con los datos corregidos si Marco los cambió).
CREATE OR REPLACE FUNCTION public.caja_validar_pendiente(
  p_id uuid, p_monto numeric DEFAULT NULL, p_fecha date DEFAULT NULL, p_categoria text DEFAULT NULL,
  p_descripcion text DEFAULT NULL, p_moneda public.moneda_caja DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  p public.caja_pendientes;
  v_cliente uuid;
  v_id uuid;
  v_monto numeric;
  v_cat text;
BEGIN
  IF NOT public.can_admin_caja() THEN
    RAISE EXCEPTION 'Solo Marco valida movimientos de caja' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO p FROM public.caja_pendientes WHERE id = p_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No existe el movimiento'; END IF;
  IF p.estado <> 'pendiente' THEN RAISE EXCEPTION 'El movimiento ya fue %', p.estado; END IF;
  v_monto := COALESCE(p_monto, p.monto);
  IF v_monto IS NULL OR v_monto <= 0 THEN RAISE EXCEPTION 'Falta el monto'; END IF;

  IF p.tipo = 'gasto' THEN
    v_cat := COALESCE(NULLIF(p_categoria, ''), NULLIF(p.categoria, ''), 'otro');
    INSERT INTO public.gastos (fecha, monto, moneda, categoria, expediente_id, descripcion, recuperable, cargado_por)
    VALUES (COALESCE(p_fecha, p.fecha), v_monto, COALESCE(p_moneda, p.moneda), v_cat, p.expediente_id,
            COALESCE(NULLIF(p_descripcion, ''), p.descripcion), p.recuperable, auth.uid())
    RETURNING id INTO v_id;
    UPDATE public.caja_pendientes SET estado = 'validado', gasto_id = v_id, validado_por = auth.uid(), validado_at = now(),
      monto = v_monto, categoria = v_cat WHERE id = p_id;
  ELSE
    v_cat := COALESCE(NULLIF(p_categoria, ''), NULLIF(p.categoria, ''), 'honorario_expediente');
    SELECT cliente_id INTO v_cliente FROM public.expedientes WHERE id = p.expediente_id;
    INSERT INTO public.ingresos (fecha, monto, moneda, tipo, cliente_id, expediente_id, descripcion, cargado_por)
    VALUES (COALESCE(p_fecha, p.fecha), v_monto, COALESCE(p_moneda, p.moneda), v_cat, v_cliente, p.expediente_id,
            COALESCE(NULLIF(p_descripcion, ''), p.descripcion), auth.uid())
    RETURNING id INTO v_id;
    UPDATE public.caja_pendientes SET estado = 'validado', ingreso_id = v_id, validado_por = auth.uid(), validado_at = now(),
      monto = v_monto, categoria = v_cat WHERE id = p_id;
  END IF;
  RETURN v_id;
END $$;
GRANT EXECUTE ON FUNCTION public.caja_validar_pendiente(uuid, numeric, date, text, text, public.moneda_caja) TO authenticated;

CREATE OR REPLACE FUNCTION public.caja_rechazar_pendiente(p_id uuid, p_motivo text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.can_admin_caja() THEN
    RAISE EXCEPTION 'Solo Marco rechaza movimientos de caja' USING ERRCODE = '42501';
  END IF;
  UPDATE public.caja_pendientes SET estado = 'rechazado', motivo_rechazo = NULLIF(trim(coalesce(p_motivo, '')), ''),
    validado_por = auth.uid(), validado_at = now()
  WHERE id = p_id AND estado = 'pendiente' AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'El movimiento no está pendiente'; END IF;
END $$;
GRANT EXECUTE ON FUNCTION public.caja_rechazar_pendiente(uuid, text) TO authenticated;

-- La contabilidad del expediente la ven también sus abogados (antes, solo quien tenía caja).
CREATE OR REPLACE FUNCTION public.caja_por_expediente(p_expediente_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = 'P0401';
  END IF;
  IF NOT public.puede_ver_caja_expediente(p_expediente_id) THEN
    RAISE EXCEPTION 'Sin acceso a la caja de este expediente' USING ERRCODE = 'P0403';
  END IF;

  SELECT jsonb_build_object(
    'totales', jsonb_build_object(
      'gastos_ars', COALESCE((SELECT sum(monto) FROM public.gastos WHERE expediente_id = p_expediente_id AND moneda = 'ARS' AND deleted_at IS NULL), 0),
      'gastos_usd', COALESCE((SELECT sum(monto) FROM public.gastos WHERE expediente_id = p_expediente_id AND moneda = 'USD' AND deleted_at IS NULL), 0),
      'ingresos_ars', COALESCE((SELECT sum(monto) FROM public.ingresos WHERE expediente_id = p_expediente_id AND moneda = 'ARS' AND deleted_at IS NULL), 0),
      'ingresos_usd', COALESCE((SELECT sum(monto) FROM public.ingresos WHERE expediente_id = p_expediente_id AND moneda = 'USD' AND deleted_at IS NULL), 0),
      'recuperable_ars', COALESCE((SELECT sum(monto) FROM public.gastos WHERE expediente_id = p_expediente_id AND moneda = 'ARS' AND deleted_at IS NULL AND recuperable = true AND recuperado_at IS NULL), 0),
      'recuperado_ars', COALESCE((SELECT sum(monto) FROM public.gastos WHERE expediente_id = p_expediente_id AND moneda = 'ARS' AND deleted_at IS NULL AND recuperable = true AND recuperado_at IS NOT NULL), 0)
    ),
    'gastos', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
          'id', g.id, 'fecha', g.fecha, 'monto', g.monto, 'moneda', g.moneda,
          'categoria', g.categoria, 'descripcion', g.descripcion,
          'recuperable', g.recuperable, 'recuperado_at', g.recuperado_at
        ) ORDER BY g.fecha DESC, g.created_at DESC)
      FROM public.gastos g WHERE g.expediente_id = p_expediente_id AND g.deleted_at IS NULL
    ), '[]'::jsonb),
    'ingresos', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
          'id', i.id, 'fecha', i.fecha, 'monto', i.monto, 'moneda', i.moneda,
          'tipo', i.tipo, 'descripcion', i.descripcion
        ) ORDER BY i.fecha DESC, i.created_at DESC)
      FROM public.ingresos i WHERE i.expediente_id = p_expediente_id AND i.deleted_at IS NULL
    ), '[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END $$;
