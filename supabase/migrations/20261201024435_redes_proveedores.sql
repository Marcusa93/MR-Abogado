-- social_connections acepta también facebook (la página, desde el login de Meta), tiktok y youtube (Upload-Post:
-- la fila marca que está conectado; la clave vive en los secretos de las functions, no acá). 01/12/2026.
alter table public.social_connections drop constraint if exists social_connections_provider_check;
alter table public.social_connections add constraint social_connections_provider_check
  check (provider = any (array['linkedin', 'twitter', 'instagram', 'facebook', 'tiktok', 'youtube']));
