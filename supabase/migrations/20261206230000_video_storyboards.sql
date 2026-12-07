-- Storyboard de cada video del Escenario antes de producirlo (06/12/2026, pedido de Marco: «antes de hacer el video
-- mandame con el guion el storyboard»). reels-fabrica escribe el mundo 3D, la fábrica de contenidos saca un cuadro por
-- plano y arma las páginas; Marco aprueba (se produce ese mismo mundo), corrige (el director lo rehace) o descarta.
create table if not exists public.video_storyboards (
  id uuid primary key default gen_random_uuid(),
  contenido_id uuid not null unique references public.contenidos(id) on delete cascade,
  version int not null default 1,
  estado text not null default 'armando'
    check (estado in ('armando', 'esperando', 'corrigiendo', 'aprobado', 'descartado', 'error')),
  -- Lo que hace falta para producir: guion, material, fuentes, frase central, serie y autor.
  datos jsonb not null,
  mundo jsonb not null,
  cuadros jsonb not null default '[]',
  segundos jsonb not null default '[]',
  paginas text[] not null default '{}',
  pdf text,
  correcciones jsonb not null default '[]',
  error text,
  telegram_chat bigint,
  telegram_msgs bigint[] not null default '{}',
  decidido_por uuid references public.profiles(id),
  decidido_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.video_storyboards enable row level security;
create policy video_storyboards_ver on public.video_storyboards for select to authenticated
  using (exists (select 1 from public.contenidos c where c.id = contenido_id));
comment on table public.video_storyboards is 'Storyboard de un video del Escenario esperando el OK de Marco (reels-fabrica, bot de contenidos sb_*).';
