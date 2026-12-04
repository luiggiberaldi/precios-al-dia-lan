-- Precios al Día Nube / LAN · 032 — Evitar choque de correlativos al reconectar o reemplazar una caja.
--
-- ERR-035: Al expulsar y reconectar una caja (o vincular un equipo nuevo que hereda la misma letra
-- `caja_letter`, por ejemplo 'B'), `register_device` creaba un `device_id` nuevo sin fila en
-- `device_counters`. Al cobrar, `process_checkout` arrancaba desde 1 (`#B-00001`) y chocaba con
-- `sales_account_id_number_key` porque `#B-00001` ya existía en el histórico de `public.sales`.
--
-- Solución:
-- 1) Sincronizar `device_counters` de los equipos activos con el máximo número real en `public.sales`
--    para su `(account_id, caja_letter)`.
-- 2) En `process_checkout`, serializar la numeración por `(account_id, letra)` con
--    `pg_advisory_xact_lock` y tomar `greatest(device_counters.last_number, max_used_en_sales) + 1`,
--    además de no truncar números >= 100000 con `lpad`.
--
-- Idempotente.

-- 1) Backfill seguro de contadores existentes / equipos activos.
insert into public.device_counters (device_id, last_number)
select d.id,
       coalesce((
           select max(substring(s.number from length('#' || coalesce(d.caja_letter, 'Z') || '-') + 1)::integer)
             from public.sales s
            where s.account_id = d.account_id
              and s.number like '#' || coalesce(d.caja_letter, 'Z') || '-%'
              and substring(s.number from length('#' || coalesce(d.caja_letter, 'Z') || '-') + 1) ~ '^[0-9]+$'
       ), 0) as max_used
  from public.account_devices d
 where d.revoked_at is null
on conflict (device_id) do update
   set last_number = greatest(public.device_counters.last_number, excluded.last_number);

-- 2) process_checkout a prueba de letras reutilizadas y respaldos atrasados.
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

    -- Cantidades por producto (sumadas) en orden fijo: los bloqueos siempre en el mismo
    -- orden evitan que dos cajas se traben entre sí.
    create temporary table if not exists pg_temp.nube_checkout_items (product_id text primary key, qty numeric) on commit drop;
    truncate pg_temp.nube_checkout_items;
    insert into pg_temp.nube_checkout_items (product_id, qty)
    select it ->> 'product_id', sum((it ->> 'qty')::numeric)
    from jsonb_array_elements(p_sale -> 'items') it
    group by it ->> 'product_id';
    if exists (select 1 from pg_temp.nube_checkout_items where product_id is null or product_id = '' or qty is null or qty <= 0) then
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

    -- A-07: p_allow_negative se ignora; manda la configuración del negocio en el servidor.
    if jsonb_array_length(v_short) > 0 and not p_offline and not nube_private.allows_negative_stock(ctx.account_id) then
        raise exception 'Sin stock suficiente: %', (
            select string_agg(format('%s (hay %s, pides %s)', s ->> 'product_id', s ->> 'available', s ->> 'requested'), '; ')
            from jsonb_array_elements(v_short) s
        ) using errcode = 'P0001', detail = v_short::text;
    end if;

    -- ERR-035: garantizar correlativo único por (cuenta, letra) aunque se reutilice la letra de una caja expulsada.
    v_letter := coalesce(ctx.caja_letter, 'Z');
    v_prefix := '#' || v_letter || '-';

    perform pg_advisory_xact_lock(hashtext(ctx.account_id::text || ':' || v_letter));

    select coalesce(max(substring(s.number from length(v_prefix) + 1)::integer), 0)
      into v_max_used
      from public.sales s
     where s.account_id = ctx.account_id
       and s.number like v_prefix || '%'
       and substring(s.number from length(v_prefix) + 1) ~ '^[0-9]+$';

    insert into public.device_counters (device_id, last_number)
    values (ctx.device_id, v_max_used + 1)
    on conflict (device_id) do update
       set last_number = greatest(public.device_counters.last_number, v_max_used) + 1
    returning last_number into v_n;

    v_number := v_prefix || lpad(v_n::text, greatest(5, length(v_n::text)), '0');

    insert into public.sales (id, account_id, sede_id, device_id, member_id, number, total_usd, total_bs, rate, payload, offline, device_at)
    values (v_sale_id, ctx.account_id, ctx.sede_id, ctx.device_id, ctx.member_id, v_number,
            (p_sale ->> 'total_usd')::numeric, (p_sale ->> 'total_bs')::numeric, (p_sale ->> 'rate')::numeric,
            coalesce(p_sale -> 'payload', '{}'::jsonb), p_offline, (p_sale ->> 'device_at')::timestamptz);

    insert into public.stock_movements (id, account_id, sede_id, product_id, qty, reason, reference, device_id, member_id, device_at)
    select gen_random_uuid(), ctx.account_id, ctx.sede_id, i.product_id, -i.qty, 'VENTA', v_sale_id::text,
           ctx.device_id, ctx.member_id, (p_sale ->> 'device_at')::timestamptz
    from pg_temp.nube_checkout_items i;

    -- Sobreventa: se guarda igual y queda una diferencia pendiente para el dueño (G10).
    insert into public.stock_discrepancies (account_id, sede_id, product_id, sale_id, expected_qty, sold_qty)
    select ctx.account_id, ctx.sede_id, s ->> 'product_id', v_sale_id, (s ->> 'available')::numeric, (s ->> 'requested')::numeric
    from jsonb_array_elements(v_short) s;

    return query select v_sale_id, v_number, false, v_short;
end;
$$;

revoke all on function public.process_checkout(uuid, jsonb, boolean, boolean) from public, anon;
grant execute on function public.process_checkout(uuid, jsonb, boolean, boolean) to authenticated;

-- ROLLBACK
-- Volver a aplicar supabase/nube/migrations/028_stock_negativo_desde_servidor.sql.
