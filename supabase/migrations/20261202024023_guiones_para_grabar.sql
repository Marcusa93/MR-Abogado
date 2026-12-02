-- Guiones para que Marco grabe (02/12/2026): los sábados a las 10:30 AR (13:30 UTC, después de las propuestas)
-- reels-fabrica 'guiones_semana' arma dos guiones y se los manda por el bot de contenidos. Respondiendo a un guion con
-- el video, telegram-contenido-webhook lo corta en reels (reels-fabrica 'iniciar'). Ver _shared/grabaciones.ts.
--
--   contenido_telegram  qué mensaje del bot de contenidos corresponde a qué guion (solo el servidor).

CREATE TABLE IF NOT EXISTS public.contenido_telegram (
  chat_id bigint NOT NULL,
  message_id bigint NOT NULL,
  contenido_id uuid NOT NULL REFERENCES public.contenidos(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chat_id, message_id)
);
ALTER TABLE public.contenido_telegram ENABLE ROW LEVEL SECURITY;
-- Sin políticas: la leen y escriben las functions con service role.

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'contenido-guiones';
SELECT cron.schedule(
  'contenido-guiones',
  '30 13 * * 6',
  $cron$
  SELECT net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/reels-fabrica',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"action":"guiones_semana"}'::jsonb,
    timeout_milliseconds := 150000
  );
  $cron$
);
