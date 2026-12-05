-- Anuncios de Meta (05/12/2026, pedido de Marco): promocionar en Instagram publicaciones que ya salieron.
-- El sistema propone (las que mejor anduvieron sin pagar), Marco aprueba una por una (Telegram o Contenidos ›
-- Resultados) y recién ahí se crea el anuncio en su cuenta publicitaria. Nunca se pasa del tope mensual.
-- Los montos van en la moneda de la cuenta publicitaria (anuncios_config.moneda, la completa la verificación).

create table if not exists public.anuncios_config (
  id int primary key default 1 check (id = 1),
  tope_mes numeric not null default 0,              -- 0 = no se gasta nada
  presupuesto_diario numeric not null default 3000,
  dias int not null default 5 check (dias between 1 and 30),
  edad_min int not null default 25 check (edad_min between 18 and 65),
  edad_max int not null default 65 check (edad_max between 18 and 65),
  objetivo text not null default 'alcance' check (objetivo in ('alcance', 'interaccion')),
  propuestas_semana int not null default 2 check (propuestas_semana between 0 and 7),
  moneda text not null default 'ARS',
  cuenta_nombre text,
  geo_key text,                                     -- clave de Meta de la provincia de Tucumán
  geo_nombre text,
  verificado_at timestamptz,
  verificacion jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
insert into public.anuncios_config (id) values (1) on conflict do nothing;

create table if not exists public.anuncios (
  id uuid primary key default gen_random_uuid(),
  externo_id text not null,                         -- id de la publicación de Instagram
  contenido_id uuid references public.contenidos(id) on delete set null,
  titulo text,
  url text,
  miniatura text,
  motivo text,                                      -- por qué se propone (números de la publicación)
  objetivo text not null default 'alcance' check (objetivo in ('alcance', 'interaccion')),
  presupuesto_diario numeric not null,
  dias int not null check (dias between 1 and 30),
  edad_min int not null default 25,
  edad_max int not null default 65,
  estado text not null default 'propuesto'
    check (estado in ('propuesto', 'creando', 'activo', 'pausado', 'terminado', 'descartado', 'error')),
  error text,
  campaign_id text,
  adset_id text,
  creative_id text,
  ad_id text,
  inicio_at timestamptz,
  fin_at timestamptz,
  gasto numeric not null default 0,
  alcance int not null default 0,
  impresiones int not null default 0,
  interacciones int not null default 0,
  visitas_perfil int not null default 0,
  metricas jsonb,
  metricas_at timestamptz,
  aprobado_por uuid references auth.users(id),
  aprobado_at timestamptz,
  telegram_message_id bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists anuncios_estado_idx on public.anuncios (estado);
create index if not exists anuncios_externo_idx on public.anuncios (externo_id);

alter table public.anuncios enable row level security;
alter table public.anuncios_config enable row level security;

-- Lo ve quien ve Contenidos; todo cambio pasa por las functions (que controlan que sea Marco y el tope).
drop policy if exists anuncios_select on public.anuncios;
create policy anuncios_select on public.anuncios for select to authenticated using (public.can_access_editorial());
drop policy if exists anuncios_config_select on public.anuncios_config;
create policy anuncios_config_select on public.anuncios_config for select to authenticated using (public.can_access_editorial());
-- La configuración (tope, presupuesto, público) la cambia solo quien administra la caja.
drop policy if exists anuncios_config_update on public.anuncios_config;
create policy anuncios_config_update on public.anuncios_config for update to authenticated
  using (public.can_admin_caja()) with check (public.can_admin_caja());

-- Lo gastado y lo comprometido en el mes (hora de Argentina), en la moneda de la cuenta.
create or replace function public.anuncios_mes()
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select jsonb_build_object(
    'gastado', coalesce(sum(gasto) filter (where coalesce(aprobado_at, created_at) >= date_trunc('month', now() at time zone 'America/Argentina/Buenos_Aires') at time zone 'America/Argentina/Buenos_Aires'), 0),
    'comprometido', coalesce(sum(greatest(presupuesto_diario * dias - gasto, 0)) filter (where estado in ('creando', 'activo')), 0),
    'activos', count(*) filter (where estado = 'activo'),
    'propuestos', count(*) filter (where estado = 'propuesto')
  )
  from anuncios
  where public.can_access_editorial();
$$;
revoke all on function public.anuncios_mes() from public, anon;
grant execute on function public.anuncios_mes() to authenticated;
