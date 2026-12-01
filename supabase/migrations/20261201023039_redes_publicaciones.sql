-- Métricas por publicación de cada red, no por contenido (01/12/2026).
--
-- Reemplaza contenido_metricas (recién creada y vacía): las métricas ahora cubren todo lo que tiene la cuenta, también
-- lo que se sube desde el celular. redes_publicaciones guarda cada publicación (red + id en la red) y, si salió de
-- MR System, el contenido. redes_metricas guarda una foto por día de sus números. Las junta
-- _shared/redes-metricas.ts dos veces por día (cron redes-metricas).

drop view if exists public.contenido_metricas_ultimas;
drop table if exists public.contenido_metricas;

create table if not exists public.redes_publicaciones (
  red text not null check (red in ('instagram', 'facebook', 'tiktok', 'youtube', 'linkedin')),
  externo_id text not null,
  contenido_id uuid references public.contenidos(id) on delete set null,
  tipo text,
  url text,
  texto text,
  miniatura text,
  publicado_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (red, externo_id)
);
create index if not exists redes_publicaciones_fecha on public.redes_publicaciones (publicado_at desc);
create index if not exists redes_publicaciones_contenido on public.redes_publicaciones (contenido_id) where contenido_id is not null;

create table if not exists public.redes_metricas (
  red text not null,
  externo_id text not null,
  fecha date not null,
  vistas int,
  alcance int,
  me_gusta int,
  comentarios int,
  compartidos int,
  guardados int,
  interacciones int,
  datos jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (red, externo_id, fecha),
  foreign key (red, externo_id) references public.redes_publicaciones (red, externo_id) on delete cascade
);

alter table public.redes_publicaciones enable row level security;
alter table public.redes_metricas enable row level security;
drop policy if exists redes_publicaciones_select on public.redes_publicaciones;
create policy redes_publicaciones_select on public.redes_publicaciones for select to authenticated using (auth.uid() is not null);
drop policy if exists redes_metricas_select on public.redes_metricas;
create policy redes_metricas_select on public.redes_metricas for select to authenticated using (auth.uid() is not null);

-- Cada publicación con su última foto de números (para la pantalla de resultados).
create or replace view public.redes_resultados with (security_invoker = true) as
  select p.red, p.externo_id, p.contenido_id, p.tipo, p.url, p.texto, p.miniatura, p.publicado_at,
    m.fecha, m.vistas, m.alcance, m.me_gusta, m.comentarios, m.compartidos, m.guardados, m.interacciones,
    c.titulo as contenido_titulo, c.notas_internas as contenido_notas
  from public.redes_publicaciones p
  left join lateral (
    select * from public.redes_metricas m where m.red = p.red and m.externo_id = p.externo_id order by m.fecha desc limit 1
  ) m on true
  left join public.contenidos c on c.id = p.contenido_id;

grant select on public.redes_publicaciones, public.redes_metricas, public.redes_resultados to authenticated;
