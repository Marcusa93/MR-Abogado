-- Informes de integridad: sello en Bitcoin (OpenTimestamps) y resellado a largo
-- plazo, para la extensión de Chrome «Sellá tu prueba».
--
-- - ots: comprobante OpenTimestamps (.ots en base64). Al principio queda
--   «pendiente» (solo atestaciones de los calendarios); cuando el sello entra en
--   un bloque se reemplaza por el completo y se anotan ots_bloque y ots_hora.
-- - resellos: array de resellos ({ hora, huella, sellos: [...], ots? }); cada uno
--   vuelve a sellar el informe antes de que venzan los certificados de los sellos
--   anteriores. proximo_resello = cuándo toca el siguiente (null: no programado).
--
-- Lo siguen escribiendo y leyendo solo ingesta-web (service role). Además, el
-- bucket adjuntos acepta .zip: «Mandar al estudio» sube el paquete sellado con
-- una URL firmada a pruebas-extension/… y ingesta-web lo mueve a consultas/<id>/.

alter table public.informes_integridad
  add column if not exists ots text,
  add column if not exists ots_bloque integer check (ots_bloque is null or ots_bloque > 0),
  add column if not exists ots_hora timestamptz,
  add column if not exists resellos jsonb not null default '[]'::jsonb
    check (jsonb_typeof(resellos) = 'array'),
  add column if not exists proximo_resello timestamptz;

-- Comprobantes OTS que esperan el bloque (los completa un control periódico).
create index if not exists informes_integridad_ots_pendientes_idx
  on public.informes_integridad (creado)
  where ots is not null and ots_bloque is null;

create index if not exists informes_integridad_proximo_resello_idx
  on public.informes_integridad (proximo_resello)
  where proximo_resello is not null;

-- El tipo «web» ya está en prod (20261130133000); se reafirma por si una base
-- quedó con el check original.
alter table public.informes_integridad drop constraint if exists informes_integridad_tipo_check;
alter table public.informes_integridad
  add constraint informes_integridad_tipo_check check (tipo in ('archivo', 'texto', 'chat', 'web'));

-- Bucket adjuntos: sumar el .zip sin sacar nada de lo que acepta hoy. Si no
-- tiene lista (null = acepta todo), no se toca.
update storage.buckets
  set allowed_mime_types = (
    select array_agg(distinct m order by m)
    from unnest(allowed_mime_types || array['application/zip', 'application/x-zip-compressed']) as m
  )
  where id = 'adjuntos' and allowed_mime_types is not null;

comment on column public.informes_integridad.ots is
  'Comprobante OpenTimestamps (.ots) en base64; null si el informe no tiene sello en Bitcoin.';
comment on column public.informes_integridad.ots_bloque is
  'Altura del bloque de Bitcoin cuando el comprobante OTS quedó completo; null mientras está pendiente.';
comment on column public.informes_integridad.ots_hora is 'Hora del bloque de Bitcoin del comprobante OTS.';
comment on column public.informes_integridad.resellos is
  'Resellos a largo plazo: [{ hora, huella, sellos: [...], ots? }], el más viejo primero (máximo 50).';
comment on column public.informes_integridad.proximo_resello is
  'Cuándo volver a sellar el informe; null = no programado.';
