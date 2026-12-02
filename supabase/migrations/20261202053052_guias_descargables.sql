-- Guías para descargar (02/12/2026): «comentá DIGITAL y te la mando». Las redacta web-notas (modo guia_generar) con
-- la normativa de la base, la fábrica de la VPS dibuja las páginas, Marco las aprueba por el bot de contenidos y
-- quedan en marcorossi.com.ar/guias. ManyChat pide el link a instagram-webhook con la palabra clave (guia_pedidos).
-- Formato de las páginas: supabase/functions/_shared/guias-core.ts.

CREATE TABLE IF NOT EXISTS public.web_guias (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug             text NOT NULL UNIQUE,
  titulo           text NOT NULL,
  bajada           text,
  publico          text NOT NULL DEFAULT 'clientes' CHECK (publico IN ('clientes', 'colegas')),
  area             text,
  palabra_clave    text NOT NULL CHECK (palabra_clave ~ '^[A-Z0-9]{3,15}$'),
  para_quien       text,
  paginas          jsonb NOT NULL DEFAULT '[]'::jsonb,
  caption_anuncio  text,
  prompt_imagen    text,
  meta_title       text,
  meta_description text,
  fuentes          jsonb NOT NULL DEFAULT '[]'::jsonb,
  alertas          jsonb NOT NULL DEFAULT '[]'::jsonb,
  tema             text,
  estado           text NOT NULL DEFAULT 'armando'
                   CHECK (estado IN ('armando', 'en_aprobacion', 'publicada', 'descartada', 'error')),
  error            text,
  imagenes         jsonb NOT NULL DEFAULT '[]'::jsonb,
  imagenes_nuevas  jsonb NOT NULL DEFAULT '[]'::jsonb,
  pdf_path         text,
  trabajo          text,
  contenido_id     uuid REFERENCES public.contenidos(id) ON DELETE SET NULL,
  correcciones     jsonb NOT NULL DEFAULT '[]'::jsonb,
  modelo           text,
  created_by       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  publicada_at     timestamptz
);

COMMENT ON TABLE public.web_guias IS
  'Guías para descargar (marcorossi.com.ar/guias). Las escribe web-notas (guia_*); publicar es solo de Marco, por el bot de contenidos.';
COMMENT ON COLUMN public.web_guias.palabra_clave IS
  'Lo que la gente comenta para recibirla (DIGITAL). Única entre las guías en aprobación o publicadas.';
COMMENT ON COLUMN public.web_guias.imagenes IS
  'Rutas en el bucket público web-guias, en orden: portada, páginas, cierre y, al final, la del anuncio de Instagram.';

-- Una palabra clave activa por guía (una descartada la libera).
CREATE UNIQUE INDEX IF NOT EXISTS web_guias_clave_activa ON public.web_guias (palabra_clave)
  WHERE estado IN ('armando', 'en_aprobacion', 'publicada');
CREATE INDEX IF NOT EXISTS web_guias_estado_idx ON public.web_guias (estado, created_at DESC);

DROP TRIGGER IF EXISTS trg_web_guias_updated_at ON public.web_guias;
CREATE TRIGGER trg_web_guias_updated_at
  BEFORE UPDATE ON public.web_guias
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Lo ve quien tiene acceso al editorial; todo cambio pasa por web-notas (service role), que controla que publicar
-- sea solo de Marco.
ALTER TABLE public.web_guias ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS web_guias_ver ON public.web_guias;
CREATE POLICY web_guias_ver ON public.web_guias FOR SELECT USING (public.can_access_editorial());

-- Cada pedido de una guía (ManyChat o la web).
CREATE TABLE IF NOT EXISTS public.guia_pedidos (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guia_id     uuid REFERENCES public.web_guias(id) ON DELETE CASCADE,
  clave       text NOT NULL,
  canal       text NOT NULL DEFAULT 'manychat',
  contacto_id text,
  usuario     text,
  nombre      text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS guia_pedidos_guia_idx ON public.guia_pedidos (guia_id, created_at DESC);
ALTER TABLE public.guia_pedidos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS guia_pedidos_ver ON public.guia_pedidos;
CREATE POLICY guia_pedidos_ver ON public.guia_pedidos FOR SELECT USING (public.can_access_editorial());
COMMENT ON TABLE public.guia_pedidos IS
  'Quién pidió cada guía (ManyChat llama a instagram-webhook con la palabra clave). Solo el usuario y el nombre de Instagram.';

-- Mensaje del bot de contenidos → guía (responder a la guía con correcciones).
CREATE TABLE IF NOT EXISTS public.guia_telegram (
  chat_id    bigint NOT NULL,
  message_id bigint NOT NULL,
  guia_id    uuid NOT NULL REFERENCES public.web_guias(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chat_id, message_id)
);
ALTER TABLE public.guia_telegram ENABLE ROW LEVEL SECURITY;

-- Bucket público: la web muestra las páginas y el PDF.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('web-guias', 'web-guias', true, 26214400, ARRAY['image/jpeg', 'image/png', 'application/pdf'])
ON CONFLICT (id) DO NOTHING;
