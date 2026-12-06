-- Revisión de citas de las propuestas antes del OK de Marco (06/12/2026): lo que no cierra contra la normativa.
alter table public.contenido_propuestas add column if not exists aviso_juridico text;
comment on column public.contenido_propuestas.aviso_juridico is
  'Nota de la revisión de citas (reels-fabrica revisar_propuestas): la norma citada no dice eso o no está cargada. Null si está bien.';
