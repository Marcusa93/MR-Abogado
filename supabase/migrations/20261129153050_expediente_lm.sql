-- Expediente LM: conversación por expediente (docs/expediente-lm-entrega-1.md).
--
-- Un hilo por expediente, compartido con quienes lo pueden ver. Es registro del trámite:
-- no se borran mensajes. Los mensajes del asistente y el estado de sus acciones los escribe
-- solo la edge function `expediente-lm` (service role); el usuario solo inserta los suyos.

CREATE TABLE public.expediente_lm_mensajes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expediente_id  uuid NOT NULL REFERENCES public.expedientes(id) ON DELETE CASCADE,
  -- null en los mensajes del asistente
  autor_id       uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  rol            text NOT NULL CHECK (rol IN ('usuario', 'asistente')),
  contenido      text NOT NULL CHECK (length(contenido) <= 20000),
  -- ref citada en el texto → fuente. {"A12": {"tipo": "actuacion", "id": "<uuid>"}}
  citas          jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- lo que hizo el asistente: [{tipo, estado: hecha|deshecha|error, resumen, registro_id, previo?}]
  acciones       jsonb NOT NULL DEFAULT '[]'::jsonb,
  modelo         text,
  uso            jsonb,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (rol <> 'usuario' OR autor_id IS NOT NULL)
);

CREATE INDEX idx_expediente_lm_mensajes_hilo
  ON public.expediente_lm_mensajes (expediente_id, created_at);

ALTER TABLE public.expediente_lm_mensajes ENABLE ROW LEVEL SECURITY;

CREATE POLICY expediente_lm_mensajes_select ON public.expediente_lm_mensajes
  FOR SELECT TO authenticated
  USING (public.can_view_expediente(expediente_id));

CREATE POLICY expediente_lm_mensajes_insert_propio ON public.expediente_lm_mensajes
  FOR INSERT TO authenticated
  WITH CHECK (
    rol = 'usuario'
    AND autor_id = auth.uid()
    AND public.can_view_expediente(expediente_id)
  );
-- Sin UPDATE ni DELETE para usuarios: el hilo no se reescribe.

COMMENT ON TABLE public.expediente_lm_mensajes IS
  'Expediente LM: conversación con el proceso, por expediente. Registro del trámite; no se borra.';

-- Vista del expediente que prefiere cada usuario.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS vista_expediente text NOT NULL DEFAULT 'clasica'
  CHECK (vista_expediente IN ('lm', 'clasica'));

COMMENT ON COLUMN public.profiles.vista_expediente IS
  'Vista del expediente: lm (Expediente LM) o clasica (pestañas).';
