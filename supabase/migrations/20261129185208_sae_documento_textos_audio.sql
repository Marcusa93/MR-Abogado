-- Expediente LM: las transcripciones de audio y video de audiencias se guardan como texto de la actuación.
ALTER TABLE public.sae_documento_textos DROP CONSTRAINT IF EXISTS sae_documento_textos_metodo_check;
ALTER TABLE public.sae_documento_textos
  ADD CONSTRAINT sae_documento_textos_metodo_check CHECK (metodo IN ('texto', 'ocr', 'audio'));
