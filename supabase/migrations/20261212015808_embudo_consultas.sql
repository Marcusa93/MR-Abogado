-- Embudo de las consultas por origen (11/12/2026, Contenidos › Resultados): de cada forma en que nos conocieron,
-- cuántas consultas llegaron, cuántas tuvieron turno, cuántas terminaron en cliente y cuántas pagaron.
--
-- Cliente: la consulta se convirtió en expediente (convertida_expediente_id) o, para las de antes de que eso se
-- guardara bien, hay un cliente con el mismo teléfono (últimos 8 dígitos) o el mismo mail.
-- Pagó: ese cliente o ese expediente tiene ingresos en caja desde la fecha de la consulta (solo pesos en el monto).
--
-- security invoker: cada uno ve lo que su RLS le deja; sin acceso a caja, «pagaron» da 0.
create or replace function public.embudo_consultas(p_dias int default 90)
returns table (origen text, consultas int, con_turno int, clientes int, pagaron int, cobrado_ars numeric)
language sql
stable
security invoker
set search_path = public
as $$
  with c as (
    select co.id, co.origen, co.created_at, co.fecha_turno, co.convertida_expediente_id,
           right(regexp_replace(coalesce(co.telefono, ''), '\D', '', 'g'), 8) as tel,
           lower(nullif(trim(co.email), '')) as mail
    from consultas co
    where co.created_at > now() - make_interval(days => greatest(p_dias, 1))
  ),
  cl as (
    select cli.id, right(regexp_replace(coalesce(cli.telefono, ''), '\D', '', 'g'), 8) as tel,
           lower(nullif(trim(cli.email), '')) as mail
    from clientes cli
    where cli.deleted_at is null
  ),
  vinculo as (
    select c.id as consulta_id, c.origen, c.created_at, c.fecha_turno, c.convertida_expediente_id,
           coalesce(
             (select e.cliente_id from expedientes e where e.id = c.convertida_expediente_id),
             (select cl.id from cl
               where (length(c.tel) = 8 and cl.tel = c.tel) or (c.mail is not null and cl.mail = c.mail)
               limit 1)
           ) as cliente_id
    from c
  ),
  pagos as (
    select v.consulta_id,
           coalesce(sum(i.monto) filter (where i.moneda::text = 'ARS'), 0) as ars,
           count(i.id) as n
    from vinculo v
    join ingresos i on i.deleted_at is null
      and i.fecha >= v.created_at::date
      and (i.cliente_id = v.cliente_id or i.expediente_id = v.convertida_expediente_id)
    where v.cliente_id is not null or v.convertida_expediente_id is not null
    group by v.consulta_id
  )
  select v.origen,
         count(*)::int as consultas,
         count(*) filter (where v.fecha_turno is not null)::int as con_turno,
         count(*) filter (where v.cliente_id is not null or v.convertida_expediente_id is not null)::int as clientes,
         count(p.consulta_id) filter (where p.n > 0)::int as pagaron,
         coalesce(sum(p.ars), 0) as cobrado_ars
  from vinculo v
  left join pagos p on p.consulta_id = v.consulta_id
  group by v.origen
  order by count(*) desc;
$$;

grant execute on function public.embudo_consultas(int) to authenticated;
