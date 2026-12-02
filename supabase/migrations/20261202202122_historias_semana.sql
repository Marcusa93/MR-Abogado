-- Historias como generador aparte (02/12/2026): dos por día (10:00 y 18:00 AR), con su propio lote semanal. El cron
-- contenido-propuestas (sábados 10:00 AR) arma solo el feed; este, a las 10:20 AR, las historias de la semana que viene
-- (reels-fabrica action 'proponer' con tipo 'historias'; TURNOS_HISTORIA en _shared/propuestas-core.ts).

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'contenido-historias';
SELECT cron.schedule(
  'contenido-historias',
  '20 13 * * 6',
  $cron$
  SELECT net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/reels-fabrica',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"action":"proponer","tipo":"historias"}'::jsonb,
    timeout_milliseconds := 150000
  );
  $cron$
);
