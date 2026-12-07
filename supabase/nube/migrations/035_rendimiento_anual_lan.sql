-- 035_rendimiento_anual_lan.sql
-- Auditoría de rendimiento a 1 año (CASO-019):
--   1) Tabla `public.caja_letter_counters` (O(1) por letra de caja) para que `process_checkout`
--      nunca escanee toda la tabla `public.sales` con LIKE + regex en cada cobro.
--   2) Índices faltantes en `customer_movements`, `sales`, `account_records(cash)` y `stock_discrepancies`.
--   3) `public.cash_day_summary` acotado por rango de fechas sargable + índices para evitar
--      escaneo del historial anual tras cada venta.
-- Idempotente.

-- ─── 1. Contador O(1) por cuenta + letra de caja ───

create table if not exists public.caja_letter_counters (
    account_id  uuid not null references public.accounts(id) on delete cascade,
    caja_letter text not null,
    last_number integer not null default 0,
    primary key (account_id, caja_letter)
);

alter table public.caja_letter_counters enable row level security;

-- Sembrar contadores desde ventas existentes (y device_counters) para cuentas que ya operan.
insert into public.caja_letter_counters (account_id, caja_letter, last_number)
select s.account_id,
       split_part(substr(s.number, 2), '-', 1) as caja_letter,
       max(substring(s.number from position('-' in s.number) + 1)::integer) as last_number
  from public.sales s
 where s.number like '#%-%'
   and substring(s.number from position('-' in s.number) + 1) ~ '^[0-9]+$'
 group by s.account_id, split_part(substr(s.number, 2), '-', 1)
on conflict (account_id, caja_letter) do update
   set last_number = greatest(public.caja_letter_counters.last_number, excluded.last_number);

insert into public.caja_letter_counters (account_id, caja_letter, last_number)
select d.account_id,
       coalesce(d.caja_letter, 'Z') as caja_letter,
       max(dc.last_number) as last_number
  from public.device_counters dc
  join public.account_devices d on d.id = dc.device_id
 group by d.account_id, coalesce(d.caja_letter, 'Z')
on conflict (account_id, caja_letter) do update
   set last_number = greatest(public.caja_letter_counters.last_number, excluded.last_number);

-- ─── 2. process_checkout O(1) sin full scan en public.sales ───

create or replace function public.process_checkout(p_session uuid, p_sale jsonb, p_offline boolean default false, p_allow_negative boolean default false)
returns table (sale_id uuid, number text, already_registered boolean, shortages jsonb)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
    ctx record;
    v_sale_id uuid := (p_sale ->> 'id')::uuid;
    v_existing public.sales;
    v_letter text;
    v_prefix text;
    v_max_used integer;
    v_number text;
    v_n integer;
    v_item record;
    v_level numeric;
    v_short jsonb := '[]'::jsonb;
    v_total_usd numeric;
    v_total_bs numeric;
    v_rate numeric;
