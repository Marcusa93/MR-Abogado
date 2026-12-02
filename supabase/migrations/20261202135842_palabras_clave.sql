-- Palabras clave de Instagram (02/12/2026): «comentá X y te lo mando». Se manejan desde Contenidos › Palabras clave:
-- cada palabra manda una guía, una nota de la web, un link o un texto propio, y se prende o se apaga cuando se quiere.
-- ManyChat tiene una sola automatización que le pasa a instagram-webhook lo que comentó la persona; el sistema decide
-- (_shared/palabras-core.ts). Una guía publicada activa su palabra sola.

CREATE TABLE IF NOT EXISTS public.palabras_clave (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clave       text NOT NULL CHECK (clave ~ '^[A-Z0-9]{2,15}$'),
  tipo        text NOT NULL CHECK (tipo IN ('guia', 'nota', 'link', 'texto')),
  guia_id     uuid REFERENCES public.web_guias(id) ON DELETE CASCADE,
  nota_id     uuid REFERENCES public.web_notas(id) ON DELETE CASCADE,
  url         text CHECK (url IS NULL OR url ~ '^https://'),
  titulo      text,          -- cómo se nombra lo que se manda («la guía de prueba digital»)
  mensaje     text,          -- texto propio; en tipo 'texto' es todo el mensaje
  activa      boolean NOT NULL DEFAULT true,
  hasta       date,          -- opcional: se apaga sola después de este día
  created_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (tipo = 'guia' AND guia_id IS NOT NULL) OR (tipo = 'nota' AND nota_id IS NOT NULL)
    OR (tipo = 'link' AND url IS NOT NULL) OR (tipo = 'texto' AND length(trim(coalesce(mensaje, ''))) > 0)
  )
);

COMMENT ON TABLE public.palabras_clave IS
  'Palabras que la gente comenta en Instagram y lo que el sistema le manda por privado (ManyChat → instagram-webhook). Una activa por palabra.';

CREATE UNIQUE INDEX IF NOT EXISTS palabras_clave_activa ON public.palabras_clave (clave) WHERE activa;

DROP TRIGGER IF EXISTS trg_palabras_clave_updated_at ON public.palabras_clave;
CREATE TRIGGER trg_palabras_clave_updated_at
  BEFORE UPDATE ON public.palabras_clave
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.palabras_clave ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS palabras_clave_ver ON public.palabras_clave;
DROP POLICY IF EXISTS palabras_clave_cargar ON public.palabras_clave;
DROP POLICY IF EXISTS palabras_clave_modificar ON public.palabras_clave;
DROP POLICY IF EXISTS palabras_clave_borrar ON public.palabras_clave;
CREATE POLICY palabras_clave_ver ON public.palabras_clave FOR SELECT USING (public.can_access_editorial());
CREATE POLICY palabras_clave_cargar ON public.palabras_clave FOR INSERT WITH CHECK (public.can_access_editorial());
CREATE POLICY palabras_clave_modificar ON public.palabras_clave FOR UPDATE
  USING (public.can_access_editorial()) WITH CHECK (public.can_access_editorial());
CREATE POLICY palabras_clave_borrar ON public.palabras_clave FOR DELETE USING (public.can_access_editorial());

-- Los pedidos quedan con la palabra que respondió y lo que escribió la persona (para ver qué comentan).
ALTER TABLE public.guia_pedidos ADD COLUMN IF NOT EXISTS palabra_id uuid REFERENCES public.palabras_clave(id) ON DELETE SET NULL;
ALTER TABLE public.guia_pedidos ADD COLUMN IF NOT EXISTS texto text;
COMMENT ON COLUMN public.guia_pedidos.texto IS 'Lo que comentó la persona (hasta 300 caracteres), si ManyChat lo manda.';
CREATE INDEX IF NOT EXISTS guia_pedidos_palabra_idx ON public.guia_pedidos (palabra_id, created_at DESC);

-- Las guías ya no reservan la palabra por su cuenta: la palabra vive en palabras_clave al publicarse.
DROP INDEX IF EXISTS public.web_guias_clave_activa;
