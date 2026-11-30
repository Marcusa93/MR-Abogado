-- Caja: (1) quien tiene acceso carga movimientos, pero solo el administrador de caja (Marco) los
-- modifica o borra; (2) gastos fijos compartidos con otra oficina (BruCa: alquiler, expensas e
-- impuestos al 50 %).

-- ─── 1) Administrador de caja ───────────────────────────────────────────────
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS caja_admin boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.profiles.caja_admin IS
  'Puede modificar y borrar movimientos de caja. El resto de quienes tienen tiene_acceso_caja solo carga. Se cambia solo por SQL.';
UPDATE public.profiles SET caja_admin = true WHERE id = 'ceb22752-726c-4377-8f40-2bdccc8c8bbb'; -- Marco Rossi

CREATE OR REPLACE FUNCTION public.can_admin_caja()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(auth.jwt()->>'role', '') = 'service_role'
      OR COALESCE((
        SELECT caja_admin AND tiene_acceso_caja AND activo FROM public.profiles WHERE id = auth.uid()
      ), false);
$function$;
GRANT EXECUTE ON FUNCTION public.can_admin_caja() TO authenticated;

-- Nadie puede darse a sí mismo (ni a otro) el permiso desde la app: igual que tiene_acceso_caja.
CREATE OR REPLACE FUNCTION public.proteger_columnas_perfil()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_rol_actor text;
BEGIN
  -- Service role / crons / funciones del sistema
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;

  IF NEW.tiene_acceso_caja IS DISTINCT FROM OLD.tiene_acceso_caja
     OR NEW.caja_admin IS DISTINCT FROM OLD.caja_admin
     OR NEW.acceso_editorial IS DISTINCT FROM OLD.acceso_editorial
     OR NEW.editorial_aprueba IS DISTINCT FROM OLD.editorial_aprueba
     OR NEW.acceso_mcp IS DISTINCT FROM OLD.acceso_mcp THEN
    RAISE EXCEPTION 'No autorizado a cambiar accesos especiales' USING ERRCODE = '42501';
  END IF;

  IF NEW.rol IS DISTINCT FROM OLD.rol OR NEW.activo IS DISTINCT FROM OLD.activo THEN
    SELECT rol INTO v_rol_actor FROM public.profiles WHERE id = auth.uid();
    IF v_rol_actor IS NULL OR v_rol_actor NOT IN ('ADMIN', 'DIRECTOR') THEN
      RAISE EXCEPTION 'No autorizado a cambiar el rol o el estado del usuario' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- ─── 2) Políticas: ver y cargar = acceso a caja; modificar y borrar = administrador ──
DO $$
DECLARE
  t text;
  p record;
BEGIN
  FOREACH t IN ARRAY ARRAY['gastos', 'ingresos', 'gastos_fijos', 'clientes_abono_mensual',
                           'honorarios_cargos', 'caja_movimientos_socios'] LOOP
    FOR p IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, t);
    END LOOP;
    EXECUTE format('CREATE POLICY caja_ver ON public.%I FOR SELECT USING (public.can_access_caja())', t);
    EXECUTE format('CREATE POLICY caja_cargar ON public.%I FOR INSERT WITH CHECK (public.can_access_caja())', t);
    EXECUTE format('CREATE POLICY caja_modificar ON public.%I FOR UPDATE USING (public.can_admin_caja()) WITH CHECK (public.can_admin_caja())', t);
    EXECUTE format('CREATE POLICY caja_borrar ON public.%I FOR DELETE USING (public.can_admin_caja())', t);
  END LOOP;
END $$;

-- Las bajas pasan por estas funciones (saltean RLS): también solo el administrador.
CREATE OR REPLACE FUNCTION public.soft_delete_gasto(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.can_admin_caja() THEN
    RAISE EXCEPTION 'Solo el administrador de caja puede borrar movimientos' USING ERRCODE = 'P0403';
  END IF;
  UPDATE public.gastos SET deleted_at = now() WHERE id = p_id AND deleted_at IS NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.soft_delete_ingreso(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.can_admin_caja() THEN
    RAISE EXCEPTION 'Solo el administrador de caja puede borrar movimientos' USING ERRCODE = 'P0403';
  END IF;
  UPDATE public.ingresos SET deleted_at = now() WHERE id = p_id AND deleted_at IS NULL;
END;
$function$;

-- ─── 3) Gastos fijos compartidos ────────────────────────────────────────────
-- monto sigue siendo lo que paga el estudio (lo que se registra cada mes y lo que suma el punto de
-- equilibrio). Si se comparte: monto = monto_total × porcentaje_estudio / 100.
ALTER TABLE public.gastos_fijos
  ADD COLUMN IF NOT EXISTS monto_total numeric(14, 2) CHECK (monto_total IS NULL OR monto_total > 0),
  ADD COLUMN IF NOT EXISTS porcentaje_estudio numeric(5, 2) NOT NULL DEFAULT 100
    CHECK (porcentaje_estudio > 0 AND porcentaje_estudio <= 100),
  ADD COLUMN IF NOT EXISTS compartido_con text;
COMMENT ON COLUMN public.gastos_fijos.monto_total IS 'Total de la factura cuando el gasto se comparte (monto = parte del estudio).';
COMMENT ON COLUMN public.gastos_fijos.compartido_con IS 'Con quién se comparte (ej.: BruCa, que comparte la oficina).';

-- Alquiler y expensas: último pago completo registrado (10/09/2026: $ 1.128.000 y $ 332.500), mitad del estudio.
UPDATE public.gastos_fijos SET monto_total = 1128000, porcentaje_estudio = 50, compartido_con = 'BruCa', monto = 564000
WHERE id = '864c5c50-0645-4349-9579-728000707e66' AND compartido_con IS NULL;
UPDATE public.gastos_fijos SET monto_total = 332500, porcentaje_estudio = 50, compartido_con = 'BruCa', monto = 166250
WHERE id = 'c3e9301c-1261-4469-87be-8e9e24a857d2' AND compartido_con IS NULL;
-- CISI (impuesto del inmueble): último pago registrado, $ 11.206 (09/10/2026). Desde diciembre.
INSERT INTO public.gastos_fijos (descripcion, monto, moneda, categoria, fecha_inicio, activo, notas, created_by,
                                 monto_total, porcentaje_estudio, compartido_con)
SELECT 'CISI (impuesto del inmueble)', 5603, 'ARS', 'impuestos', '2026-12-01', true, NULL,
       'ceb22752-726c-4377-8f40-2bdccc8c8bbb', 11206, 50, 'BruCa'
WHERE NOT EXISTS (SELECT 1 FROM public.gastos_fijos WHERE descripcion ILIKE 'CISI%');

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
         gf.monto_total, gf.porcentaje_estudio, gf.compartido_con,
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
