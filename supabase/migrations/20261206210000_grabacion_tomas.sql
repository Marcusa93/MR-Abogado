-- Tomas de un guion para grabar (06/12/2026): Marco responde al guion con cada toma y la fábrica las une en un reel.
-- Una fila por toma (la última que llega con ese número reemplaza a la anterior). Solo la usan las functions.
create table if not exists public.grabacion_tomas (
  id uuid primary key default gen_random_uuid(),
  guion_id uuid not null references public.contenidos(id) on delete cascade,
  numero int not null check (numero between 1 and 30),
  tipo text not null check (tipo in ('gancho', 'explicacion', 'cierre', 'apoyo')),
  path text not null,
  segundos numeric,
  armado_at timestamptz,
  created_at timestamptz not null default now(),
  unique (guion_id, numero)
);
alter table public.grabacion_tomas enable row level security;
comment on table public.grabacion_tomas is 'Tomas de un guion para grabar: telegram-contenido-webhook las guarda y reels-fabrica armar_tomas las une.';