begin
    select * into ctx from nube_private.session_context(p_session);
    if ctx.account_id is null then raise exception 'Tu sesión venció. Vuelve a entrar con tu PIN.' using errcode = '42501'; end if;
    if v_sale_id is null then raise exception 'La venta necesita un id' using errcode = '22023'; end if;

    -- Reintento (G7 / E11): la venta ya está; responder «ya registrada».
    select * into v_existing from public.sales where id = v_sale_id;
    if found then
        if v_existing.account_id <> ctx.account_id then raise exception 'Venta de otra cuenta' using errcode = '42501'; end if;
        return query select v_existing.id, v_existing.number, true, '[]'::jsonb;
        return;
    end if;

    if jsonb_typeof(p_sale -> 'items') <> 'array' or jsonb_array_length(p_sale -> 'items') = 0 then
        raise exception 'La venta no tiene productos' using errcode = '22023';
    end if;

    -- CASO-017 (ERR-051): rechazar NaN, totales negativos o tasa <= 0 en el servidor.
    v_total_usd := (p_sale ->> 'total_usd')::numeric;
    v_total_bs := (p_sale ->> 'total_bs')::numeric;
    v_rate := (p_sale ->> 'rate')::numeric;
    if v_total_usd is not null and (v_total_usd = 'NaN'::numeric or v_total_usd < 0) then
        raise exception 'Total USD inválido en la venta' using errcode = '22023';
    end if;
    if v_total_bs is not null and (v_total_bs = 'NaN'::numeric or v_total_bs < 0) then
        raise exception 'Total Bs inválido en la venta' using errcode = '22023';
    end if;
    if v_rate is not null and (v_rate = 'NaN'::numeric or v_rate <= 0) then
        raise exception 'Tasa inválida en la venta' using errcode = '22023';
    end if;

    create temporary table if not exists pg_temp.nube_checkout_items (product_id text primary key, qty numeric) on commit drop;
    truncate pg_temp.nube_checkout_items;
    insert into pg_temp.nube_checkout_items (product_id, qty)
    select it ->> 'product_id', sum((it ->> 'qty')::numeric)
    from jsonb_array_elements(p_sale -> 'items') it
    group by it ->> 'product_id';
    if exists (
        select 1 from pg_temp.nube_checkout_items
        where product_id is null or product_id = '' or qty is null or qty = 'NaN'::numeric or qty <= 0
    ) then
        raise exception 'Producto o cantidad inválidos en la venta' using errcode = '22023';
    end if;

    insert into public.stock_levels (account_id, sede_id, product_id, qty)
    select ctx.account_id, ctx.sede_id, i.product_id, 0 from pg_temp.nube_checkout_items i
    on conflict do nothing;

    for v_item in
        select i.product_id, i.qty, l.qty as level
        from pg_temp.nube_checkout_items i
        join public.stock_levels l on l.account_id = ctx.account_id and l.sede_id = ctx.sede_id and l.product_id = i.product_id
        order by i.product_id
        for update of l
    loop
        if v_item.level < v_item.qty then
            v_short := v_short || jsonb_build_object('product_id', v_item.product_id, 'available', v_item.level, 'requested', v_item.qty);
        end if;
    end loop;

    if jsonb_array_length(v_short) > 0 and not p_offline and not nube_private.allows_negative_stock(ctx.account_id) then
        raise exception 'Sin stock suficiente: %', (
            select string_agg(format('%s (hay %s, pides %s)', s ->> 'product_id', s ->> 'available', s ->> 'requested'), '; ')
            from jsonb_array_elements(v_short) s
        ) using errcode = 'P0001', detail = v_short::text;
    end if;

    v_letter := coalesce(ctx.caja_letter, 'Z');
    v_prefix := '#' || v_letter || '-';

    perform pg_advisory_xact_lock(hashtext(ctx.account_id::text || ':' || v_letter));

    -- Lectura O(1) en caja_letter_counters en vez de escanear toda la tabla public.sales.
    select c.last_number
      into v_max_used
      from public.caja_letter_counters c
     where c.account_id = ctx.account_id
       and c.caja_letter = v_letter;
    v_max_used := coalesce(v_max_used, 0);

    insert into public.device_counters (device_id, last_number)
    values (ctx.device_id, v_max_used + 1)
    on conflict (device_id) do update
       set last_number = greatest(public.device_counters.last_number, v_max_used) + 1
    returning last_number into v_n;

    insert into public.caja_letter_counters (account_id, caja_letter, last_number)
    values (ctx.account_id, v_letter, v_n)
    on conflict (account_id, caja_letter) do update
       set last_number = greatest(public.caja_letter_counters.last_number, excluded.last_number);

    v_number := v_prefix || lpad(v_n::text, greatest(5, length(v_n::text)), '0');

    insert into public.sales (id, account_id, sede_id, device_id, member_id, number, total_usd, total_bs, rate, payload, offline, device_at)
    values (v_sale_id, ctx.account_id, ctx.sede_id, ctx.device_id, ctx.member_id, v_number,
            v_total_usd, v_total_bs, v_rate,
            coalesce(p_sale -> 'payload', '{}'::jsonb), p_offline, (p_sale ->> 'device_at')::timestamptz);

    insert into public.stock_movements (id, account_id, sede_id, product_id, qty, reason, reference, device_id, member_id, device_at)
    select gen_random_uuid(), ctx.account_id, ctx.sede_id, i.product_id, -i.qty, 'VENTA', v_sale_id::text,
           ctx.device_id, ctx.member_id, (p_sale ->> 'device_at')::timestamptz
    from pg_temp.nube_checkout_items i;

    insert into public.stock_discrepancies (account_id, sede_id, product_id, sale_id, expected_qty, sold_qty)
    select ctx.account_id, ctx.sede_id, s ->> 'product_id', v_sale_id, (s ->> 'available')::numeric, (s ->> 'requested')::numeric
    from jsonb_array_elements(v_short) s;

    return query select v_sale_id, v_number, false, v_short;
