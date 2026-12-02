-- Precios al Día Nube / LAN · 028 — El permiso de vender sin stock lo decide el servidor (A-07).
--
-- Auditoría 2026-11-30, hallazgo A-07: `process_checkout` confiaba en `p_allow_negative`, que la
-- caja manda desde su `localStorage.allow_negative_stock`. Con las herramientas del navegador se
-- podía encender en una caja y vender sin stock aunque el dueño lo tuviera apagado.
--
-- Ahora se lee `allow_negative_stock` de la configuración del negocio guardada en el servidor
-- (`account_records`, colección `settings`, id `pdn_business_config_v1`, la misma que sincroniza
-- `src/nube/businessConfigSync.js`). El parámetro `p_allow_negative` se conserva para no romper
-- cajas viejas, pero se ignora. Idempotente (create or replace).

create or replace function nube_private.allows_negative_stock(p_account uuid)
returns boolean
language sql stable security definer set search_path = public as $$
    select exists (
        select 1
          from public.account_records r
         where r.account_id = p_account
           and r.collection = 'settings'
           and r.id = 'pdn_business_config_v1'
           and r.deleted_at is null
           and r.data ->> 'allow_negative_stock' = 'true'
    );
$$;

revoke all on function nube_private.allows_negative_stock(uuid) from public, anon, authenticated;

create or replace function public.process_checkout(p_session uuid, p_sale jsonb, p_offline boolean default false, p_allow_negative boolean default false)
returns table (sale_id uuid, number text, already_registered boolean, shortages jsonb)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
    ctx record;
    v_sale_id uuid := (p_sale ->> 'id')::uuid;
    v_existing public.sales;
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

    insert into public.device_counters (device_id, last_number) values (ctx.device_id, 1)
    on conflict (device_id) do update set last_number = public.device_counters.last_number + 1
    returning last_number into v_n;
    v_number := '#' || coalesce(ctx.caja_letter, 'Z') || '-' || lpad(v_n::text, 5, '0');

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
