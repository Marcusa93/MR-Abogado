-- Texto de los PDF adjuntos a las actuaciones del SAE (en general, escritos de las partes).
--
-- Se extrae una sola vez y queda guardado: la IA resume la actuación con ese texto
-- (sae_movements.ai_summary) y Expediente LM lo lee cuando una pregunta necesita el detalle.
-- No se vuelve a procesar salvo que se pida. Lo escribe solo la edge function expediente-lm.

CREATE TABLE public.sae_documento_textos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expediente_id  uuid NOT NULL REFERENCES public.expedientes(id) ON DELETE CASCADE,
  movement_id    uuid NOT NULL REFERENCES public.sae_movements(id) ON DELETE CASCADE,
  file_name      text NOT NULL,
  -- ok: hay texto · sin_texto: PDF escaneado o vacío · no_pdf: otro formato · error: no se pudo bajar o leer
  estado         text NOT NULL CHECK (estado IN ('ok', 'sin_texto', 'no_pdf', 'error')),
  texto          text,
  paginas        integer,
  caracteres     integer,
  error          text,
  -- texto: capa de texto del PDF · ocr: transcripto por la IA desde la imagen (PDF escaneado)
  metodo         text CHECK (metodo IN ('texto', 'ocr')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (movement_id, file_name)
);

CREATE INDEX idx_sae_documento_textos_expediente ON public.sae_documento_textos (expediente_id);

ALTER TABLE public.sae_documento_textos ENABLE ROW LEVEL SECURITY;

CREATE POLICY sae_documento_textos_select ON public.sae_documento_textos
  FOR SELECT TO authenticated
  USING (public.can_view_expediente(expediente_id));
-- Sin INSERT/UPDATE/DELETE para usuarios: solo service role.

COMMENT ON TABLE public.sae_documento_textos IS
  'Texto extraído una vez de los PDF adjuntos a actuaciones SAE. Base del resumen de la actuación y de Expediente LM.';

-- Cuándo se leyeron los adjuntos de la actuación (null = todavía no).
ALTER TABLE public.sae_movements ADD COLUMN IF NOT EXISTS docs_leidos_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_sae_movements_docs_pendientes
  ON public.sae_movements (expediente_id, fecha DESC)
  WHERE tiene_documentos AND docs_leidos_at IS NULL;
