-- Notas para la web: una nota nueva lunes y jueves a las 10 (Argentina), solo si no hay otra
-- esperando aprobación (lo controla la function).
--
-- Editorial: se pausan las búsquedas automáticas que generaban propuestas que nadie atendía
-- (71 sin abrir al 29/11/2026): sentencias cada 2 horas, radar diario y actualización semanal.
-- Siguen a mano desde la app ("Correr radar", "Nuevo tema"). editorial-seguimiento sigue
-- (recordatorios de temas asignados, sin IA). Para reactivarlas: cron.alter_job(jobid, active := true).

DO $$
DECLARE j record;
BEGIN
  FOR j IN SELECT jobid FROM cron.job WHERE jobname IN ('editorial-sentencias', 'editorial-radar', 'editorial-actualizacion') LOOP
    PERFORM cron.alter_job(j.jobid, active := false);
  END LOOP;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'web-notas-generar') THEN
    PERFORM cron.unschedule('web-notas-generar');
  END IF;
END $$;

SELECT cron.schedule('web-notas-generar', '0 13 * * 1,4', $cron$
  SELECT net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/web-notas',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"modo":"generar","origen":"cron"}'::jsonb,
    timeout_milliseconds := 150000);
$cron$);
