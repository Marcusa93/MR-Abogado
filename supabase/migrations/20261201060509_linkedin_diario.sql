-- LinkedIn diario de Marco (perfil personal, primera persona). El post vive en contenidos (categoria 'linkedin',
-- estado, publicar_el 09:00); acá va lo propio del circuito. Ver supabase/functions/_shared/linkedin-diario.ts.
--
--   linkedin_posts     de dónde salió cada post (origen, tema, fuente para no repetir, material para corregir)
--                      y su publicación (lock, intentos, error, id del post en LinkedIn).
--   linkedin_telegram  qué mensaje del bot corresponde a qué post: responder a un mensaje lo corrige
--                      (contenido_id null: es el pedido de material de '/linkedin', y la respuesta arma uno nuevo).
--
-- Crons (linkedin-publish, x-cron-secret):
--   linkedin-diario      7:30 AR de lunes a viernes: arma el post del día y se lo manda a Marco para aprobar.
--   linkedin-programados cada 5 min de 9:00 a 13:55 AR, lunes a viernes: publica lo aprobado cuya hora llegó.

create table if not exists public.linkedin_posts (
  contenido_id uuid primary key references public.contenidos(id) on delete cascade,
  origen text not null check (origen in ('telegram', 'claude', 'sistema', 'app')),
  pilar text check (pilar in ('actualidad', 'ia', 'consultas', 'derecho', 'semana', 'libre')),
  fuente text,
  material text,
  telegram_message_id bigint,
  intentos int not null default 0,
  error text,
  publicando_at timestamptz,
  post_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists linkedin_posts_fuente_idx on public.linkedin_posts (fuente) where fuente is not null;
create index if not exists linkedin_posts_created_idx on public.linkedin_posts (created_at desc);

create table if not exists public.linkedin_telegram (
  message_id bigint primary key,
  chat_id bigint not null,
  contenido_id uuid references public.contenidos(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.linkedin_posts enable row level security;
alter table public.linkedin_telegram enable row level security;

drop policy if exists linkedin_posts_select on public.linkedin_posts;
create policy linkedin_posts_select on public.linkedin_posts for select to authenticated
  using (exists (select 1 from public.contenidos c where c.id = contenido_id));
-- linkedin_telegram: solo el servidor (service role).

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('linkedin-diario', 'linkedin-programados');

SELECT cron.schedule(
  'linkedin-diario',
  '30 10 * * 1-5',
  $cron$
  SELECT net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/linkedin-publish',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"action":"preparar"}'::jsonb,
    timeout_milliseconds := 150000
  );
  $cron$
);

SELECT cron.schedule(
  'linkedin-programados',
  '*/5 12-16 * * 1-5',
  $cron$
  SELECT net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/linkedin-publish',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"action":"programados"}'::jsonb,
    timeout_milliseconds := 120000
  );
  $cron$
);
