-- Piezas de Instagram desde un texto: además de la historia, reel, publicación y carrusel
-- (reels-fabrica action 'pieza' → fábrica de contenidos de la VPS).
--
-- contenidos.instagram_formato: 'historia' (historia), 'reel' (video 9:16 con texto de publicación),
-- 'publicacion' (placa 4:5), 'carrusel' (de 2 a 10 placas 4:5 en contenidos.imagenes). NULL = como hasta ahora
-- (video → reel, imagen → publicación). 'reel' y 'publicacion' se publican igual que NULL: el valor dice de dónde salió.
-- contenidos.imagenes: las placas del carrusel en orden (imagen_url es la primera, para la vista previa).

ALTER TABLE public.contenidos
  ADD COLUMN IF NOT EXISTS imagenes text[];

ALTER TABLE public.contenidos DROP CONSTRAINT IF EXISTS contenidos_instagram_formato_check;
ALTER TABLE public.contenidos
  ADD CONSTRAINT contenidos_instagram_formato_check
  CHECK (instagram_formato IS NULL OR instagram_formato IN ('historia', 'reel', 'publicacion', 'carrusel'));

ALTER TABLE public.contenidos DROP CONSTRAINT IF EXISTS contenidos_imagenes_check;
ALTER TABLE public.contenidos
  ADD CONSTRAINT contenidos_imagenes_check CHECK (imagenes IS NULL OR cardinality(imagenes) <= 10);

COMMENT ON COLUMN public.contenidos.instagram_formato IS
  'NULL: video → reel, imagen → publicación. ''historia'': historia de Instagram. ''reel'' y ''publicacion'': piezas armadas '
  'desde un texto (se publican como reel e imagen). ''carrusel'': carrusel con las placas de imagenes.';
COMMENT ON COLUMN public.contenidos.imagenes IS
  'Placas del carrusel, en orden (instagram_formato = ''carrusel''). imagen_url es la primera.';

-- Vista previa desde la app (link firmado) de lo que arma la fábrica: contenidos-media/piezas/<contenido>/…
DROP POLICY IF EXISTS contenidos_media_piezas_select ON storage.objects;
CREATE POLICY contenidos_media_piezas_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'contenidos-media' AND (storage.foldername(name))[1] = 'piezas');
