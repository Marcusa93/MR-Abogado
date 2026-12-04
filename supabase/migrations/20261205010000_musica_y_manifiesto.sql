-- Fase 2 de la constitución audiovisual (docs/contenidos/plan-constitucion.md):
-- 1) Música en el banco del estudio (tipo 'musica'): la fábrica elige la pista por las etiquetas de cada universo
--    (_shared/universos.ts) y la mezcla debajo de la voz en la VPS.
-- 2) El manifiesto de cada pieza (qué se ve, qué se dice y qué suena, plano por plano) queda en su expediente.

alter table public.banco_medios drop constraint if exists banco_medios_tipo_check;
alter table public.banco_medios add constraint banco_medios_tipo_check check (tipo in ('video', 'foto', 'musica'));

alter table public.contenido_expedientes add column if not exists universo text;
alter table public.contenido_expedientes add column if not exists manifiesto jsonb;

comment on column public.contenido_expedientes.manifiesto is
  'Manifiesto común de la pieza (_shared/manifiesto.ts): universo, frase central, planos con lo que se ve, se dice y se lee, música y fuentes.';
