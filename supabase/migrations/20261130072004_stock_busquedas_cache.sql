-- Caché de búsquedas en bancos de videos (Pixabay; Pexels cuando vuelva a dar claves).
-- Pixabay exige guardar cada búsqueda 24 horas y no repetirla en ese lapso. La usa reels-fabrica
-- (action 'stock', con service role); nadie más la lee ni la escribe.

CREATE TABLE IF NOT EXISTS public.stock_busquedas (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proveedor   text NOT NULL CHECK (proveedor IN ('pixabay', 'pexels')),
  clave       text NOT NULL,              -- consulta normalizada + parámetros
  resultado   jsonb NOT NULL,             -- candidatos ya resumidos
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stock_busquedas_clave ON public.stock_busquedas (proveedor, clave, created_at DESC);

ALTER TABLE public.stock_busquedas ENABLE ROW LEVEL SECURITY;
-- Sin políticas: solo service role.

-- Limpieza diaria de lo que pasó las 24 horas.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'stock-busquedas-limpiar') THEN
    PERFORM cron.unschedule('stock-busquedas-limpiar');
  END IF;
END $$;

SELECT cron.schedule('stock-busquedas-limpiar', '30 6 * * *',
  $cron$ DELETE FROM public.stock_busquedas WHERE created_at < now() - interval '2 days' $cron$);
