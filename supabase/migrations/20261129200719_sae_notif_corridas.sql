-- Registro de cada control del casillero electrónico (sae-poll-notificaciones).
-- El cron de pg_cron solo encola el pedido HTTP: que figure "succeeded" no dice si el control
-- funcionó. Esta tabla sí: la escribe la function al terminar (o al fallar).
CREATE TABLE IF NOT EXISTS public.sae_notif_corridas (
  id               bigserial PRIMARY KEY,
  origen           text NOT NULL CHECK (origen IN ('cron', 'manual')),
  profile_id       uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  inicio           timestamptz NOT NULL,
  fin              timestamptz NOT NULL DEFAULT now(),
  ok               boolean NOT NULL,
  perfiles         integer NOT NULL DEFAULT 0,
  nuevas           integer NOT NULL DEFAULT 0,
  revinculadas     integer NOT NULL DEFAULT 0,
  clasificadas     integer NOT NULL DEFAULT 0,
  errores          jsonb NOT NULL DEFAULT '[]'::jsonb,
  salteados        jsonb NOT NULL DEFAULT '[]'::jsonb,
  nota             text
);

CREATE INDEX IF NOT EXISTS sae_notif_corridas_fin_idx ON public.sae_notif_corridas (fin DESC);

ALTER TABLE public.sae_notif_corridas ENABLE ROW LEVEL SECURITY;

-- Todo el equipo puede ver si el rastreador funciona; escribe solo la function (service role).
DROP POLICY IF EXISTS sae_notif_corridas_select ON public.sae_notif_corridas;
CREATE POLICY sae_notif_corridas_select ON public.sae_notif_corridas
  FOR SELECT TO authenticated USING (true);
