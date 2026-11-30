-- Instagram (API con Instagram Login): publicación desde Contenidos y base del
-- webhook de mensajes directos y comentarios.
--
-- contenidos:
--   video_url               link público (o firmado) del video: se publica como reel.
--   publicar_hora           hora de Argentina para el cron instagram-programados (null = 10:00).
--   instagram_media_id      id de la publicación en Instagram (si está, no se vuelve a publicar).
--   instagram_error         último error al publicar. Mientras esté cargado, el cron no reintenta
--                           (así avisa una sola vez); guardar el contenido desde la app lo limpia.
--   instagram_container_id  contenedor de Instagram de un video que todavía se está procesando.
--   instagram_publicando_at marca de "publicando" (evita que el cron y el botón publiquen dos veces)
--                           y hora en que arrancó el intento.
--
-- instagram_conversaciones: una fila por persona que escribió a la cuenta. Guarda la última
--   respuesta automática para no responder dos veces en 24 h (DM o comentario).
-- instagram_eventos: ids de mensajes y comentarios ya procesados (Meta reintenta y duplica
--   avisos) y qué se hizo con cada uno. No guarda el texto: el extracto queda en la alerta.
--
-- Las tablas se escriben solo desde las edge functions (service role). Dirección y secretaría
-- las pueden leer.

ALTER TABLE public.contenidos
  ADD COLUMN IF NOT EXISTS video_url text,
  ADD COLUMN IF NOT EXISTS publicar_hora time,
  ADD COLUMN IF NOT EXISTS instagram_media_id text,
  ADD COLUMN IF NOT EXISTS instagram_error text,
  ADD COLUMN IF NOT EXISTS instagram_container_id text,
  ADD COLUMN IF NOT EXISTS instagram_publicando_at timestamptz;

ALTER TABLE public.contenidos DROP CONSTRAINT IF EXISTS contenidos_video_url_https;
ALTER TABLE public.contenidos
  ADD CONSTRAINT contenidos_video_url_https CHECK (video_url IS NULL OR video_url ~ '^https://');

COMMENT ON COLUMN public.contenidos.video_url IS
  'Link público o firmado del video (MP4/MOV). Si está, Instagram lo publica como reel.';
COMMENT ON COLUMN public.contenidos.publicar_hora IS
  'Hora de Argentina en que el cron instagram-programados publica el contenido. Null = 10:00.';
COMMENT ON COLUMN public.contenidos.instagram_media_id IS
  'Id de la publicación en Instagram. Si está cargado, el contenido ya se publicó ahí.';
COMMENT ON COLUMN public.contenidos.instagram_error IS
  'Último error al publicar en Instagram. El cron no reintenta mientras esté cargado.';

-- ── Conversaciones ──────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.instagram_conversaciones (
  cuenta_id               text NOT NULL,   -- id de la cuenta del estudio (entry.id del webhook)
  ig_user_id              text NOT NULL,   -- id de la persona en Instagram (IGSID)
  username                text,
  ultimo_mensaje_at       timestamptz,
  ultima_autorespuesta_at timestamptz,
  autorespuestas          integer NOT NULL DEFAULT 0,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cuenta_id, ig_user_id)
);

COMMENT ON TABLE public.instagram_conversaciones IS
  'Personas que escribieron o comentaron en el Instagram del estudio. ultima_autorespuesta_at evita responder dos veces en 24 h.';

CREATE TABLE IF NOT EXISTS public.instagram_eventos (
  id             text PRIMARY KEY,        -- 'mensaje:<mid>' o 'comentario:<id>'
  tipo           text NOT NULL CHECK (tipo IN ('mensaje', 'comentario')),
  cuenta_id      text NOT NULL,
  ig_user_id     text,
  username       text,
  palabras_clave text[] NOT NULL DEFAULT '{}',
  accion         text NOT NULL DEFAULT 'recibido' CHECK (accion IN (
                   'recibido', 'sin_palabras_clave', 'solo_alerta', 'en_seco',
                   'autorespuesta', 'ya_respondido', 'sin_conexion', 'error')),
  error          text,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_instagram_eventos_created_at ON public.instagram_eventos (created_at DESC);

COMMENT ON TABLE public.instagram_eventos IS
  'Mensajes y comentarios de Instagram ya procesados por el webhook (deduplicación) y qué se hizo con cada uno. Sin el texto.';

ALTER TABLE public.instagram_conversaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instagram_eventos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS instagram_conversaciones_select ON public.instagram_conversaciones;
CREATE POLICY instagram_conversaciones_select ON public.instagram_conversaciones
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('DIRECTOR', 'SECRETARIA'));

DROP POLICY IF EXISTS instagram_eventos_select ON public.instagram_eventos;
CREATE POLICY instagram_eventos_select ON public.instagram_eventos
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('DIRECTOR', 'SECRETARIA'));

-- ── Respuesta automática: una por persona cada 24 h ─────────────────────────
-- Registra el mensaje y, si no se le respondió en las últimas 24 h, marca la respuesta
-- y devuelve true. Atómico: dos avisos simultáneos de Meta no responden dos veces.

CREATE OR REPLACE FUNCTION public.instagram_tomar_autorespuesta(
  p_cuenta_id text, p_ig_user_id text, p_username text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_ok boolean;
BEGIN
  INSERT INTO public.instagram_conversaciones (cuenta_id, ig_user_id, username, ultimo_mensaje_at)
  VALUES (p_cuenta_id, p_ig_user_id, p_username, now())
  ON CONFLICT (cuenta_id, ig_user_id) DO UPDATE
    SET username = COALESCE(EXCLUDED.username, instagram_conversaciones.username),
        ultimo_mensaje_at = now(),
        updated_at = now();

  UPDATE public.instagram_conversaciones
     SET ultima_autorespuesta_at = now(),
         autorespuestas = autorespuestas + 1,
         updated_at = now()
   WHERE cuenta_id = p_cuenta_id
     AND ig_user_id = p_ig_user_id
     AND (ultima_autorespuesta_at IS NULL OR ultima_autorespuesta_at < now() - interval '24 hours')
  RETURNING true INTO v_ok;

  RETURN COALESCE(v_ok, false);
END;
$$;

REVOKE ALL ON FUNCTION public.instagram_tomar_autorespuesta(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.instagram_tomar_autorespuesta(text, text, text) TO service_role;

-- ── Estado de la conexión para la pantalla de Contenidos ────────────────────
-- La cuenta de Instagram del estudio la conecta un director, pero la secretaría también
-- publica: social_connections solo deja ver la fila propia, así que la pantalla pregunta
-- por acá (sin el token). Prioriza la conexión propia y después la de un director.

CREATE OR REPLACE FUNCTION public.instagram_conexion_estado()
RETURNS TABLE (account_name text, expires_at timestamptz, propia boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT sc.account_name, sc.expires_at, (sc.user_id = auth.uid()) AS propia
  FROM public.social_connections sc
  JOIN public.profiles p ON p.id = sc.user_id
  WHERE sc.provider = 'instagram'
    AND public.current_user_role() IN ('DIRECTOR', 'SECRETARIA')
    AND (sc.user_id = auth.uid() OR (p.rol = 'DIRECTOR' AND p.activo))
  ORDER BY (sc.user_id = auth.uid()) DESC, sc.updated_at DESC
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.instagram_conexion_estado() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.instagram_conexion_estado() TO authenticated;
