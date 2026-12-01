-- Videos por escenas con las escenas animadas (imagen → video con IA, reels-fabrica action 'video' con animar):
-- la fábrica pide una animación por escena a OpenRouter (Veo 3.1 Lite) y guarda acá el pedido para la VPS. El cron
-- 'video-animaciones' (cada minuto → reels-fabrica action 'animaciones') junta las que terminan, las guarda en
-- contenidos-media/piezas/<contenido>/escena-<n>-anim.mp4 y, cuando están todas (o pasaron 15 minutos), manda el video
-- a la VPS con los clips animados y, en las que fallaron, el dibujo quieto.
--
-- escenas: [{ i, job, estado: 'pendiente'|'listo'|'fallo', ruta?, duracion }]
-- Solo la escriben las edge functions (service role).

CREATE TABLE IF NOT EXISTS public.video_animaciones (
  contenido_id  uuid PRIMARY KEY REFERENCES public.contenidos(id) ON DELETE CASCADE,
  pieza         jsonb NOT NULL,
  escenas       jsonb NOT NULL DEFAULT '[]'::jsonb,
  estado        text NOT NULL DEFAULT 'animando' CHECK (estado IN ('animando', 'enviado', 'error')),
  error         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_video_animaciones_estado ON public.video_animaciones (estado, created_at);
ALTER TABLE public.video_animaciones ENABLE ROW LEVEL SECURITY;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'video-animaciones';
SELECT cron.schedule(
  'video-animaciones',
  '* * * * *',
  $cron$
  SELECT net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/reels-fabrica',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"action":"animaciones"}'::jsonb,
    timeout_milliseconds := 150000
  )
  WHERE EXISTS (SELECT 1 FROM public.video_animaciones WHERE estado = 'animando');
  $cron$
);
