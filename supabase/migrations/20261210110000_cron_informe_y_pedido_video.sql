-- Informe de la semana (sábados 9:30 AR, antes de las propuestas) y pedido proactivo del video de Marco (martes a
-- viernes 19:00 AR): reels-fabrica actions `informe_semana` y `pedir_video` (_shared/medicion.ts).
select cron.unschedule(jobid) from cron.job where jobname in ('contenido-informe', 'contenido-pedir-video');
select cron.schedule('contenido-informe', '30 12 * * 6', $$
  SELECT net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/reels-fabrica',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"action":"informe_semana"}'::jsonb,
    timeout_milliseconds := 120000
  );
$$);
select cron.schedule('contenido-pedir-video', '0 22 * * 2-5', $$
  SELECT net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/reels-fabrica',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"action":"pedir_video"}'::jsonb,
    timeout_milliseconds := 120000
  );
$$);
