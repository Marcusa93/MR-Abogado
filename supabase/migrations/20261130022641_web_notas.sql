-- Notas para la web (marcorossi.com.ar/notas).
--
-- La IA redacta notas cortas de divulgación ancladas en la normativa del estudio; a Marco le llegan
-- por Telegram con Publicar / Corregir / Descartar. Nada se publica sin su aprobación: pasar a
-- 'publicada' exige can_aprobar_editorial() (o el sistema, que lo hace solo cuando Marco toca
-- Publicar en el bot). La web lee las publicadas por la function pública web-notas-publicas.

CREATE TABLE IF NOT EXISTS public.web_notas (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug             text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  titulo           text NOT NULL,
  bajada           text,
  cuerpo           text NOT NULL,                      -- markdown
  area             text,                               -- slug del área en la web (laboral-y-art, civil-y-danos, ...)
  meta_title       text,
  meta_description text,
  faqs             jsonb NOT NULL DEFAULT '[]'::jsonb, -- [{ q, a }]
  fuentes          jsonb NOT NULL DEFAULT '[]'::jsonb, -- [{ norma, articulo }]
  tema             text,                               -- pedido o tema de origen
  propuesta_id     uuid REFERENCES public.editorial_propuestas(id) ON DELETE SET NULL,
  estado           text NOT NULL DEFAULT 'borrador'
                   CHECK (estado IN ('borrador', 'en_aprobacion', 'publicada', 'descartada')),
  alertas          jsonb NOT NULL DEFAULT '[]'::jsonb, -- avisos de confidencialidad o de fuentes
  correcciones     jsonb NOT NULL DEFAULT '[]'::jsonb, -- [{ at, texto }] pedidas por Marco
  modelo           text,
  publicada_at     timestamptz,
  aprobada_por     uuid REFERENCES public.profiles(id),
  created_by       uuid REFERENCES public.profiles(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.web_notas IS
  'Notas de divulgación para marcorossi.com.ar/notas. Solo Marco publica (can_aprobar_editorial). La web lee las publicadas con la function web-notas-publicas.';
CREATE INDEX IF NOT EXISTS idx_web_notas_estado ON public.web_notas(estado, publicada_at DESC);

DROP TRIGGER IF EXISTS trg_web_notas_updated_at ON public.web_notas;
CREATE TRIGGER trg_web_notas_updated_at
  BEFORE UPDATE ON public.web_notas
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Publicar (o tocar una ya publicada) es solo de quien aprueba el editorial.
CREATE OR REPLACE FUNCTION public.web_notas_control_publicacion()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN  -- sistema (bot de Telegram, functions)
    IF NEW.estado = 'publicada' AND NEW.publicada_at IS NULL THEN NEW.publicada_at := now(); END IF;
    RETURN NEW;
  END IF;
  IF (NEW.estado = 'publicada' OR (TG_OP = 'UPDATE' AND OLD.estado = 'publicada'))
     AND NOT public.can_aprobar_editorial() THEN
    RAISE EXCEPTION 'Solo Marco publica o modifica notas publicadas' USING ERRCODE = '42501';
  END IF;
  IF NEW.estado = 'publicada' THEN
    NEW.publicada_at := COALESCE(NEW.publicada_at, now());
    NEW.aprobada_por := COALESCE(NEW.aprobada_por, auth.uid());
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_web_notas_publicacion ON public.web_notas;
CREATE TRIGGER trg_web_notas_publicacion
  BEFORE INSERT OR UPDATE ON public.web_notas
  FOR EACH ROW EXECUTE FUNCTION public.web_notas_control_publicacion();

ALTER TABLE public.web_notas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS web_notas_ver ON public.web_notas;
DROP POLICY IF EXISTS web_notas_cargar ON public.web_notas;
DROP POLICY IF EXISTS web_notas_modificar ON public.web_notas;
CREATE POLICY web_notas_ver ON public.web_notas FOR SELECT USING (public.can_access_editorial());
CREATE POLICY web_notas_cargar ON public.web_notas FOR INSERT WITH CHECK (public.can_access_editorial());
CREATE POLICY web_notas_modificar ON public.web_notas FOR UPDATE
  USING (public.can_access_editorial()) WITH CHECK (public.can_access_editorial());
