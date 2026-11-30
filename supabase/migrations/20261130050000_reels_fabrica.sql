-- "Hacer reels" desde un video largo: edge function reels-fabrica + fábrica de reels de la VPS.
--
-- reels_trabajos: un pedido a la fábrica (video fuente, clips pedidos, borradores creados, estado).
--   Lo escribe y lo lee solo la edge function (service role).
-- contenidos.reel_trabajo_id / reel_estado: el borrador de cada reel. 'procesando' mientras la
--   fábrica corta el video (la app lo muestra así en vez de un borrador vacío), 'listo' cuando
--   video_url e imagen_url ya apuntan al mp4 y a la portada, 'error' si la fábrica falló (el error
--   queda en notas_internas y el borrador se conserva).
-- Storage: los reels se guardan en contenidos-media/reels/<contenido_id>.mp4 y .jpg. Quien puede ver
--   contenidos puede firmar esos archivos para la vista previa (el bucket es privado).

CREATE TABLE IF NOT EXISTS public.reels_trabajos (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fabrica_trabajo text UNIQUE,                    -- id que devuelve la fábrica (POST /clips)
  estado          text NOT NULL DEFAULT 'procesando' CHECK (estado IN ('procesando', 'listo', 'error')),
  video_path      text NOT NULL,                  -- video fuente en contenidos-media (se borra al terminar)
  video_titulo    text NOT NULL,
  clips           jsonb NOT NULL DEFAULT '[]'::jsonb,  -- [{inicio, fin, titulo}] pedidos
  contenido_ids   uuid[] NOT NULL DEFAULT '{}',
  error           text,
  created_by      uuid NOT NULL REFERENCES public.profiles(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  terminado_at    timestamptz
);

COMMENT ON TABLE public.reels_trabajos IS
  'Pedidos de reels a la fábrica de la VPS (edge function reels-fabrica). Solo service role.';

ALTER TABLE public.reels_trabajos ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.contenidos
  ADD COLUMN IF NOT EXISTS reel_trabajo_id uuid REFERENCES public.reels_trabajos(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reel_estado text;

ALTER TABLE public.contenidos DROP CONSTRAINT IF EXISTS contenidos_reel_estado_check;
ALTER TABLE public.contenidos
  ADD CONSTRAINT contenidos_reel_estado_check CHECK (reel_estado IS NULL OR reel_estado IN ('procesando', 'listo', 'error'));

CREATE INDEX IF NOT EXISTS idx_contenidos_reel_trabajo ON public.contenidos (reel_trabajo_id) WHERE reel_trabajo_id IS NOT NULL;

COMMENT ON COLUMN public.contenidos.reel_estado IS
  'Reel cortado por la fábrica: procesando | listo | error. Null si el contenido no salió de "Hacer reels".';

-- Vista previa de los reels desde la app (link firmado): los mismos que ven contenidos.
DROP POLICY IF EXISTS contenidos_media_reels_select ON storage.objects;
CREATE POLICY contenidos_media_reels_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'contenidos-media' AND (storage.foldername(name))[1] = 'reels');
