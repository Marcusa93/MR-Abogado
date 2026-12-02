-- Cómo nos conoció cada consulta (02/12/2026). `canal` dice por dónde entró (presencial, teléfono, turno, web) y en la
-- agenda se usa para el tipo de reunión, así que no sirve para saber si el contenido trae clientes. `origen` lo elige
-- quien carga la consulta; ingesta-web lo completa desde origen_web.fuente (utm_source o referrer del sitio).

ALTER TABLE public.consultas ADD COLUMN IF NOT EXISTS origen text;

ALTER TABLE public.consultas DROP CONSTRAINT IF EXISTS consultas_origen_check;
ALTER TABLE public.consultas ADD CONSTRAINT consultas_origen_check CHECK (origen IS NULL OR origen IN (
  'instagram', 'facebook', 'tiktok', 'youtube', 'linkedin', 'google', 'ia', 'sitio', 'whatsapp', 'recomendacion',
  'cliente', 'otro'
));

COMMENT ON COLUMN public.consultas.origen IS
  'Cómo nos conoció: instagram, facebook, tiktok, youtube, linkedin, google (buscadores), ia (ChatGPT y similares), sitio (entró directo a la web), whatsapp, recomendacion, cliente (ya era cliente), otro. Lo carga el equipo; ingesta-web lo completa desde origen_web.fuente.';

CREATE INDEX IF NOT EXISTS consultas_origen_idx ON public.consultas (origen, created_at DESC) WHERE origen IS NOT NULL;

-- Lo que ya se sabía: las recomendaciones cargadas como canal «referido» y lo que trajo la web.
UPDATE public.consultas SET origen = 'recomendacion' WHERE origen IS NULL AND canal = 'referido';
UPDATE public.consultas SET origen = CASE lower(origen_web->>'fuente')
    WHEN 'instagram' THEN 'instagram'
    WHEN 'facebook' THEN 'facebook'
    WHEN 'linkedin' THEN 'linkedin'
    WHEN 'youtube' THEN 'youtube'
    WHEN 'whatsapp' THEN 'whatsapp'
    WHEN 'google' THEN 'google'
    WHEN 'bing' THEN 'google'
    WHEN 'duckduckgo' THEN 'google'
    WHEN 'chatgpt' THEN 'ia'
    WHEN 'perplexity' THEN 'ia'
    WHEN 'directo' THEN 'sitio'
    ELSE NULL END
  WHERE origen IS NULL AND origen_web ? 'fuente';
