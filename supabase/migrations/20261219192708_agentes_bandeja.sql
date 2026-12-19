-- Agentes del estudio (19/12/2026, pedido de Marco: «IA agéntica trabajando en el estudio»).
--
-- La edge function `agentes` corre sola (cron) y hace dos cosas:
--   1. lo interno y reversible lo hace directo (ej. el plazo de confianza alta se vuelve tarea del responsable);
--   2. lo demás lo deja como PROPUESTA en esta bandeja: cerrar o reprogramar tareas vencidas, plazos dudosos,
--      mensajes a consultas o clientes, recordatorios de cobro. Nada sale hacia afuera sin que una persona apruebe.
-- Aprobar o descartar pasa por agente_resolver(), que ejecuta la propuesta con los permisos de quien la aprueba.
-- Los mensajes de WhatsApp no se mandan solos: al aprobar, la pantalla abre WhatsApp con el texto.

CREATE TABLE public.agente_propuestas (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agente          text NOT NULL CHECK (agente IN ('guardia', 'tareas', 'seguimiento', 'cobranza', 'informe', 'recepcion')),
  tipo            text NOT NULL CHECK (tipo IN ('plazo', 'cerrar_tarea', 'reprogramar_tarea', 'reasignar_tarea', 'mensaje', 'aviso')),
  titulo          text NOT NULL,
  detalle         text NOT NULL DEFAULT '',
  -- plazo: {notif_id, fecha_vencimiento, titulo_tarea, asignado_a}
  -- cerrar_tarea: {tarea_id}; reprogramar_tarea: {tarea_id, fecha}; reasignar_tarea: {tarea_id, asignado_a}
  -- mensaje: {canal:'whatsapp', telefono, texto}
  payload         jsonb NOT NULL DEFAULT '{}'::jsonb,
  expediente_id   uuid REFERENCES public.expedientes(id) ON DELETE CASCADE,
  consulta_id     uuid REFERENCES public.consultas(id) ON DELETE CASCADE,
  cliente_id      uuid REFERENCES public.clientes(id) ON DELETE CASCADE,
  -- quién la tiene que resolver (dirección ve todas)
  destinatario_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  -- 1 urgente · 2 normal · 3 cuando se pueda
  prioridad       smallint NOT NULL DEFAULT 2 CHECK (prioridad BETWEEN 1 AND 3),
  estado          text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aprobada', 'descartada', 'vencida')),
  -- evita duplicados entre corridas (ej. 'cerrar_tarea:<id>')
  clave           text NOT NULL UNIQUE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  resuelta_at     timestamptz,
  resuelta_por    uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resultado       text
);

CREATE INDEX idx_agente_propuestas_pendientes ON public.agente_propuestas (destinatario_id, prioridad, created_at)
  WHERE estado = 'pendiente';

ALTER TABLE public.agente_propuestas ENABLE ROW LEVEL SECURITY;

CREATE POLICY agente_propuestas_select ON public.agente_propuestas FOR SELECT TO authenticated
  USING (public.is_director() OR destinatario_id = auth.uid());
-- Las crea solo la edge function (service role); se resuelven con agente_resolver().
REVOKE ALL ON public.agente_propuestas FROM anon;
GRANT SELECT ON public.agente_propuestas TO authenticated;

DROP TRIGGER IF EXISTS audit_row_change ON public.agente_propuestas;
CREATE TRIGGER audit_row_change AFTER INSERT OR UPDATE OR DELETE ON public.agente_propuestas
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

-- Cada corrida de un agente (para el vigía y para ver qué hizo).
CREATE TABLE public.agente_corridas (
  id          bigserial PRIMARY KEY,
  agente      text NOT NULL,
  inicio      timestamptz NOT NULL DEFAULT now(),
  fin         timestamptz,
  hecho       jsonb NOT NULL DEFAULT '{}'::jsonb,
  error       text
);
CREATE INDEX idx_agente_corridas ON public.agente_corridas (agente, inicio DESC);
ALTER TABLE public.agente_corridas ENABLE ROW LEVEL SECURITY;
CREATE POLICY agente_corridas_select ON public.agente_corridas FOR SELECT TO authenticated USING (public.is_director());
REVOKE ALL ON public.agente_corridas FROM anon;
GRANT SELECT ON public.agente_corridas TO authenticated;

