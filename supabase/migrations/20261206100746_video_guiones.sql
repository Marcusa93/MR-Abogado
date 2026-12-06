-- Guion de los videos antes de producirlos (06/12/2026, pedido de Marco: aprobar el guion, o al menos su objetivo,
-- antes de gastar en voz, 3D y render). reels-fabrica 'video' escribe y audita el guion, lo guarda acá y se lo manda
-- por el bot de contenidos con Aprobar / Corregir / Editar yo / Descartar; recién al aprobarse se produce.

ALTER TABLE public.contenidos DROP CONSTRAINT IF EXISTS contenidos_reel_estado_check;
ALTER TABLE public.contenidos
  ADD CONSTRAINT contenidos_reel_estado_check CHECK (reel_estado IS NULL OR reel_estado IN ('guion', 'procesando', 'listo', 'error'));

CREATE TABLE IF NOT EXISTS public.video_guiones (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contenido_id    uuid NOT NULL REFERENCES public.contenidos(id) ON DELETE CASCADE,
  propuesta_id    uuid REFERENCES public.contenido_propuestas(id) ON DELETE SET NULL,
  estado          text NOT NULL DEFAULT 'esperando'
                  CHECK (estado IN ('esperando', 'corrigiendo', 'aprobado', 'descartado', 'error')),
  version         int NOT NULL DEFAULT 1,
  -- GuionVideo (titulo, escenas[{locucion…}], caption, hashtags, por_que) y la auditoría que pasó.
  guion           jsonb NOT NULL,
  auditoria       jsonb,
  -- Lo que se pidió (universo, serie, estilo, fechas…) para producirlo igual al aprobarlo.
  pedido          jsonb NOT NULL DEFAULT '{}'::jsonb,
  material        text NOT NULL DEFAULT '',
  -- Cada pedido de cambio de Marco: [{ texto, manual, at }].
  correcciones    jsonb NOT NULL DEFAULT '[]'::jsonb,
  telegram_chat   bigint,
  telegram_msgs   bigint[] NOT NULL DEFAULT '{}',
  error           text,
  decidido_por    uuid REFERENCES public.profiles(id),
  decidido_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS video_guiones_contenido ON public.video_guiones (contenido_id);
CREATE INDEX IF NOT EXISTS video_guiones_esperando ON public.video_guiones (estado) WHERE estado IN ('esperando', 'corrigiendo');

ALTER TABLE public.video_guiones ENABLE ROW LEVEL SECURITY;
-- Se ven en Contenidos; aprobar, corregir y descartar van por reels-fabrica (service role).
DROP POLICY IF EXISTS video_guiones_select ON public.video_guiones;
CREATE POLICY video_guiones_select ON public.video_guiones FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
