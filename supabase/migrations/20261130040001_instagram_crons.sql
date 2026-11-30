-- Crons de Instagram:
--   instagram-programados    cada 15 minutos → edge function instagram-programados
--   instagram-token-refresh  todos los días 06:00 UTC (03:00 Argentina) → instagram-token-refresh
--
-- Aplicar después de publicar las dos functions. instagram-programados arranca apagado:
-- mientras INSTAGRAM_PROGRAMADOS_ACTIVO no sea 'true', cada corrida solo deja en el log qué
-- publicaría. Usan el mismo secreto que el resto de los crons (public.functions_cron_secret(),
-- ver 20261007232714).

SELECT cron.unschedule(jobid) FROM cron.job
WHERE jobname IN ('instagram-programados', 'instagram-token-refresh');

SELECT cron.schedule(
  'instagram-programados',
  '*/15 * * * *',
  $cron$
  SELECT net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/instagram-programados',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
  $cron$
);

SELECT cron.schedule(
  'instagram-token-refresh',
  '0 6 * * *',
  $cron$
  SELECT net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/instagram-token-refresh',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $cron$
);
