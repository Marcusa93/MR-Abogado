-- Otras redes y métricas (01/12/2026).
--
-- contenido_redes: una fila por contenido y red fuera de Instagram (facebook, tiktok, youtube). Cuando un contenido
-- se publica en Instagram, instagram-programados lo publica también en las redes conectadas que acepten el formato,
-- salvo las que figuren en contenidos.redes_omitidas.
-- contenido_metricas: una foto por día de cada publicación (vistas, alcance, me gusta, comentarios, compartidos,
-- guardados), la junta el control diario de redes. redes_seguidores: seguidores por red y por día.
-- Escribe solo el service role; leen todos los usuarios con sesión, como contenidos.

alter table public.contenidos
  add column if not exists redes_omitidas text[] not null default '{}';

create table if not exists public.contenido_redes (
  id uuid primary key default gen_random_uuid(),
  contenido_id uuid not null references public.contenidos(id) on delete cascade,
  red text not null check (red in ('facebook', 'tiktok', 'youtube')),
  estado text not null default 'pendiente'
    check (estado in ('pendiente', 'procesando', 'publicado', 'error', 'omitido')),
  externo_id text,
  proceso_id text,
  url text,
  error text,
  intentos int not null default 0,
  tomado_at timestamptz,
  publicado_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (contenido_id, red)
);
create index if not exists contenido_redes_pendientes on public.contenido_redes (estado) where estado in ('pendiente', 'procesando');

create table if not exists public.contenido_metricas (
  contenido_id uuid not null references public.contenidos(id) on delete cascade,
  red text not null check (red in ('instagram', 'facebook', 'tiktok', 'youtube', 'linkedin')),
  fecha date not null,
  externo_id text,
  vistas int,
  alcance int,
  me_gusta int,
  comentarios int,
  compartidos int,
  guardados int,
  interacciones int,
  datos jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (contenido_id, red, fecha)
);
create index if not exists contenido_metricas_fecha on public.contenido_metricas (fecha desc);

create table if not exists public.redes_seguidores (
  red text not null,
  fecha date not null,
  cuenta text,
  seguidores int,
  publicaciones int,
  datos jsonb not null default '{}',
  primary key (red, fecha)
);

alter table public.contenido_redes enable row level security;
alter table public.contenido_metricas enable row level security;
alter table public.redes_seguidores enable row level security;

drop policy if exists contenido_redes_select on public.contenido_redes;
create policy contenido_redes_select on public.contenido_redes for select to authenticated
  using (exists (select 1 from public.contenidos c where c.id = contenido_id));
drop policy if exists contenido_metricas_select on public.contenido_metricas;
create policy contenido_metricas_select on public.contenido_metricas for select to authenticated
  using (exists (select 1 from public.contenidos c where c.id = contenido_id));
drop policy if exists redes_seguidores_select on public.redes_seguidores;
create policy redes_seguidores_select on public.redes_seguidores for select to authenticated
  using (auth.uid() is not null);

-- La última foto de cada publicación (para la pantalla de resultados).
create or replace view public.contenido_metricas_ultimas with (security_invoker = true) as
  select distinct on (contenido_id, red) *
  from public.contenido_metricas
  order by contenido_id, red, fecha desc;

grant select on public.contenido_redes, public.contenido_metricas, public.redes_seguidores,
  public.contenido_metricas_ultimas to authenticated;

-- Estado de todas las redes para la pantalla (sin los tokens): dirección y secretaría.
create or replace function public.redes_conexiones_estado()
returns table (provider text, account_name text, expires_at timestamptz, updated_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select distinct on (sc.provider) sc.provider, sc.account_name, sc.expires_at, sc.updated_at
  from public.social_connections sc
  join public.profiles p on p.id = sc.user_id
  where public.current_user_role() in ('DIRECTOR', 'SECRETARIA')
    and (sc.user_id = auth.uid() or (p.rol = 'DIRECTOR' and p.activo))
  order by sc.provider, (sc.user_id = auth.uid()) desc, sc.updated_at desc;
$$;
revoke all on function public.redes_conexiones_estado() from public, anon;
grant execute on function public.redes_conexiones_estado() to authenticated;

-- Métricas dos veces por día (7:00 y 20:00 de Argentina): la de la noche pisa la foto del día.
select cron.unschedule('redes-metricas') where exists (select 1 from cron.job where jobname = 'redes-metricas');
select cron.schedule('redes-metricas', '0 10,23 * * *', $cron$
  select net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/instagram-token-refresh',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"metricas": true}'::jsonb,
    timeout_milliseconds := 120000
  );
$cron$);
