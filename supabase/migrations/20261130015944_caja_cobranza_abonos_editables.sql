-- Caja: cobranza del mes con el nombre real del cliente (empresas por razón social) y las notas
-- del abono. Agustina Resino no es clienta mensual (Marco, 29/11/2026): su abono se da de baja.

DROP FUNCTION IF EXISTS public.caja_pagos_pendientes_mes(int, int);
CREATE FUNCTION public.caja_pagos_pendientes_mes(
  p_year  int DEFAULT NULL,
  p_month int DEFAULT NULL
)
RETURNS TABLE (
  abono_id          uuid,
  cliente_id        uuid,
  cliente_nombre    text,
  cliente_apellido  text,
  monto             numeric,
  moneda            public.moneda_caja,
  dia_de_cobro      int,
  vence_el          date,
  dias_atraso       int,
  estado            text,
  ultimo_pago       date,
  cliente_label     text,
  notas             text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_year  int := COALESCE(p_year, EXTRACT(YEAR FROM CURRENT_DATE)::int);
  v_month int := COALESCE(p_month, EXTRACT(MONTH FROM CURRENT_DATE)::int);
BEGIN
  IF NOT public.can_access_caja() THEN
    RAISE EXCEPTION 'Sin acceso a caja' USING ERRCODE = 'P0403';
  END IF;

  RETURN QUERY
  WITH base AS (
    SELECT
      a.id AS abono_id, a.cliente_id, c.nombre, c.apellido, a.monto, a.moneda, a.dia_de_cobro, a.notas,
      make_date(v_year, v_month, a.dia_de_cobro) AS vence_el,
      COALESCE(NULLIF(btrim(c.razon_social), ''),
               NULLIF(btrim(concat_ws(', ', NULLIF(btrim(c.apellido), ''), NULLIF(btrim(c.nombre), ''))), ''),
               'Cliente') AS cliente_label,
      EXISTS (
        SELECT 1 FROM public.ingresos i
        WHERE i.abono_id = a.id AND i.periodo_year = v_year AND i.periodo_month = v_month AND i.deleted_at IS NULL
      ) AS pagado,
      (SELECT max(i.fecha) FROM public.ingresos i WHERE i.abono_id = a.id AND i.deleted_at IS NULL) AS ultimo_pago
    FROM public.clientes_abono_mensual a
    JOIN public.clientes c ON c.id = a.cliente_id
    WHERE a.activo = true
      AND a.fecha_inicio <= make_date(v_year, v_month, 28)
      AND (a.fecha_fin IS NULL OR a.fecha_fin >= make_date(v_year, v_month, 1))
  )
  SELECT
    b.abono_id, b.cliente_id, b.nombre, b.apellido, b.monto, b.moneda, b.dia_de_cobro, b.vence_el,
    GREATEST(0, (CURRENT_DATE - b.vence_el))::int,
    CASE
      WHEN b.pagado THEN 'pagado'
      WHEN CURRENT_DATE < b.vence_el THEN 'por_vencer'
      WHEN CURRENT_DATE - b.vence_el > 5 THEN 'atrasado'
      ELSE 'pendiente'
    END,
    b.ultimo_pago, b.cliente_label, b.notas
  FROM base b
  ORDER BY
    (CASE WHEN b.pagado THEN 3
          WHEN CURRENT_DATE - b.vence_el > 5 THEN 0
          WHEN CURRENT_DATE >= b.vence_el THEN 1
          ELSE 2 END),
    b.dia_de_cobro, b.cliente_label;
END;
$$;
GRANT EXECUTE ON FUNCTION public.caja_pagos_pendientes_mes(int, int) TO authenticated;

-- Agustina Resino: no es clienta mensual
INSERT INTO public.caja_reclasificacion_20261129 (tabla, registro_id, campo, antes, despues)
SELECT 'clientes_abono_mensual', id, 'activo', 'true', 'false (no es clienta mensual)'
FROM public.clientes_abono_mensual WHERE id = 'cf0665fc-c75b-40a4-a80b-20fdfdfe4687' AND activo;
UPDATE public.clientes_abono_mensual
SET activo = false,
    notas = COALESCE(NULLIF(btrim(notas), '') || ' · ', '') || 'Dado de baja: no es clienta mensual (29/11/2026)'
WHERE id = 'cf0665fc-c75b-40a4-a80b-20fdfdfe4687' AND activo;
