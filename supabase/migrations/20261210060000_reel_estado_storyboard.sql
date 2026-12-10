-- reels-fabrica marca reel_estado = 'storyboard' mientras un video del Escenario espera el OK del storyboard
-- (pedirStoryboard), pero el CHECK no lo aceptaba: el update fallaba sin aviso y la pieza seguía en 'procesando'
-- («Fabricándose») aunque esperaba a Marco (informe de flujos de Contenidos, 10/12/2026).
ALTER TABLE public.contenidos DROP CONSTRAINT IF EXISTS contenidos_reel_estado_check;
ALTER TABLE public.contenidos
  ADD CONSTRAINT contenidos_reel_estado_check CHECK (reel_estado IS NULL OR reel_estado IN ('guion', 'storyboard', 'procesando', 'listo', 'error'));

-- Las que ya están esperando su storyboard pasan al estado correcto.
UPDATE public.contenidos c SET reel_estado = 'storyboard'
  FROM public.video_storyboards s
  WHERE s.contenido_id = c.id AND s.estado IN ('esperando', 'corrigiendo') AND c.reel_estado = 'procesando';
