-- «Sellá tu prueba»: mail para avisar cuando el sello en Bitcoin queda confirmado (07/12/2026).
-- Se guarda solo si la persona pidió el mail «tu informe y qué hacer ahora» y además selló en Bitcoin; se borra al
-- mandar el aviso (informe_ots_guardar con bloque) o a los 30 días (informe_ots_pendientes). Ver
-- supabase/functions/_shared/informes-integridad.ts.
alter table public.informes_integridad
  add column if not exists aviso_email text check (aviso_email is null or length(aviso_email) <= 254),
  add column if not exists aviso_hasta timestamptz;

comment on column public.informes_integridad.aviso_email is
  'Mail para el aviso de Bitcoin confirmado. Temporal: se borra al avisar o a los 30 días (aviso_hasta).';
