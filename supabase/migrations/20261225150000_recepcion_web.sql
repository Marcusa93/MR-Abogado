-- Recepción de la web con nombre y WhatsApp primero (25/12/2026, pedido de Marco).
--
-- marcorossi.com.ar/contanos-tu-caso pide nombre y WhatsApp antes de escuchar el caso, y la persona lo cuenta por
-- escrito o por audio. Cada recepción queda acá desde el primer paso, así las que se cortan a la mitad no se pierden.
-- La escribe solo la edge function ingesta-web (service role); la consulta se crea con el primer mensaje.
-- El código (MR-XXXXX) lo manda la persona por WhatsApp: si llega desde el mismo número, el equipo lo marca confirmado.
create table if not exists public.recepciones_web (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  codigo text not null unique,
  nombre text not null check (char_length(nombre) between 2 and 120),
  telefono text not null check (char_length(telefono) between 8 and 40),
  acepto_at timestamptz not null default now(),
  atribucion jsonb,
  consulta_id uuid references public.consultas(id) on delete cascade,
  mensajes jsonb not null default '[]'::jsonb,
  datos jsonb not null default '{}'::jsonb,
  -- audio transcripto que la persona todavía no envió: { ruta, mime, bytes, segundos, texto, subido_at }
  audio_pendiente jsonb,
  audios_subidos int not null default 0,
  completa_at timestamptz,
  -- aviso al equipo de que quedó a medias
  avisada_at timestamptz,
  confirmado_at timestamptz,
  confirmado_por uuid references public.profiles(id) on delete set null
);

create index if not exists recepciones_web_consulta_idx on public.recepciones_web (consulta_id);
create index if not exists recepciones_web_abiertas_idx on public.recepciones_web (updated_at) where completa_at is null;

alter table public.recepciones_web enable row level security;

drop policy if exists recepciones_web_select on public.recepciones_web;
create policy recepciones_web_select on public.recepciones_web
  for select to authenticated
  using (consulta_id is not null
    and public.current_user_role() = any (array['ADMIN', 'ABOGADO', 'SECRETARIA', 'DIRECTOR', 'COLABORADOR']));

revoke all on public.recepciones_web from anon, authenticated;
grant select on public.recepciones_web to authenticated;

-- El equipo solo puede marcar (o desmarcar) el número como confirmado.
create or replace function public.recepcion_confirmar(p_id uuid, p_confirmar boolean default true)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null
     or coalesce(public.current_user_role() = any (array['ADMIN', 'ABOGADO', 'SECRETARIA', 'DIRECTOR', 'COLABORADOR']), false) is not true then
    raise exception 'Sin permiso para confirmar';
  end if;
  update public.recepciones_web
     set confirmado_at = case when p_confirmar then now() end,
         confirmado_por = case when p_confirmar then auth.uid() end
   where id = p_id and consulta_id is not null;
  if not found then raise exception 'Recepción inexistente'; end if;
end;
$$;

revoke all on function public.recepcion_confirmar(uuid, boolean) from public, anon;
grant execute on function public.recepcion_confirmar(uuid, boolean) to authenticated;

-- El bucket tiene que aceptar los formatos con que graban los navegadores (sin sacar ninguno de los que ya acepta).
update storage.buckets
   set allowed_mime_types = array(select distinct unnest(allowed_mime_types || array['audio/webm', 'audio/mp4', 'audio/ogg']))
 where id = 'adjuntos' and allowed_mime_types is not null;

comment on table public.recepciones_web is
  'Conversaciones de marcorossi.com.ar/contanos-tu-caso. Nombre y WhatsApp declarados por la persona; confirmado_at = el código llegó por WhatsApp desde ese número.';
