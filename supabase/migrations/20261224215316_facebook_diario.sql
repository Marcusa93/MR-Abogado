-- Facebook diario (24/12/2026): una publicación propia por día para la página del estudio (_shared/facebook-diario.ts).
create table if not exists public.facebook_posts (
  contenido_id uuid primary key references public.contenidos(id) on delete cascade,
  tipo text not null,
  area text not null,
  fuente text not null,
  material text,
  telegram_message_id bigint,
  created_at timestamptz not null default now()
);
create index if not exists facebook_posts_created_idx on public.facebook_posts (created_at desc);
alter table public.facebook_posts enable row level security;
drop policy if exists facebook_posts_select on public.facebook_posts;
create policy facebook_posts_select on public.facebook_posts for select to authenticated
  using (exists (select 1 from public.contenidos c where c.id = contenido_id));

-- Sábado de 12:00 a 13:50 AR, cada 10 minutos: una publicación por corrida.
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'facebook-semana';
SELECT cron.schedule('facebook-semana', '*/10 15-16 * * 6', $cron$
  SELECT net.http_post(
    url := 'https://ftxpilbvjfxfkjkrbrnl.supabase.co/functions/v1/reels-fabrica',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.functions_cron_secret()),
    body := '{"action":"facebook_semana"}'::jsonb,
    timeout_milliseconds := 150000
  );
$cron$);
