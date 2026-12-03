-- Estado del sistema de contenidos, para el cuadro de Contenidos › Resultados: qué falló, qué vence, el cupo de
-- YouTube del mes, la cola de la fábrica y lo gastado en IA para contenidos. llm_costos no tiene políticas de lectura,
-- por eso va por una función que controla el acceso a Editorial.
create or replace function public.contenidos_estado()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  inicio_mes timestamptz := date_trunc('month', now() at time zone 'America/Argentina/Buenos_Aires') at time zone 'America/Argentina/Buenos_Aires';
  r jsonb;
begin
  if not public.can_access_editorial() then
    raise exception 'Sin acceso a contenidos' using errcode = '42501';
  end if;

  with costos as (
    select case
             when uso like 'animar-%' then 'Animaciones (video)'
             when uso like 'imagen-ia-%' then 'Dibujos'
             when uso like 'reels-fabrica-banco%' then 'Banco de fotos'
             when uso like 'linkedin-%' then 'LinkedIn'
             when uso like 'web-notas%' then 'Notas y guías'
             else 'Textos de piezas'
           end as grupo,
           costo_usd
      from llm_costos
     where created_at >= inicio_mes
       and (uso like 'reels-fabrica%' or uso like 'animar-%' or uso like 'imagen-ia-%' or uso like 'linkedin-%'
            or uso like 'web-notas%' or uso like 'guion-reel%' or uso like 'contenido%')
  )
  select jsonb_build_object(
    'gasto_mes', coalesce((select round(sum(costo_usd)::numeric, 2) from costos), 0),
    'gasto_por_grupo', coalesce((select jsonb_agg(g order by (g->>'usd')::numeric desc) from (
        select jsonb_build_object('grupo', grupo, 'usd', round(sum(costo_usd)::numeric, 2), 'llamadas', count(*)) g
          from costos group by grupo) x), '[]'::jsonb),
    'gasto_mes_ia_total', coalesce((select round(sum(costo_usd)::numeric, 2) from llm_costos where created_at >= inicio_mes), 0),
    'piezas_mes', (select count(*) from contenidos where created_at >= inicio_mes and categoria = 'instagram'
                     and reel_estado in ('listo', 'procesando') and deleted_at is null),
    'conexiones', coalesce((select jsonb_agg(jsonb_build_object('red', provider, 'cuenta', account_name, 'vence', expires_at))
                              from (select distinct on (provider) provider, account_name, expires_at
                                      from social_connections order by provider, expires_at desc nulls first) s), '[]'::jsonb),
    'youtube_mes', (select count(*) from contenido_redes where red = 'youtube' and estado in ('publicado', 'procesando')
                      and created_at >= inicio_mes),
    'youtube_tope', 10,
    'cola', jsonb_build_object(
      'en_cola', (select count(*) from contenido_propuestas where estado = 'en_cola'),
      'en_fabrica', (select count(*) from contenido_propuestas where estado = 'en_fabrica'),
      'trabadas', (select count(*) from contenido_propuestas where estado = 'en_fabrica' and updated_at < now() - interval '40 minutes'),
      'armando', (select count(*) from contenidos where reel_estado = 'procesando' and deleted_at is null),
      'armando_viejas', (select count(*) from contenidos where reel_estado = 'procesando' and deleted_at is null
                           and updated_at < now() - interval '40 minutes')
    ),
    'fallas', coalesce((select jsonb_agg(f order by f->>'cuando' desc) from (
        select jsonb_build_object('tipo', 'pieza', 'id', id, 'titulo', titulo,
                                  'error', coalesce(instagram_error, 'La fábrica no pudo armarla'), 'cuando', updated_at) f
          from contenidos
         where deleted_at is null and estado not in ('archivado', 'publicado')
           and (reel_estado = 'error' or instagram_error is not null)
           and updated_at > now() - interval '14 days'
        union all
        select jsonb_build_object('tipo', 'red', 'id', c.id, 'titulo', c.titulo, 'red', cr.red,
                                  'error', coalesce(cr.error, 'No se pudo publicar'), 'cuando', cr.updated_at)
          from contenido_redes cr join contenidos c on c.id = cr.contenido_id
         where cr.estado = 'error' and cr.updated_at > now() - interval '14 days'
        union all
        select jsonb_build_object('tipo', 'propuesta', 'id', id, 'titulo', titulo,
                                  'error', coalesce(error, 'No se pudo armar'), 'cuando', updated_at)
          from contenido_propuestas
         where estado = 'error' and updated_at > now() - interval '14 days'
        limit 30) x), '[]'::jsonb),
    'metricas_ultima', (select max(updated_at) from redes_metricas),
    'publicadas_semana', (select count(*) from contenidos where estado = 'publicado' and deleted_at is null
                            and publicar_el >= (now() at time zone 'America/Argentina/Buenos_Aires')::date - 7)
  ) into r;
  return r;
end;
$$;

revoke all on function public.contenidos_estado() from public, anon;
grant execute on function public.contenidos_estado() to authenticated;

-- Modo sábado: aprobar una propuesta suelta la deja en la cola (como «Aprobar todas»), para que la fábrica las arme de
-- a poco en vez de todas juntas.
drop policy if exists contenido_propuestas_update on public.contenido_propuestas;
create policy contenido_propuestas_update on public.contenido_propuestas for update
  using (auth.uid() is not null and estado = 'propuesta')
  with check (auth.uid() is not null and estado = any (array['propuesta', 'descartada', 'en_cola']));
