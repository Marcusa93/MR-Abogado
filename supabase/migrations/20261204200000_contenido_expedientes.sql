-- Expediente de cada pieza de contenido (constitución audiovisual, arts. 16 y 24: docs/contenidos/) y motivo de
-- descarte de propuestas y piezas, para que las propuestas siguientes aprendan de lo que Marco no quiso.
-- La fábrica (reels-fabrica) escribe el expediente con service role; el equipo de editorial lo lee.

create table if not exists public.contenido_expedientes (
  id uuid primary key default gen_random_uuid(),
  contenido_id uuid references public.contenidos(id) on delete cascade,
  propuesta_id uuid references public.contenido_propuestas(id) on delete set null,
  formato text not null,
  material text,
  frase_central text,
  normas jsonb not null default '[]'::jsonb,
  textos jsonb,
  auditorias jsonb not null default '[]'::jsonb,
  veredicto text not null default 'sin_auditar'
    check (veredicto in ('aprobada', 'corregir', 'bloqueada', 'sin_auditar')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.contenido_expedientes is
  'Expediente de producción de cada pieza: material, frase central, normas consultadas, textos finales y rondas de auditoría independiente.';

create index if not exists idx_contenido_expedientes_contenido on public.contenido_expedientes (contenido_id);
create index if not exists idx_contenido_expedientes_propuesta on public.contenido_expedientes (propuesta_id);
create index if not exists idx_contenido_expedientes_creado on public.contenido_expedientes (created_at desc);

alter table public.contenido_expedientes enable row level security;

drop policy if exists contenido_expedientes_select on public.contenido_expedientes;
create policy contenido_expedientes_select on public.contenido_expedientes
  for select to authenticated using (public.can_access_editorial());
-- Sin políticas de escritura: solo el service role (la fábrica).

-- Motivo de descarte en un toque (Telegram y Contenidos).
alter table public.contenido_propuestas add column if not exists motivo_descarte text
  check (motivo_descarte is null or motivo_descarte in ('tema', 'texto', 'imagen', 'repetido', 'momento', 'otro'));
alter table public.contenidos add column if not exists motivo_descarte text
  check (motivo_descarte is null or motivo_descarte in ('tema', 'texto', 'imagen', 'repetido', 'momento', 'otro'));

comment on column public.contenido_propuestas.motivo_descarte is
  'Por qué se descartó: tema, texto, imagen, repetido, momento u otro. Las propuestas nuevas lo leen (últimos 30 días).';
comment on column public.contenidos.motivo_descarte is
  'Por qué se descartó o archivó la pieza: tema, texto, imagen, repetido, momento u otro.';

-- Anotar el motivo después de descartar (el aviso de Contenidos lo pide al toque): la propuesta ya está 'descartada'.
-- Las que se mandaron a la fábrica (en_cola, en_fabrica, hecha) siguen sin poder tocarse desde el navegador.
drop policy if exists contenido_propuestas_update on public.contenido_propuestas;
create policy contenido_propuestas_update on public.contenido_propuestas
  for update to authenticated
  using (auth.uid() is not null and estado in ('propuesta', 'descartada'))
  with check (auth.uid() is not null and estado in ('propuesta', 'descartada', 'en_cola'));
