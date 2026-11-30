-- Historias de Instagram armadas por la fábrica de contenidos de la VPS (vps/fabrica-contenidos).
--
-- contenidos.instagram_formato: cómo se publica en Instagram. NULL = como hasta ahora (video → reel,
-- imagen → publicación). 'historia' = se publica como historia (vence a las 24 h, sin texto de publicación).
-- Mientras la fábrica la arma, reel_estado = 'procesando' (mismo campo que los reels).

ALTER TABLE public.contenidos
  ADD COLUMN IF NOT EXISTS instagram_formato text;

ALTER TABLE public.contenidos DROP CONSTRAINT IF EXISTS contenidos_instagram_formato_check;
ALTER TABLE public.contenidos
  ADD CONSTRAINT contenidos_instagram_formato_check CHECK (instagram_formato IS NULL OR instagram_formato IN ('historia'));

COMMENT ON COLUMN public.contenidos.instagram_formato IS
  'NULL: video → reel, imagen → publicación. ''historia'': se publica como historia de Instagram.';

-- Vista previa de las historias desde la app (link firmado), igual que los reels.
DROP POLICY IF EXISTS contenidos_media_historias_select ON storage.objects;
CREATE POLICY contenidos_media_historias_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'contenidos-media' AND (storage.foldername(name))[1] = 'historias');
