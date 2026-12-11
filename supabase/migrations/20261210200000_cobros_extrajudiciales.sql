-- Cobros y gestiones extrajudiciales (10/12/2026).
--
-- Una cartera es un encargo de cobranza de un cliente (ej. un colegio con sus cuotas impagas). Cada cartera tiene
-- deudores con capital, fecha de mora e interés; los pagos a cuenta bajan el saldo. Cada contacto (WhatsApp, llamada,
-- carta documento…) queda en cobros_gestiones, que también sirve para trazar lo que se hace para cualquier cliente
-- del estudio aunque no haya deudores ni expediente. Un deudor puede pasar a judicial vinculándolo a un expediente.
--
-- El cliente ve su cartera sin cuenta en el sistema: un enlace privado (cobros_portal_accesos.token) que lee la RPC
-- cobros_portal(token). Así no entra a la app, donde otras tablas son visibles para cualquier usuario autenticado.

-- ─── Quién usa el módulo ────────────────────────────────────────────────────
create or replace function public.puede_gestionar_cobros()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles
     where id = auth.uid() and activo
       and rol in ('DIRECTOR', 'ADMIN', 'ABOGADO', 'COLABORADOR', 'SECRETARIA')
  )
$$;

-- Fecha de hoy en Argentina: public.cobros_hoy() es UTC y desde las 21 h correría la agenda un día.
create or replace function public.cobros_hoy()
returns date language sql stable set search_path = public as $$
  select (now() at time zone 'America/Argentina/Buenos_Aires')::date
$$;

-- Montos en formato argentino ($ 1.234.567,50) para los textos de la historia.
create or replace function public.cobros_pesos(m numeric)
returns text language sql immutable as $$
  select '$ ' || translate(to_char(m, 'FM999G999G999G990D00'), ',.', '.,')
$$;

-- ─── Tablas ─────────────────────────────────────────────────────────────────
create table if not exists public.cobros_carteras (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id),
  nombre text not null,
  descripcion text,
  tasa_interes_mensual numeric(6,3) not null default 3 check (tasa_interes_mensual >= 0),
  honorarios_pct numeric(5,2) not null default 10 check (honorarios_pct >= 0),
  responsable_id uuid references public.profiles(id),
  estado text not null default 'activa' check (estado in ('activa', 'pausada', 'cerrada')),
  es_demo boolean not null default false,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists cobros_carteras_cliente_idx on public.cobros_carteras (cliente_id) where deleted_at is null;

