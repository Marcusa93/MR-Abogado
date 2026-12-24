-- Feed ordenado (24/12/2026): cada reel tiene dos portadas y sale con la que contrasta con la pieza anterior.
ALTER TABLE public.contenidos
  ADD COLUMN IF NOT EXISTS portada_alt text,
  ADD COLUMN IF NOT EXISTS portada_cara text CHECK (portada_cara IN ('imagen', 'azul'));
COMMENT ON COLUMN public.contenidos.portada_alt IS 'La otra portada del reel (imagen_url es la que sale). Ver _shared/portadas.ts.';
COMMENT ON COLUMN public.contenidos.portada_cara IS 'Cara de imagen_url: imagen o azul.';
