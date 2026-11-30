-- Informes de integridad: nuevo tipo «web» para las capturas de páginas web de
-- «Sellá tu prueba» (marcorossi.com.ar/herramientas). La huella es la del
-- paquete .zip que arma el servidor de la web (api/captura.ts); como en los
-- demás tipos, el registro guarda solo número, huella, tipo, fecha y sellos.

alter table public.informes_integridad drop constraint informes_integridad_tipo_check;
alter table public.informes_integridad
  add constraint informes_integridad_tipo_check check (tipo in ('archivo', 'texto', 'chat', 'web'));
