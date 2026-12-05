-- Crons de los anuncios de Meta (05/12/2026). Sin META_ADS_TOKEN o con el tope en cero no hacen nada.
--   anuncios-proponer: sábados 10:40 AR, junto con el resto de lo que Marco revisa el fin de semana.
--   anuncios-control:  9:30 y 21:30 AR, gasto y resultados, vencimientos, tope del mes.
select cron.unschedule(jobname) from cron.job where jobname in ('anuncios-proponer', 'anuncios-control');

select cron.schedule('anuncios-proponer', '40 13 * * 6', $$
  select net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/instagram-token-refresh',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"anuncios": "proponer"}'::jsonb,
    timeout_milliseconds := 120000
  );
$$);

select cron.schedule('anuncios-control', '30 0,12 * * *', $$
  select net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/instagram-token-refresh',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"anuncios": "control"}'::jsonb,
    timeout_milliseconds := 120000
  );
$$);
