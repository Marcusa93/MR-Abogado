-- Las miniaturas de lo publicado (redes/<red>/<id>.jpg, _shared/redes-metricas.ts) se ven en Contenidos › Resultados.
-- Mismo permiso de lectura que las otras carpetas del bucket (banco, historias, piezas, reels).
DROP POLICY IF EXISTS contenidos_media_redes_select ON storage.objects;
CREATE POLICY contenidos_media_redes_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'contenidos-media' AND (storage.foldername(name))[1] = 'redes');