end;
$$;

revoke all on function public.process_checkout(uuid, jsonb, boolean, boolean) from public, anon;
grant execute on function public.process_checkout(uuid, jsonb, boolean, boolean) to authenticated;

-- ─── 3. Índices faltantes para operación sostenida a 1+ año ───

create index if not exists customer_movements_account_server_at_idx
    on public.customer_movements (account_id, server_at, id);

create index if not exists sales_device_voided_idx
    on public.sales (account_id, device_id, voided_at desc)
    where status = 'anulada';

create index if not exists sales_account_ts_idx
    on public.sales (account_id, coalesce(device_at, server_at) desc);

create index if not exists sales_account_device_ts_idx
    on public.sales (account_id, device_id, coalesce(device_at, server_at) desc);

create index if not exists account_records_cash_tipo_idx
    on public.account_records (account_id, (data ->> 'tipo'), updated_at desc)
    where collection = 'cash' and deleted_at is null;

create index if not exists stock_discrepancies_account_open_idx
    on public.stock_discrepancies (account_id, created_at desc)
    where resolved_at is null;

-- ─── 4. cash_day_summary acotado por fecha e índices ───

create or replace function public.cash_day_summary(p_day date default null, p_tz text default 'America/Caracas')
returns table (device_id text, label text, caja_letter text, sede_id uuid, sede_name text,
               ventas integer, ventas_usd numeric, cobros_usd numeric, egresos_usd numeric, aportes_usd numeric,
               caja_abierta boolean, ultima_actividad timestamptz)
