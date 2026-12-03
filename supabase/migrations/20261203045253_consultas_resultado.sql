-- Qué pasó con cada consulta, en dos toques: el resultado sigue siendo `estado`; se suma por qué no siguió
-- (motivo_descarte) y cuándo volver a contactar (seguimiento_el). El recordatorio diario (consulta-recordatorio)
-- respeta la fecha: no molesta antes y avisa ese día.
alter table public.consultas add column if not exists motivo_descarte text
  check (motivo_descarte is null or motivo_descarte in
    ('sin_caso', 'honorarios', 'no_responde', 'plazo_vencido', 'fuera_de_area', 'derivada', 'otro_abogado', 'conflicto', 'otro'));
alter table public.consultas add column if not exists seguimiento_el date;
alter table public.consultas add column if not exists resultado_at timestamptz;
create index if not exists consultas_seguimiento_idx on public.consultas (seguimiento_el) where seguimiento_el is not null;
