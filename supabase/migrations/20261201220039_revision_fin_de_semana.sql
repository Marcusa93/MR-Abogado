-- Revisión de fin de semana (01/12/2026): Marco aprueba todo junto el sábado; en la semana trabaja a full.
--   10:00 AR  propuestas de Instagram de la semana que viene (contenido-propuestas, 20261201213645)
--   11:00 a 11:50 AR  posts de LinkedIn de lunes a viernes, uno por corrida (linkedin-publish action 'semana');
--             al final, «Aprobar los N». Se apaga el cron diario de las 7:30 (linkedin-diario).
--   12:00 y 12:30 AR  dos notas para el blog (web-notas modo generar, max_pendientes 2); antes, lunes y jueves.

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'linkedin-diario';

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'linkedin-semana';
SELECT cron.schedule(
  'linkedin-semana',
  '*/10 14 * * 6',
  $cron$
  SELECT net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/linkedin-publish',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"action":"semana"}'::jsonb,
    timeout_milliseconds := 150000
  );
  $cron$
);

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'web-notas-generar';
SELECT cron.schedule(
  'web-notas-generar',
  '0,30 15 * * 6',
  $cron$
  SELECT net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/web-notas',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"modo":"generar","origen":"cron","max_pendientes":2}'::jsonb,
    timeout_milliseconds := 150000
  );
  $cron$
);
