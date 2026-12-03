-- Entrevista antes de escribir una guía: la IA lee el tema y la normativa que encontró y le hace a Marco de 3 a 5
-- preguntas (por el bot de contenidos o en Contenidos › Guías). Con sus respuestas («criterio del estudio») se escribe
-- la guía. Sirve también para las guías de legaltech (prompting, skills, herramientas combinadas, vibecoding), donde
-- casi nada sale de la normativa. Todo cambio pasa por web-notas (modos guia_*): la tabla solo se lee.
create table if not exists public.guia_entrevistas (
  id             uuid primary key default gen_random_uuid(),
  tema           text not null,
  publico        text check (publico in ('clientes', 'colegas')),
  palabra_clave  text,
  area           text,
  estilo_visual  text,
  enfoque        text check (enfoque in ('juridico', 'legaltech', 'mixto')),
  preguntas      jsonb not null default '[]'::jsonb,
  respuestas     text,
  estado         text not null default 'preguntando'
                 check (estado in ('preguntando', 'redactando', 'hecha', 'cancelada', 'error')),
  error          text,
  guia_id        uuid references public.web_guias(id) on delete set null,
  telegram_chat  bigint,
  telegram_msgs  bigint[] not null default '{}',
  created_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists guia_entrevistas_estado_idx on public.guia_entrevistas (estado, created_at desc);

alter table public.guia_entrevistas enable row level security;

drop policy if exists guia_entrevistas_select on public.guia_entrevistas;
create policy guia_entrevistas_select on public.guia_entrevistas for select
  using (public.can_access_editorial());

-- Lo que contestó Marco queda en la guía: las correcciones lo vuelven a usar.
alter table public.web_guias add column if not exists criterio text;
alter table public.web_guias add column if not exists enfoque text;
