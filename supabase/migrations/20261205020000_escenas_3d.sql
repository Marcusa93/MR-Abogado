-- Universo «Escenario» (fase 3 de la constitución audiovisual): antes de animar, cada escena se modela en Blender en la
-- VPS ('modelando') y sus cuadros se visten con IA ('vistiendo'); después sigue como siempre ('animando').
ALTER TABLE public.video_animaciones DROP CONSTRAINT IF EXISTS video_animaciones_estado_check;
ALTER TABLE public.video_animaciones ADD CONSTRAINT video_animaciones_estado_check
  CHECK (estado IN ('modelando', 'vistiendo', 'animando', 'enviado', 'error'));
