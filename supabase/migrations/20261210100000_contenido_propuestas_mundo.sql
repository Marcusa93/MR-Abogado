-- Mundo de cada propuesta del feed (10/12/2026, Marco: «ordená los criterios para que se usen los mundos que tenemos»).
-- La semana tipo reparte los mundos (_shared/mundos-core.ts) y la cola fabrica cada propuesta con el suyo:
-- 'eslegal' → video universo stickman, 'archivo' → video universo archivo. Los capítulos de Martín siguen en `serie`.
alter table public.contenido_propuestas add column if not exists mundo text;
alter table public.contenido_propuestas drop constraint if exists contenido_propuestas_mundo_check;
alter table public.contenido_propuestas add constraint contenido_propuestas_mundo_check
  check (mundo is null or mundo in ('eslegal', 'archivo'));
