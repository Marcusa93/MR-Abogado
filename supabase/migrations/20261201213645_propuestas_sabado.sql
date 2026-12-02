-- Propuestas de Instagram los sábados (01/12/2026): Marco revisa todo junto el fin de semana. El lote del sábado a las
-- 13:00 UTC (10:00 AR) cubre la semana que viene, de lunes a domingo (inicioLote en _shared/propuestas-core.ts).

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'contenido-propuestas';
SELECT cron.schedule(
  'contenido-propuestas',
  '0 13 * * 6',
  $cron$
  SELECT net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/reels-fabrica',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"action":"proponer"}'::jsonb,
    timeout_milliseconds := 150000
  );
  $cron$
);
