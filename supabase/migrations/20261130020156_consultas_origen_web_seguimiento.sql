-- Origen web de las consultas y mails automáticos a consultantes.
--
--   origen_web: de dónde llegó la persona al sitio (campo `atribucion` que manda
--     el sitio a ingesta-web): {fuente, referrer, entrada, utm_source,
--     utm_medium, utm_campaign, boton}. Se fija al crear la consulta; si la
--     novedad se suma a una consulta existente, se conserva el que ya tenía.
--   seguimiento_web_enviado_at: cuándo seguimiento-web le mandó a la persona el
--     mail de seguimiento (mensajes del formulario sin respuesta).
--   resena_pedida_at: cuándo pedido-resena le pidió la reseña en Google.
--
-- Aplicar ANTES de publicar ingesta-web: la función lee origen_web.

ALTER TABLE public.consultas
  ADD COLUMN IF NOT EXISTS origen_web jsonb,
  ADD COLUMN IF NOT EXISTS seguimiento_web_enviado_at timestamptz,
  ADD COLUMN IF NOT EXISTS resena_pedida_at timestamptz;

ALTER TABLE public.consultas DROP CONSTRAINT IF EXISTS consultas_origen_web_objeto;
ALTER TABLE public.consultas ADD CONSTRAINT consultas_origen_web_objeto
  CHECK (origen_web IS NULL OR jsonb_typeof(origen_web) = 'object');

COMMENT ON COLUMN public.consultas.origen_web IS
  'Atribución del sitio web: {fuente, referrer, entrada, utm_source, utm_medium, utm_campaign, boton}. La carga ingesta-web.';
COMMENT ON COLUMN public.consultas.seguimiento_web_enviado_at IS
  'Cuándo se mandó el mail de seguimiento del formulario web (edge function seguimiento-web).';
COMMENT ON COLUMN public.consultas.resena_pedida_at IS
  'Cuándo se pidió la reseña en Google (edge function pedido-resena, cron o botón de dirección).';
