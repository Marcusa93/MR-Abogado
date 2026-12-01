-- Cron de propuestas de Instagram: lunes y jueves a las 12:00 UTC (9:00 de Argentina) → reels-fabrica
-- { action: 'proponer' }. Propone un carrusel, un reel, una publicación y dos historias para los próximos 7 días;
-- no propone si todavía hay un lote entero sin responder. Nada se fabrica sin confirmar (ver 20261130230921).

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'contenido-propuestas';

SELECT cron.schedule(
  'contenido-propuestas',
  '0 12 * * 1,4',
  $cron$
  SELECT net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/reels-fabrica',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"action":"proponer"}'::jsonb,
    timeout_milliseconds := 150000
  );
  $cron$
);
