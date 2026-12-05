-- Semana tipo del feed (05/12/2026): martes y viernes, un capítulo 3D de «Los casos de Martín». La propuesta es un
-- reel con serie = 'martin' y se fabrica como video del Escenario (reels-fabrica, hacerPropuesta → video).
alter table public.contenido_propuestas add column if not exists serie text check (serie in ('martin'));
