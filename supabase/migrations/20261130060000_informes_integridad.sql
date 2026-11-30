-- Registro de los informes de integridad que genera el hasheador de
-- marcorossi.com.ar/herramientas, para que cualquiera los verifique online
-- (marcorossi.com.ar/verificar?n=MR-…). Guarda solo el número, la huella
-- SHA-256, el tipo, la fecha y los sellos de tiempo RFC 3161 (Sectigo y
-- DigiCert): ni nombres de archivo ni contenido ni datos de quien lo generó.
--
-- Lo escribe y lo lee únicamente la función ingesta-web (service role, tipos
-- informe_registrar / informe_consultar), que llama el servidor de la web con
-- WEB_INGEST_SECRET. Sin políticas de RLS: ni anon ni authenticated pueden tocarla.

create table if not exists public.informes_integridad (
  numero text primary key check (numero ~ '^MR-[0-9]{8}-[0-9A-Z]{8}$'),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  tipo text not null check (tipo in ('archivo', 'texto', 'chat')),
  creado timestamptz not null default now(),
  sellos jsonb not null default '[]'::jsonb check (jsonb_typeof(sellos) = 'array')
);

create index if not exists informes_integridad_sha256_idx on public.informes_integridad (sha256);

alter table public.informes_integridad enable row level security;
revoke all on public.informes_integridad from anon, authenticated;

comment on table public.informes_integridad is
  'Informes de integridad del hasheador de marcorossi.com.ar: número, huella, tipo y sellos RFC 3161. Solo la función ingesta-web.';
