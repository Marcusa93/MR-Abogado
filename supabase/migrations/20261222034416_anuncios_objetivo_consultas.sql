-- Anuncios: objetivo «consultas» (lleva a marcorossi.com.ar/contanos-tu-caso) y su medición.
--   clics:     toques en el botón del anuncio (Meta, link_click).
--   consultas: consultas cargadas con utm_campaign = 'anuncio-<id>' en consultas.origen_web.
alter table public.anuncios_config drop constraint if exists anuncios_config_objetivo_check;
alter table public.anuncios_config add constraint anuncios_config_objetivo_check
  check (objetivo in ('alcance', 'interaccion', 'consultas'));
alter table public.anuncios drop constraint if exists anuncios_objetivo_check;
alter table public.anuncios add constraint anuncios_objetivo_check
  check (objetivo in ('alcance', 'interaccion', 'consultas'));
alter table public.anuncios
  add column if not exists clics int not null default 0,
  add column if not exists consultas int not null default 0;
