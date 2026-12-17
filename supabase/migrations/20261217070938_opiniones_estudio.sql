-- Opiniones de clientes y consultantes sobre el estudio (17/12/2026).
-- Llegan desde marcorossi.com.ar/opinar (web, presencial con el QR de la oficina, después de una herramienta
-- gratis o de una consulta) por ingesta-web, tipo «opinion». Marco decide cuáles se publican en la web:
-- solo las que la persona autorizó, y con su nombre de pila y la inicial del apellido.
-- La web lee las publicadas por ingesta-web (tipo «opiniones_publicadas»), con el secreto de la ingesta.
create table if not exists public.opiniones_estudio (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  origen text not null default 'web' check (origen in ('web', 'presencial', 'herramienta', 'consulta', 'curso', 'otro')),
  estrellas int not null check (estrellas between 1 and 5),
  texto text check (char_length(texto) <= 2000),
  nombre text not null check (char_length(nombre) between 1 and 120),
  contacto text check (char_length(contacto) <= 200),
  autoriza_publicar boolean not null default false,
  estado text not null default 'nueva' check (estado in ('nueva', 'publicada', 'oculta')),
  revisada_por uuid references public.profiles(id),
  revisada_at timestamptz,
  constraint opiniones_publica_con_permiso check (estado <> 'publicada' or autoriza_publicar)
);

create index if not exists opiniones_estudio_estado_idx on public.opiniones_estudio (estado, created_at desc);

alter table public.opiniones_estudio enable row level security;

-- Las ve y las publica dirección (ADMIN o DIRECTOR). Las altas entran solo por ingesta-web (service role).
drop policy if exists opiniones_estudio_select on public.opiniones_estudio;
create policy opiniones_estudio_select on public.opiniones_estudio
  for select to authenticated using (public.is_admin());

drop policy if exists opiniones_estudio_update on public.opiniones_estudio;
create policy opiniones_estudio_update on public.opiniones_estudio
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

comment on table public.opiniones_estudio is
  'Opiniones sobre el estudio desde marcorossi.com.ar/opinar. Se publican en la web solo con autoriza_publicar y estado publicada.';
