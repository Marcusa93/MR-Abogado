-- Dar de baja un medio del banco fallaba con "new row violates row-level security policy": la política de lectura
-- pedía deleted_at IS NULL y Postgres exige que la fila actualizada siga siendo visible para quien la actualiza.
-- La lectura queda para cualquier usuario autenticado; la pantalla ya filtra deleted_at IS NULL.

DROP POLICY IF EXISTS banco_medios_select ON public.banco_medios;
CREATE POLICY banco_medios_select ON public.banco_medios
  FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
