-- Propuestas de piezas de Instagram, como las propuestas de Editorial: el sistema propone (lunes y jueves, o a
-- pedido) y nada se fabrica hasta que alguien la confirma en Contenidos o por Telegram. Al confirmar, la fábrica
-- (reels-fabrica, action 'pieza') arma la pieza y queda el borrador en contenidos con la fecha sugerida.
--
-- estado: 'propuesta' (esperando) → 'en_fabrica' (confirmada, se está armando) → 'hecha' (contenido listo)
--         'descartada' (no se hace; también las que vencen sin respuesta) · 'error' (no se pudo armar)
-- material: lo que se le pasa a la fábrica ("qué querés decir"), con los datos de la fuente.
-- fondos: candidatos de stock para elegir [{ proveedor, tipo: 'video'|'foto', id, url, miniatura, pagina, autor,
--         etiquetas }]. fondo: el elegido (null = el primero).
--
-- Escriben las edge functions (service role) y el equipo desde Contenidos (editar el material, la fecha o el
-- fondo, y descartar). Se lee igual que contenidos: cualquier usuario del equipo.

CREATE TABLE IF NOT EXISTS public.contenido_propuestas (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lote            text NOT NULL,
  origen          text NOT NULL DEFAULT 'auto' CHECK (origen IN ('auto', 'manual')),
  formato         text NOT NULL CHECK (formato IN ('historia', 'reel', 'publicacion', 'carrusel')),
  titulo          text NOT NULL,
  material        text NOT NULL,
  por_que         text,
  fuente          text,
  con_voz         boolean NOT NULL DEFAULT false,
  publicar_el     date,
  publicar_hora   time,
  busqueda        text,
  fondos          jsonb NOT NULL DEFAULT '[]'::jsonb,
  fondo           jsonb,
  estado          text NOT NULL DEFAULT 'propuesta'
                  CHECK (estado IN ('propuesta', 'en_fabrica', 'hecha', 'descartada', 'error')),
  contenido_id    uuid REFERENCES public.contenidos(id) ON DELETE SET NULL,
  error           text,
  decidido_por    uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  decidido_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_contenido_propuestas_estado ON public.contenido_propuestas (estado, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_contenido_propuestas_contenido ON public.contenido_propuestas (contenido_id);

ALTER TABLE public.contenido_propuestas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS contenido_propuestas_select ON public.contenido_propuestas;
CREATE POLICY contenido_propuestas_select ON public.contenido_propuestas
  FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);

-- Editar material, fecha, voz o fondo, o descartar, mientras sigue siendo propuesta. Confirmar ("Hacer") va por la
-- edge function, que es la que pasa a 'en_fabrica'.
DROP POLICY IF EXISTS contenido_propuestas_update ON public.contenido_propuestas;
CREATE POLICY contenido_propuestas_update ON public.contenido_propuestas
  FOR UPDATE TO authenticated
  USING (auth.uid() IS NOT NULL AND estado = 'propuesta')
  WITH CHECK (auth.uid() IS NOT NULL AND estado IN ('propuesta', 'descartada'));

-- De dónde salió el fondo de cada pieza ('pixabay:video:123'), para no repetir el mismo en semanas seguidas.
ALTER TABLE public.contenidos ADD COLUMN IF NOT EXISTS fondo_stock text;
COMMENT ON COLUMN public.contenidos.fondo_stock IS
  'Fondo de stock de la pieza (proveedor:tipo:id). La fábrica no repite uno usado en los últimos 45 días.';

COMMENT ON TABLE public.contenido_propuestas IS
  'Propuestas de piezas de Instagram (reels-fabrica action proponer). Nada se fabrica hasta confirmarlas.';
