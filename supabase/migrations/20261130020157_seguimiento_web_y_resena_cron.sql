-- Crons horarios de los mails a consultantes:
--   seguimiento-web-horario (minuto 15) → edge function seguimiento-web
--   pedido-resena-horario   (minuto 45) → edge function pedido-resena
--
-- Aplicar después de publicar las dos functions. Arrancan apagadas: mientras
-- SEGUIMIENTO_WEB_ACTIVO / PEDIDO_RESENA_ACTIVO no sean 'true' (y, para la
-- reseña, falte GOOGLE_RESENAS_URL), cada corrida solo deja en el log qué
-- mandaría. Usan el mismo secreto que el resto de los crons
-- (public.functions_cron_secret(), ver 20261007232714).

SELECT cron.unschedule(jobid) FROM cron.job
WHERE jobname IN ('seguimiento-web-horario', 'pedido-resena-horario');

SELECT cron.schedule(
  'seguimiento-web-horario',
  '15 * * * *',
  $cron$
  SELECT net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/seguimiento-web',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $cron$
);

SELECT cron.schedule(
  'pedido-resena-horario',
  '45 * * * *',
  $cron$
  SELECT net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/pedido-resena',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $cron$
);
