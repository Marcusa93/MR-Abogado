-- Lo necesario para volver a producir un capítulo 3D tal cual (reels-fabrica action 'reproducir', 08/12/2026):
-- guion, material, fuentes, serie, autor y el mundo que escribió el director.
alter table public.contenido_expedientes add column if not exists produccion jsonb;
comment on column public.contenido_expedientes.produccion is
  'Capítulos 3D: { version, autor, g, material, fuentes, frase_central, serie, mundo, guardado_at } para reproducir sin IA de texto';
