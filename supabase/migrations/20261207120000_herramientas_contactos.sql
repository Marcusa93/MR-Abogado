-- «Sellá tu prueba»: base de contactos (07/12/2026, pedido de Marco: quedarse con los mails).
-- Cada pedido de «Tu informe y qué hacer ahora» queda registrado (finalidad informada: mandar el informe y poder
-- contactar a la persona por esa prueba). `novedades` es la casilla aparte y sin marcar: solo a esos se les pueden
-- mandar novedades del estudio, y cada mail lleva la baja (baja_token → baja_at, novedades = false).
-- Lo escribe ingesta-web (service role); lo lee quien tiene acceso a contenidos.
create table if not exists public.herramientas_contactos (
  id uuid primary key default gen_random_uuid(),
  email text not null check (length(email) <= 254),
  numero text,
  tipo_informe text,
  origen text check (origen is null or origen in ('web', 'extension')),
  novedades boolean not null default false,
  baja_token uuid not null default gen_random_uuid() unique,
  baja_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists herramientas_contactos_email_idx on public.herramientas_contactos (lower(email));
create index if not exists herramientas_contactos_creado_idx on public.herramientas_contactos (created_at);

alter table public.herramientas_contactos enable row level security;
drop policy if exists herramientas_contactos_ver on public.herramientas_contactos;
create policy herramientas_contactos_ver on public.herramientas_contactos
  for select to authenticated using (public.can_access_editorial());

comment on table public.herramientas_contactos is
  'Mails de quienes pidieron el informe de «Sellá tu prueba». novedades: aceptó recibir novedades (casilla aparte). Base a inscribir ante la AAIP (Ley 25.326).';

-- Resumen para Contenidos › Resultados: suma contactos, novedades y bajas a herramientas_resultados.
create or replace function public.herramientas_contactos_resumen(dias integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  desde timestamptz := now() - make_interval(days => greatest(1, least(coalesce(dias, 30), 365)));
begin
  if not public.can_access_editorial() then
    raise exception 'Sin acceso a contenidos' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'pedidos', (select count(*) from herramientas_contactos where created_at >= desde),
    'mails', (select count(distinct lower(email)) from herramientas_contactos where created_at >= desde),
    'novedades', (select count(distinct lower(email)) from herramientas_contactos where created_at >= desde and novedades and baja_at is null),
    'total_mails', (select count(distinct lower(email)) from herramientas_contactos),
    'total_novedades', (select count(distinct lower(email)) from herramientas_contactos c where novedades and baja_at is null
                         and not exists (select 1 from herramientas_contactos b where lower(b.email) = lower(c.email) and b.baja_at is not null)),
    'bajas', (select count(distinct lower(email)) from herramientas_contactos where baja_at is not null)
  );
end;
$$;
revoke all on function public.herramientas_contactos_resumen(integer) from public, anon;
grant execute on function public.herramientas_contactos_resumen(integer) to authenticated;