language sql stable security definer set search_path = public as $$
    with acc as (
        select nube_private.my_account_id() as id
    ),
    day_bounds as (
        select d,
               (d::timestamp at time zone p_tz) as start_ts,
               ((d + 1)::timestamp at time zone p_tz) as end_ts,
               to_char(d - 1, 'YYYY-MM-DD') as iso_lo,
               to_char(d + 2, 'YYYY-MM-DD') as iso_hi
          from (select coalesce(p_day, (now() at time zone p_tz)::date) as d) q
    ),
    active_cajas as (
        select d.id, d.label, d.caja_letter, d.sede_id, s.name as sede_name,
               row_number() over (order by s.name nulls last, d.caja_letter, d.id) as rn
          from public.account_devices d
          join acc on d.account_id = acc.id
          left join public.sedes s on s.id = d.sede_id
         where d.revoked_at is null and d.role = 'caja'
    ),
    first_caja as (
        select id from active_cajas where rn = 1
    ),
    srv_sales_day as (
        select coalesce(s.device_id, (select id from first_caja)) as device_id,
               s.id::text as sale_id,
               nullif(s.payload ->> 'localId', '') as local_id,
               (s.status = 'anulada') as is_void,
               coalesce(s.total_usd, 0)::numeric as total_usd,
               coalesce(s.device_at, s.server_at) as ts
          from public.sales s, acc, day_bounds b
         where s.account_id = acc.id
           and coalesce(s.device_at, s.server_at) >= b.start_ts
           and coalesce(s.device_at, s.server_at) < b.end_ts
    ),
    cash_recs_day_raw as (
        select coalesce(
                   r.updated_by_device,
                   nullif(substring(r.id from '@([^@]+)$'), ''),
                   (select id from first_caja)
               ) as device_id,
               r.id as rec_id,
               nullif(r.data ->> 'id', '') as local_id,
               nullif(r.data -> 'nube' ->> 'saleId', '') as nube_sale_id,
               coalesce(r.data ->> 'tipo', '') as tipo,
               coalesce(r.data ->> 'status', '') as status,
               case
                   when (r.data ->> 'totalUsd') ~ '^-?[0-9]+(\.[0-9]+)?$' then (r.data ->> 'totalUsd')::numeric
                   else 0::numeric
               end as total_usd,
               coalesce((r.data ->> 'afectaCaja')::boolean, true) as afecta_caja,
               coalesce((r.data ->> 'isAutoconsumo')::boolean, false) as is_autoconsumo,
               case
                   when coalesce(r.data ->> 'timestamp', '') <> '' then (r.data ->> 'timestamp')::timestamptz
                   else r.updated_at
               end as ts
          from public.account_records r, acc, day_bounds b
         where r.account_id = acc.id
           and r.collection = 'cash'
           and r.deleted_at is null
           and (
               ((r.data ->> 'timestamp') >= b.iso_lo and (r.data ->> 'timestamp') < b.iso_hi)
               or (coalesce(r.data ->> 'timestamp', '') = '' and r.updated_at >= b.start_ts and r.updated_at < b.end_ts)
           )
    ),
    cash_recs_day as (
        select c.*
          from cash_recs_day_raw c, day_bounds b
         where c.ts >= b.start_ts and c.ts < b.end_ts
    ),
    day_sales_union as (
        select s.device_id, s.total_usd
          from srv_sales_day s
         where not s.is_void
        union all
        select c.device_id, c.total_usd
          from cash_recs_day c
         where c.tipo in ('VENTA', 'VENTA_FIADA', 'VENTA_CASHEA')
           and c.status <> 'ANULADA'
           and not exists (
               select 1
                 from srv_sales_day s
                where (c.nube_sale_id is not null and s.sale_id = c.nube_sale_id)
                   or (c.local_id is not null and (s.local_id = c.local_id or s.sale_id = c.local_id))
           )
           -- Seguridad adicional: si una venta espejo llegó con timestamp del día pero existe
           -- anulada en public.sales en otro instante, verificar por PK/localId solo en ese caso raro.
           and not (
               c.nube_sale_id is not null
               and exists (
                   select 1 from public.sales s2, acc
                    where s2.account_id = acc.id
                      and s2.id::text = c.nube_sale_id
               )
           )
    ),
    sales_per_device as (
        select device_id,
               count(*)::int as ventas,
               coalesce(sum(total_usd), 0) as ventas_usd
          from day_sales_union
         group by device_id
    ),
    movements_per_device as (
        select c.device_id,
               coalesce(sum(c.total_usd) filter (
                   where c.tipo in ('COBRO_DEUDA', 'COBRO_CASHEA')
                     and c.status <> 'ANULADA'
                     and c.total_usd > 0
               ), 0) as cobros_usd,
               coalesce(sum(-c.total_usd) filter (
                   where c.tipo in ('GASTO_INTERNO', 'PAGO_PROVEEDOR')
                     and c.status <> 'ANULADA'
                     and c.afecta_caja = true
                     and c.is_autoconsumo = false
                     and c.total_usd < 0
               ), 0) as egresos_usd,
               coalesce(sum(c.total_usd) filter (
                   where c.tipo = 'APORTE_CAJA'
                     and c.status <> 'ANULADA'
                     and c.total_usd > 0
               ), 0) as aportes_usd
          from cash_recs_day c
         group by c.device_id
    ),
    latest_shift_event as (
        select distinct on (device_id)
               device_id,
               tipo,
               caja_cerrada
          from (
              select coalesce(
                         r.updated_by_device,
                         nullif(substring(r.id from '@([^@]+)$'), ''),
                         (select id from first_caja)
                     ) as device_id,
                     r.id as rec_id,
                     coalesce(r.data ->> 'tipo', '') as tipo,
                     coalesce((r.data ->> 'cajaCerrada')::boolean, false) as caja_cerrada,
                     case
                         when coalesce(r.data ->> 'timestamp', '') <> '' then (r.data ->> 'timestamp')::timestamptz
                         else r.updated_at
                     end as ts
                from public.account_records r, acc
               where r.account_id = acc.id
                 and r.collection = 'cash'
                 and r.deleted_at is null
                 and (r.data ->> 'tipo') in ('APERTURA_CAJA', 'REGISTRO_CIERRE')
                 and coalesce(r.data ->> 'status', '') <> 'ANULADA'
          ) se
         order by device_id,
                  ts desc,
                  case when tipo = 'REGISTRO_CIERRE' then 0 else 1 end,
                  rec_id desc
    ),
    shared_mode as (
        select coalesce(nube_private.is_shared_cash_drawer(acc.id), false) as enabled
          from acc
    ),
    open_shared as (
        select coalesce(sh.opened_by_device_id, (select id from first_caja)) as device_id
          from public.shared_cash_shifts sh, acc
         where sh.account_id = acc.id
           and sh.status = 'open'
         limit 1
    )
    select ac.id as device_id,
           ac.label,
           ac.caja_letter,
           ac.sede_id,
           ac.sede_name,
           coalesce(sp.ventas, 0) as ventas,
           coalesce(sp.ventas_usd, 0) as ventas_usd,
           coalesce(mp.cobros_usd, 0) as cobros_usd,
           coalesce(mp.egresos_usd, 0) as egresos_usd,
           coalesce(mp.aportes_usd, 0) as aportes_usd,
           case
               when (select enabled from shared_mode) then exists (
                   select 1 from open_shared os where os.device_id = ac.id
               )
               else coalesce(lse.tipo = 'APERTURA_CAJA' and lse.caja_cerrada = false, false)
           end as caja_abierta,
           case
               when lc.max_cash_ts is null then ls.max_sale_ts
               when ls.max_sale_ts is null then lc.max_cash_ts
               else greatest(lc.max_cash_ts, ls.max_sale_ts)
           end as ultima_actividad
      from active_cajas ac
      left join sales_per_device sp on sp.device_id = ac.id
      left join movements_per_device mp on mp.device_id = ac.id
      left join latest_shift_event lse on lse.device_id = ac.id
      left join lateral (
          select coalesce(s.device_at, s.server_at) as max_sale_ts
            from public.sales s, acc
           where s.account_id = acc.id
             and (s.device_id = ac.id or (ac.rn = 1 and s.device_id is null))
           order by coalesce(s.device_at, s.server_at) desc
           limit 1
      ) ls on true
      left join lateral (
          select case
                     when coalesce(r.data ->> 'timestamp', '') <> '' then (r.data ->> 'timestamp')::timestamptz
                     else r.updated_at
                 end as max_cash_ts
            from public.account_records r, acc
           where r.account_id = acc.id
             and r.collection = 'cash'
             and r.deleted_at is null
             and (
                 r.updated_by_device = ac.id
                 or (r.updated_by_device is null and nullif(substring(r.id from '@([^@]+)$'), '') = ac.id)
                 or (ac.rn = 1 and r.updated_by_device is null and nullif(substring(r.id from '@([^@]+)$'), '') is null)
             )
           order by r.updated_at desc
           limit 1
      ) lc on true
     order by ac.sede_name, ac.caja_letter;
$$;

revoke all on function public.cash_day_summary(date, text) from public, anon;
grant execute on function public.cash_day_summary(date, text) to authenticated;

notify pgrst, 'reload schema';
