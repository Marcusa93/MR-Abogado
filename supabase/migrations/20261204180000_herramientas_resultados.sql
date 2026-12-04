-- Medir «Sellá tu prueba» (la herramienta de /herramientas y la extensión de Chrome y Edge): de dónde sale cada
-- informe, cuántos se sellan también en Bitcoin y cuántas consultas trae la extensión y en qué terminan.
-- informes_integridad.origen: 'web' | 'extension' (null en los anteriores al 04/12/2026). Las consultas de la
-- extensión se reconocen por consultas.origen_web->>'fuente' = 'extension'.

alter table public.informes_integridad
  add column if not exists origen text check (origen is null or origen in ('web', 'extension'));

create index if not exists informes_integridad_creado_idx on public.informes_integridad (creado);

create or replace function public.herramientas_resultados(dias integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  desde timestamptz := now() - make_interval(days => greatest(1, least(coalesce(dias, 30), 365)));
  r jsonb;
begin
  if not public.can_access_editorial() then
    raise exception 'Sin acceso a contenidos' using errcode = '42501';
  end if;

  with inf as (
    select coalesce(origen, 'sin_dato') as origen, tipo, ots is not null as btc, ots_bloque is not null as btc_ok, creado
      from informes_integridad
     where creado >= desde
  ), con as (
    select c.id, c.estado,
           exists (select 1 from adjuntos a where a.consulta_id = c.id and a.tipo_mime = 'application/zip'
                     and a.descripcion like 'Paquete sellado de la extensión%') as con_paquete
      from consultas c
     where c.created_at >= desde
       and c.deleted_at is null
       and c.origen_web->>'fuente' = 'extension'
  )
  select jsonb_build_object(
    'dias', extract(day from now() - desde)::int,
    'informes', (select count(*) from inf),
    'por_origen', coalesce((select jsonb_object_agg(origen, n) from (select origen, count(*) n from inf group by 1) x), '{}'::jsonb),
    'por_tipo', coalesce((select jsonb_object_agg(tipo, n) from (select tipo, count(*) n from inf group by 1) x), '{}'::jsonb),
    'con_bitcoin', (select count(*) from inf where btc),
    'bitcoin_confirmados', (select count(*) from inf where btc_ok),
    'por_semana', coalesce((select jsonb_agg(s order by s->>'semana') from (
        select jsonb_build_object(
                 'semana', to_char(date_trunc('week', creado at time zone 'America/Argentina/Buenos_Aires'), 'YYYY-MM-DD'),
                 'web', count(*) filter (where origen = 'web'),
                 'extension', count(*) filter (where origen = 'extension'),
                 'sin_dato', count(*) filter (where origen = 'sin_dato')) s
          from inf group by date_trunc('week', creado at time zone 'America/Argentina/Buenos_Aires')) x), '[]'::jsonb),
    'consultas_extension', (select count(*) from con),
    'consultas_con_paquete', (select count(*) from con where con_paquete),
    'consultas_por_estado', coalesce((select jsonb_object_agg(estado, n) from (select estado, count(*) n from con group by 1) x), '{}'::jsonb)
  ) into r;
  return r;
end;
$$;

revoke all on function public.herramientas_resultados(integer) from public, anon;
grant execute on function public.herramientas_resultados(integer) to authenticated;
