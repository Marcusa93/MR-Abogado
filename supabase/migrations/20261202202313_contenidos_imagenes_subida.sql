-- Imágenes que se adjuntan a un contenido desde la app (LinkedIn, Instagram, ideas): contenidos-media/images/.
-- El bucket es privado y no tenía permiso de subida para esa carpeta: «Adjuntar imagen» fallaba siempre (02/12/2026).
-- La app las ve con links firmados (rutaReelEnStorage) y las functions las firman al publicar.

DROP POLICY IF EXISTS contenidos_media_images_insert ON storage.objects;
CREATE POLICY contenidos_media_images_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'contenidos-media' AND (storage.foldername(name))[1] = 'images' AND auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS contenidos_media_images_select ON storage.objects;
CREATE POLICY contenidos_media_images_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'contenidos-media' AND (storage.foldername(name))[1] = 'images');
