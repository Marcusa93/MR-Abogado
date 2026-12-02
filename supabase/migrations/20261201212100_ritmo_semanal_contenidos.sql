-- Ritmo semanal de contenidos (01/12/2026): para crecer, 7 piezas del feed por semana (una por día) y una historia
-- por día. Las propuestas pasan a un lote semanal (lunes 9:00 AR) de 14 piezas.
--
-- «Aprobar todas» (Telegram o Contenidos) deja las propuestas del lote 'en_cola'; el cron contenido-cola las manda a
-- la fábrica de a poco (reels-fabrica action 'cola'), y cada pieza que sale de una propuesta se programa sola para su
-- día (Marco la recibe antes por Telegram y puede sacarla).

ALTER TABLE public.contenido_propuestas DROP CONSTRAINT IF EXISTS contenido_propuestas_estado_check;
ALTER TABLE public.contenido_propuestas ADD CONSTRAINT contenido_propuestas_estado_check
  CHECK (estado IN ('propuesta', 'en_cola', 'en_fabrica', 'hecha', 'descartada', 'error'));

CREATE INDEX IF NOT EXISTS idx_contenido_propuestas_lote ON public.contenido_propuestas (lote, estado);

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'contenido-propuestas';
SELECT cron.schedule(
  'contenido-propuestas',
  '0 12 * * 1',
  $cron$
  SELECT net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/reels-fabrica',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"action":"proponer"}'::jsonb,
    timeout_milliseconds := 150000
  );
  $cron$
);

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'contenido-cola';
SELECT cron.schedule(
  'contenido-cola',
  '*/2 * * * *',
  $cron$
  SELECT net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/reels-fabrica',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"action":"cola"}'::jsonb,
    timeout_milliseconds := 150000
  );
  $cron$
);
