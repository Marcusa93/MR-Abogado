-- Costo real de cada llamada a modelos de IA (OpenRouter y Whisper), por uso.
-- Lo escribe _shared/openrouter.ts (fetchOpenRouter / registrarCosto) con service role.
-- Separada de llm_call_log a propósito: esa tabla cuenta llamadas para el límite por usuario.
CREATE TABLE IF NOT EXISTS public.llm_costos (
  id              bigserial PRIMARY KEY,
  uso             text NOT NULL,
  modelo          text,
  costo_usd       numeric(12, 6),
  tokens_entrada  integer,
  tokens_salida   integer,
  tokens_cache    integer,
  ms              integer,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS llm_costos_created_at_idx ON public.llm_costos (created_at DESC);
CREATE INDEX IF NOT EXISTS llm_costos_uso_idx ON public.llm_costos (uso, created_at DESC);

-- Solo service role (sin políticas): no hay datos de clientes, pero tampoco es para todo el equipo.
ALTER TABLE public.llm_costos ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.llm_costos IS 'Costo por llamada a IA (USD), por uso. Ver _shared/openrouter.ts.';