-- Aprobar o descartar una propuesta. p_texto: el mensaje corregido (tipo mensaje) o una nota.
CREATE OR REPLACE FUNCTION public.agente_resolver(p_id uuid, p_aprobar boolean, p_texto text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  p   public.agente_propuestas;
  yo  uuid := auth.uid();
  res text := NULL;
  tid uuid;
  nid uuid;
  plazo jsonb;
BEGIN
  SELECT * INTO p FROM public.agente_propuestas WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Propuesta inexistente'; END IF;
  IF NOT (public.is_director() OR p.destinatario_id = yo) THEN RAISE EXCEPTION 'No te corresponde esta propuesta'; END IF;
  IF p.estado <> 'pendiente' THEN RETURN jsonb_build_object('ok', true, 'estado', p.estado, 'ya_resuelta', true); END IF;

  IF NOT p_aprobar THEN
    UPDATE public.agente_propuestas SET estado = 'descartada', resuelta_at = now(), resuelta_por = yo, resultado = p_texto WHERE id = p_id;
    IF p.tipo = 'plazo' THEN
      nid := (p.payload->>'notif_id')::uuid;
      UPDATE public.sae_notificaciones SET plazo_sugerido = plazo_sugerido || '{"estado":"descartado"}'::jsonb WHERE id = nid;
    END IF;
    RETURN jsonb_build_object('ok', true, 'estado', 'descartada');
  END IF;

  IF p.tipo = 'plazo' THEN
    nid := (p.payload->>'notif_id')::uuid;
    SELECT plazo_sugerido INTO plazo FROM public.sae_notificaciones WHERE id = nid;
    IF plazo IS NULL OR plazo->>'estado' <> 'pendiente' THEN
      res := 'El plazo ya estaba resuelto';
    ELSE
      INSERT INTO public.tareas (titulo, descripcion, fecha_vencimiento, es_plazo_judicial, expediente_id, asignado_a, asignados,
                                 estado, prioridad, created_by, etiquetas)
      VALUES (p.payload->>'titulo_tarea', p.detalle, (p.payload->>'fecha_vencimiento')::date, true, p.expediente_id,
              COALESCE((p.payload->>'asignado_a')::uuid, yo), ARRAY[COALESCE((p.payload->>'asignado_a')::uuid, yo)],
              'PENDIENTE', 'ALTA', yo, ARRAY['agente'])
      RETURNING id INTO tid;
      UPDATE public.sae_notificaciones SET plazo_sugerido = plazo_sugerido || '{"estado":"confirmado"}'::jsonb WHERE id = nid;
      res := 'Tarea creada';
    END IF;
  ELSIF p.tipo = 'cerrar_tarea' THEN
    UPDATE public.tareas SET estado = 'COMPLETADA', completada_at = now(), completada_por = yo
     WHERE id = (p.payload->>'tarea_id')::uuid AND estado IN ('PENDIENTE', 'EN_PROGRESO');
    res := 'Tarea completada';
  ELSIF p.tipo = 'reprogramar_tarea' THEN
    UPDATE public.tareas SET fecha_vencimiento = (p.payload->>'fecha')::date
     WHERE id = (p.payload->>'tarea_id')::uuid AND estado IN ('PENDIENTE', 'EN_PROGRESO');
    res := 'Tarea reprogramada al ' || to_char((p.payload->>'fecha')::date, 'DD/MM/YYYY');
  ELSIF p.tipo = 'reasignar_tarea' THEN
    UPDATE public.tareas SET asignado_a = (p.payload->>'asignado_a')::uuid, asignados = ARRAY[(p.payload->>'asignado_a')::uuid]
     WHERE id = (p.payload->>'tarea_id')::uuid AND estado IN ('PENDIENTE', 'EN_PROGRESO');
    res := 'Tarea reasignada';
  ELSIF p.tipo = 'mensaje' THEN
    -- El envío lo hace la persona (se abre WhatsApp con el texto). Acá queda el texto final.
    IF p_texto IS NOT NULL AND length(trim(p_texto)) > 0 THEN
      UPDATE public.agente_propuestas SET payload = payload || jsonb_build_object('texto', p_texto) WHERE id = p_id;
    END IF;
    IF p.consulta_id IS NOT NULL THEN
      UPDATE public.consultas SET recordatorio_enviado_at = now() WHERE id = p.consulta_id;
    END IF;
    res := 'Mensaje listo para mandar';
  ELSE
    res := 'Visto';
  END IF;

  UPDATE public.agente_propuestas SET estado = 'aprobada', resuelta_at = now(), resuelta_por = yo, resultado = res WHERE id = p_id;
  RETURN jsonb_build_object('ok', true, 'estado', 'aprobada', 'resultado', res);
END;
$$;

REVOKE ALL ON FUNCTION public.agente_resolver(uuid, boolean, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.agente_resolver(uuid, boolean, text) TO authenticated;

-- Crons de la function `agentes` (hora UTC; Argentina = UTC-3).
DO $$
DECLARE j text;
BEGIN
  FOREACH j IN ARRAY ARRAY['agentes-guardia-madrugada', 'agentes-guardia-manana', 'agentes-tareas', 'agentes-seguimiento'] LOOP
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = j) THEN PERFORM cron.unschedule(j); END IF;
  END LOOP;
END $$;

-- Guardia procesal: después de cada control del casillero SAE (03:15 y 11:30 UTC).
SELECT cron.schedule('agentes-guardia-madrugada', '50 3 * * *', $cron$
  SELECT net.http_post(url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/agentes',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"action":"guardia"}'::jsonb, timeout_milliseconds := 60000);
$cron$);
SELECT cron.schedule('agentes-guardia-manana', '5 12 * * *', $cron$
  SELECT net.http_post(url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/agentes',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"action":"guardia"}'::jsonb, timeout_milliseconds := 60000);
$cron$);
-- Ordenador de tareas: días hábiles 07:15 (Argentina), antes del resumen diario de Telegram.
SELECT cron.schedule('agentes-tareas', '15 10 * * 1-5', $cron$
  SELECT net.http_post(url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/agentes',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"action":"tareas"}'::jsonb, timeout_milliseconds := 120000);
$cron$);
-- Seguimiento de consultas y cobranza: días hábiles 09:30 (Argentina).
SELECT cron.schedule('agentes-seguimiento', '30 12 * * 1-5', $cron$
  SELECT net.http_post(url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/agentes',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"action":"seguimiento"}'::jsonb, timeout_milliseconds := 120000);
$cron$);
