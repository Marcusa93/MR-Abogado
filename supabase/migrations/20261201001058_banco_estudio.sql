-- Banco del estudio: videos y fotos propios (la oficina, Tribunales por fuera, manos firmando, el Código) para los
-- fondos de las piezas, las escenas del video largo y las tomas de apoyo. La fábrica busca acá primero y después en
-- los bancos de stock.
--
-- Se sube desde Contenidos («Banco del estudio»): reels-fabrica action 'banco_subida' crea la fila y el link de
-- subida (contenidos-media/banco/<id>.<ext>); action 'banco_etiquetar' pide la miniatura a la VPS y una IA que mira
-- la imagen escribe la descripción y las etiquetas (castellano e inglés) y avisa si se ve alguien reconocible o un
-- texto legible (apto = false: no se usa hasta que el equipo lo revise).
--
-- estado: 'subiendo' → 'etiquetando' → 'listo' | 'error'.

CREATE TABLE IF NOT EXISTS public.banco_medios (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo            text NOT NULL CHECK (tipo IN ('video', 'foto')),
  ruta            text NOT NULL UNIQUE,
  miniatura       text,
  nombre          text,
  descripcion     text,
  etiquetas       text[] NOT NULL DEFAULT '{}',
  apto            boolean NOT NULL DEFAULT true,
  motivo_no_apto  text,
  estado          text NOT NULL DEFAULT 'subiendo' CHECK (estado IN ('subiendo', 'etiquetando', 'listo', 'error')),
  error           text,
  duracion        numeric,
  ancho           integer,
  alto            integer,
  usos            integer NOT NULL DEFAULT 0,
  ultimo_uso      timestamptz,
  subido_por      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);

CREATE INDEX IF NOT EXISTS idx_banco_medios_activos ON public.banco_medios (tipo) WHERE deleted_at IS NULL AND estado = 'listo';
CREATE INDEX IF NOT EXISTS idx_banco_medios_etiquetas ON public.banco_medios USING gin (etiquetas);

ALTER TABLE public.banco_medios ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS banco_medios_select ON public.banco_medios;
CREATE POLICY banco_medios_select ON public.banco_medios
  FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL AND deleted_at IS NULL);

-- El equipo corrige etiquetas, marca apto o no apto y da de baja (deleted_at). Crear va por la edge function.
DROP POLICY IF EXISTS banco_medios_update ON public.banco_medios;
CREATE POLICY banco_medios_update ON public.banco_medios
  FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);

-- Miniaturas y archivos del banco: link firmado desde la app.
DROP POLICY IF EXISTS contenidos_media_banco_select ON storage.objects;
CREATE POLICY contenidos_media_banco_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'contenidos-media' AND (storage.foldername(name))[1] = 'banco');

COMMENT ON TABLE public.banco_medios IS
  'Banco del estudio: videos y fotos propios para los fondos de las piezas (la fábrica los busca antes que el stock).';