create table if not exists public.cobros_deudores (
  id uuid primary key default gen_random_uuid(),
  cartera_id uuid not null references public.cobros_carteras(id) on delete cascade,
  nombre text not null,
  documento text,
  telefono text,
  email text,
  domicilio text,
  referencia text,          -- ej. alumno y curso
  concepto text,            -- ej. cuotas marzo a junio 2026
  capital numeric(14,2) not null check (capital >= 0),
  fecha_mora date not null,
  tasa_interes_mensual numeric(6,3) check (tasa_interes_mensual >= 0),  -- null: la de la cartera
  estado text not null default 'nuevo'
    check (estado in ('nuevo', 'en_gestion', 'promesa', 'plan_pago', 'pagado', 'incobrable', 'judicial')),
  proxima_gestion date default public.cobros_hoy(),
  promesa_fecha date,
  promesa_monto numeric(14,2),
  expediente_id uuid references public.expedientes(id) on delete set null,
  motivo_incobrable text,
  notas text,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists cobros_deudores_cartera_idx on public.cobros_deudores (cartera_id) where deleted_at is null;
create index if not exists cobros_deudores_proxima_idx on public.cobros_deudores (proxima_gestion) where deleted_at is null;

create table if not exists public.cobros_pagos (
  id uuid primary key default gen_random_uuid(),
  deudor_id uuid not null references public.cobros_deudores(id) on delete cascade,
  fecha date not null default public.cobros_hoy(),
  monto numeric(14,2) not null check (monto > 0),
  medio text,
  nota text,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists cobros_pagos_deudor_idx on public.cobros_pagos (deudor_id) where deleted_at is null;

create table if not exists public.cobros_gestiones (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id),
  cartera_id uuid references public.cobros_carteras(id) on delete cascade,
  deudor_id uuid references public.cobros_deudores(id) on delete cascade,
  expediente_id uuid references public.expedientes(id) on delete set null,
  canal text not null
    check (canal in ('whatsapp', 'llamada', 'email', 'carta_documento', 'reunion', 'visita', 'tramite', 'nota', 'sistema')),
  resultado text
    check (resultado in ('contactado', 'no_contesta', 'promesa_pago', 'acuerdo', 'pago', 'rechazo', 'dato_erroneo', 'realizada', 'pendiente')),
  detalle text,
  fecha timestamptz not null default now(),
  proxima_fecha date,
  monto_prometido numeric(14,2),
  visible_cliente boolean not null default true,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists cobros_gestiones_cliente_idx on public.cobros_gestiones (cliente_id, fecha desc) where deleted_at is null;
create index if not exists cobros_gestiones_deudor_idx on public.cobros_gestiones (deudor_id, fecha desc) where deleted_at is null;
create index if not exists cobros_gestiones_cartera_idx on public.cobros_gestiones (cartera_id, fecha desc) where deleted_at is null;

create table if not exists public.cobros_portal_accesos (
  id uuid primary key default gen_random_uuid(),
  cartera_id uuid not null references public.cobros_carteras(id) on delete cascade,
  token text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  nombre text,
  vence_at timestamptz,
  revocado_at timestamptz,
  ultimo_acceso_at timestamptz,
  accesos integer not null default 0,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);

-- ─── Saldo de cada deudor: capital + interés simple mensual − pagos ─────────
-- El interés corre desde la fecha de mora; al quedar pagado, se corta en el último pago.
create or replace view public.cobros_deudores_saldos with (security_invoker = true) as
with p as (
  select deudor_id, sum(monto) as pagado, max(fecha) as ultimo_pago, count(*) as pagos
    from public.cobros_pagos where deleted_at is null group by deudor_id
), g as (
  select deudor_id, count(*) filter (where canal <> 'sistema') as gestiones,
         max(fecha) filter (where canal <> 'sistema') as ultima_gestion
    from public.cobros_gestiones where deleted_at is null and deudor_id is not null group by deudor_id
), base as (
  select d.*, c.cliente_id, c.nombre as cartera_nombre,
         coalesce(d.tasa_interes_mensual, c.tasa_interes_mensual) as tasa_aplicada,
         coalesce(p.pagado, 0)::numeric(14,2) as pagado, p.ultimo_pago, coalesce(p.pagos, 0)::int as pagos,
         coalesce(g.gestiones, 0)::int as gestiones, g.ultima_gestion,
         greatest(0, (case when d.estado = 'pagado' and p.ultimo_pago is not null then p.ultimo_pago else public.cobros_hoy() end) - d.fecha_mora) as dias_interes,
         greatest(0, public.cobros_hoy() - d.fecha_mora) as dias_mora
    from public.cobros_deudores d
    join public.cobros_carteras c on c.id = d.cartera_id
    left join p on p.deudor_id = d.id
    left join g on g.deudor_id = d.id
   where d.deleted_at is null and c.deleted_at is null
)
select base.*,
       round(capital * tasa_aplicada / 100 * dias_interes / 30.0, 2)::numeric(14,2) as interes,
       (case when estado = 'pagado' then 0
             else greatest(0, round(capital + capital * tasa_aplicada / 100 * dias_interes / 30.0 - pagado, 2)) end)::numeric(14,2) as saldo
  from base;

-- ─── Automatismos ───────────────────────────────────────────────────────────
-- Completa cartera y cliente de la gestión a partir del deudor (o de la cartera).
create or replace function public.cobros_gestion_completar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.deudor_id is not null then
    select d.cartera_id into new.cartera_id from cobros_deudores d where d.id = new.deudor_id;
  end if;
  if new.cartera_id is not null then
    select c.cliente_id into new.cliente_id from cobros_carteras c where c.id = new.cartera_id;
  end if;
  if new.cliente_id is null then
    raise exception 'La gestión necesita un cliente, una cartera o un deudor';
  end if;
  return new;
end $$;

drop trigger if exists cobros_gestion_completar on public.cobros_gestiones;
create trigger cobros_gestion_completar before insert on public.cobros_gestiones
  for each row execute function public.cobros_gestion_completar();

-- Cada resultado agenda la próxima gestión y mueve el estado del deudor.
create or replace function public.cobros_gestion_agendar()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  d cobros_deudores%rowtype;
  proxima date;
  nuevo_estado text;
begin
  if new.deudor_id is null or new.canal = 'sistema' then return new; end if;
  select * into d from cobros_deudores where id = new.deudor_id;
  if d.estado in ('pagado', 'incobrable', 'judicial') then
    if new.proxima_fecha is not null then
      update cobros_deudores set proxima_gestion = new.proxima_fecha, updated_at = now() where id = d.id;
    end if;
    return new;
  end if;

  nuevo_estado := case when d.estado = 'nuevo' then 'en_gestion' else d.estado end;
  proxima := case new.resultado
    when 'no_contesta'  then public.cobros_hoy() + 2
    when 'contactado'   then public.cobros_hoy() + 5
    when 'promesa_pago' then coalesce(new.proxima_fecha, public.cobros_hoy() + 3) + 1
    when 'acuerdo'      then public.cobros_hoy() + 30
    when 'rechazo'      then public.cobros_hoy() + 7
    when 'dato_erroneo' then public.cobros_hoy() + 3
    else public.cobros_hoy() + 7
  end;
  if new.resultado = 'promesa_pago' then
    nuevo_estado := 'promesa';
    update cobros_deudores
       set promesa_fecha = coalesce(new.proxima_fecha, public.cobros_hoy() + 3), promesa_monto = new.monto_prometido
     where id = d.id;
  elsif new.resultado = 'acuerdo' then
    nuevo_estado := 'plan_pago';
  end if;
  if new.proxima_fecha is not null and new.resultado <> 'promesa_pago' then proxima := new.proxima_fecha; end if;

  update cobros_deudores set estado = nuevo_estado, proxima_gestion = proxima, updated_at = now() where id = d.id;
  return new;
end $$;

drop trigger if exists cobros_gestion_agendar on public.cobros_gestiones;
create trigger cobros_gestion_agendar after insert on public.cobros_gestiones
  for each row execute function public.cobros_gestion_agendar();

-- Un pago queda en la historia y, si cubre el saldo, el deudor pasa a pagado.
create or replace function public.cobros_pago_registrar()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  s numeric;
begin
  insert into cobros_gestiones (deudor_id, canal, resultado, detalle, fecha, created_by)
  values (new.deudor_id, 'sistema', 'pago',
          'Pago a cuenta de ' || public.cobros_pesos(new.monto) || coalesce(' (' || new.medio || ')', ''),
          new.fecha::timestamptz + interval '12 hours', new.created_by);
  select saldo into s from cobros_deudores_saldos where id = new.deudor_id;
  if s is not null and s <= 0 then
    update cobros_deudores set estado = 'pagado', proxima_gestion = null, updated_at = now()
     where id = new.deudor_id and estado not in ('judicial');
  else
    update cobros_deudores set estado = case when estado in ('nuevo', 'promesa') then 'en_gestion' else estado end,
                               updated_at = now()
     where id = new.deudor_id;
  end if;
  return new;
end $$;

drop trigger if exists cobros_pago_registrar on public.cobros_pagos;
create trigger cobros_pago_registrar after insert on public.cobros_pagos
  for each row execute function public.cobros_pago_registrar();

-- Los cambios de estado hechos a mano quedan trazados.
create or replace function public.cobros_deudor_estado()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  etiqueta jsonb := '{"nuevo":"Nuevo","en_gestion":"En gestión","promesa":"Promesa de pago","plan_pago":"Plan de pago","pagado":"Pagado","incobrable":"Incobrable","judicial":"Judicial"}';
begin
  -- Entre estados activos (nuevo, en gestión, promesa, plan) lo explica la gestión que lo movió: no se anota aparte.
  if new.estado is distinct from old.estado
     and not (old.estado in ('nuevo', 'en_gestion', 'promesa', 'plan_pago') and new.estado in ('nuevo', 'en_gestion', 'promesa', 'plan_pago')) then
    insert into cobros_gestiones (deudor_id, expediente_id, canal, resultado, detalle, created_by)
    values (new.id, case when new.estado = 'judicial' then new.expediente_id end, 'sistema', 'realizada',
            'Estado: ' || (etiqueta ->> old.estado) || ' → ' || (etiqueta ->> new.estado)
              || case when new.estado = 'incobrable' and new.motivo_incobrable is not null then '. ' || new.motivo_incobrable else '' end,
            auth.uid());
  end if;
  if new.estado is distinct from old.estado and new.estado in ('pagado', 'incobrable', 'judicial') then new.proxima_gestion := null; end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists cobros_deudor_estado on public.cobros_deudores;
create trigger cobros_deudor_estado before update on public.cobros_deudores
  for each row execute function public.cobros_deudor_estado();

-- ─── Permisos ───────────────────────────────────────────────────────────────
alter table public.cobros_carteras enable row level security;
alter table public.cobros_deudores enable row level security;
alter table public.cobros_pagos enable row level security;
alter table public.cobros_gestiones enable row level security;
alter table public.cobros_portal_accesos enable row level security;

do $$
declare t text;
begin
  foreach t in array array['cobros_carteras', 'cobros_deudores', 'cobros_pagos', 'cobros_gestiones', 'cobros_portal_accesos'] loop
    execute format('drop policy if exists %1$s_ver on public.%1$s', t);
    execute format('drop policy if exists %1$s_cargar on public.%1$s', t);
    execute format('drop policy if exists %1$s_modificar on public.%1$s', t);
    execute format('drop policy if exists %1$s_borrar on public.%1$s', t);
    execute format('create policy %1$s_ver on public.%1$s for select to authenticated using (public.puede_gestionar_cobros())', t);
    execute format('create policy %1$s_cargar on public.%1$s for insert to authenticated with check (public.puede_gestionar_cobros())', t);
    execute format('create policy %1$s_modificar on public.%1$s for update to authenticated using (public.puede_gestionar_cobros()) with check (public.puede_gestionar_cobros())', t);
    execute format('create policy %1$s_borrar on public.%1$s for delete to authenticated using (public.is_admin())', t);
  end loop;
end $$;

revoke all on public.cobros_deudores_saldos from anon;
grant select on public.cobros_deudores_saldos to authenticated;

-- ─── Portal del cliente: todo lo de una cartera a partir del enlace privado ──
create or replace function public.cobros_portal(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a cobros_portal_accesos%rowtype;
  c record;
  resultado jsonb;
begin
  if p_token is null or length(p_token) < 32 then return null; end if;
  select * into a from cobros_portal_accesos
   where token = p_token and revocado_at is null and (vence_at is null or vence_at > now());
  if not found then return null; end if;
  update cobros_portal_accesos set ultimo_acceso_at = now(), accesos = accesos + 1 where id = a.id;

  select ca.id, ca.nombre, ca.descripcion, ca.tasa_interes_mensual, ca.honorarios_pct, ca.created_at,
         coalesce(nullif(cl.razon_social, ''), trim(coalesce(cl.nombre, '') || ' ' || coalesce(cl.apellido, ''))) as cliente
    into c
    from cobros_carteras ca join clientes cl on cl.id = ca.cliente_id
   where ca.id = a.cartera_id and ca.deleted_at is null;
  if not found then return null; end if;

  select jsonb_build_object(
    'cartera', jsonb_build_object('id', c.id, 'nombre', c.nombre, 'descripcion', c.descripcion, 'cliente', c.cliente,
                                  'tasa_interes_mensual', c.tasa_interes_mensual, 'honorarios_pct', c.honorarios_pct,
                                  'desde', c.created_at),
    'acceso', jsonb_build_object('nombre', a.nombre, 'vence_at', a.vence_at),
    'generado_at', now(),
    'deudores', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'nombre', s.nombre, 'referencia', s.referencia, 'concepto', s.concepto, 'capital', s.capital,
        'fecha_mora', s.fecha_mora, 'estado', s.estado, 'proxima_gestion', s.proxima_gestion,
        'promesa_fecha', s.promesa_fecha, 'promesa_monto', s.promesa_monto, 'interes', s.interes, 'pagado', s.pagado,
        'saldo', s.saldo, 'dias_mora', s.dias_mora, 'gestiones', s.gestiones, 'ultima_gestion', s.ultima_gestion,
        'ultimo_pago', s.ultimo_pago, 'judicial', s.expediente_id is not null
      ) order by s.saldo desc)
      from cobros_deudores_saldos s where s.cartera_id = c.id), '[]'::jsonb),
    'pagos', coalesce((
      select jsonb_agg(jsonb_build_object('deudor_id', p.deudor_id, 'fecha', p.fecha, 'monto', p.monto) order by p.fecha)
        from cobros_pagos p join cobros_deudores d on d.id = p.deudor_id
       where d.cartera_id = c.id and p.deleted_at is null and d.deleted_at is null), '[]'::jsonb),
    'gestiones', coalesce((
      select jsonb_agg(x order by x->>'fecha' desc) from (
        select jsonb_build_object('id', g.id, 'deudor_id', g.deudor_id, 'deudor', d.nombre, 'canal', g.canal,
                                  'resultado', g.resultado, 'detalle', g.detalle, 'fecha', g.fecha) as x
          from cobros_gestiones g left join cobros_deudores d on d.id = g.deudor_id
         where g.cartera_id = c.id and g.deleted_at is null and g.visible_cliente
         order by g.fecha desc limit 400) q), '[]'::jsonb)
  ) into resultado;
  return resultado;
end $$;

revoke all on function public.cobros_portal(text) from public;
grant execute on function public.cobros_portal(text) to anon, authenticated;
