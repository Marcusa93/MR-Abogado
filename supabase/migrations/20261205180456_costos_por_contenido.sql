-- Costo de cada pieza de Contenidos (05/12/2026, pedido de Marco).
-- reels-fabrica anota en cada fila de llm_costos la pieza que la generó (textos, auditoría, dibujos, animaciones,
-- voz de ElevenLabs y placa de video de Modal). La pantalla suma por pieza con costos_contenidos().

alter table public.llm_costos add column if not exists contenido_id uuid references public.contenidos(id) on delete set null;
create index if not exists llm_costos_contenido_idx on public.llm_costos (contenido_id) where contenido_id is not null;

create or replace function public.costos_contenidos(ids uuid[])
returns table (contenido_id uuid, total_usd numeric, detalle jsonb)
language sql
stable
security definer
set search_path to 'public'
as $$
  with filas as (
    select l.contenido_id,
           case
             when l.uso = 'voz-elevenlabs' then 'Voz'
             when l.uso = 'gpu-modal' then 'Placa de video'
             when l.uso like 'animar-%' then 'Animaciones'
             when l.uso like 'imagen-ia-%' then 'Dibujos'
             else 'Textos y auditoría'
           end as grupo,
           coalesce(l.costo_usd, 0) as usd
      from llm_costos l
     where public.can_access_editorial()
       and l.contenido_id = any(ids)
  ), grupos as (
    select contenido_id, grupo, sum(usd) as usd from filas group by 1, 2
  )
  select contenido_id,
         round(sum(usd)::numeric, 3) as total_usd,
         jsonb_object_agg(grupo, round(usd::numeric, 3)) as detalle
    from grupos
   group by contenido_id;
$$;

revoke all on function public.costos_contenidos(uuid[]) from public, anon;
grant execute on function public.costos_contenidos(uuid[]) to authenticated;
