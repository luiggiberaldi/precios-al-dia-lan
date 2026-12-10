-- 036_diferencias_inventario_limpias.sql
-- Evita ruido en `stock_discrepancies`:
--   1) `process_checkout`: solo crea alerta en `stock_discrepancies` cuando la sobreventa ocurrió
--      sin conexión (`p_offline = true`). Si el dueño encendió «Permitir stock negativo», las
--      ventas en línea en negativo son intencionales y no llenan la bandeja de alertas.
--   2) `process_stock_movements`: cuando se registra un `CONTEO` físico para un producto/sede,
--      auto-resuelve las diferencias abiertas de ese producto en esa sede.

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

    select coalesce(last_number, 0) into v_max_used
      from public.caja_letter_counters
     where account_id = ctx.account_id and caja_letter = v_letter;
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

    -- Solo alertar en stock_discrepancies si fue una sobreventa sin conexión (p_offline = true).
    if p_offline and jsonb_array_length(v_short) > 0 then
        insert into public.stock_discrepancies (account_id, sede_id, product_id, sale_id, expected_qty, sold_qty)
        select ctx.account_id, ctx.sede_id, s ->> 'product_id', v_sale_id, (s ->> 'available')::numeric, (s ->> 'requested')::numeric
        from jsonb_array_elements(v_short) s;
    end if;

    return query select v_sale_id, v_number, false, v_short;
end;
$$;

revoke all on function public.process_checkout(uuid, jsonb, boolean, boolean) from public, anon;
grant execute on function public.process_checkout(uuid, jsonb, boolean, boolean) to authenticated;

create or replace function public.process_stock_movements(p_session uuid, p_reason text, p_movements jsonb, p_reference text default null, p_sede_id uuid default null)
returns table (id uuid, product_id text, qty numeric, already_registered boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
    v_account uuid; v_member uuid; v_role text; v_device text; v_sede uuid;
    v_device_role text;
    v_mov jsonb; v_id uuid; v_qty numeric; v_level numeric; v_pid text;
begin
    if p_session is not null then
        select c.account_id, c.member_id, c.role, c.device_id, c.sede_id into v_account, v_member, v_role, v_device, v_sede
        from nube_private.session_context(p_session) c;
        if v_account is null then raise exception 'Tu sesión venció. Vuelve a entrar con tu PIN.' using errcode = '42501'; end if;
        select d.role into v_device_role from public.account_devices d where d.id = v_device;
    else
        v_account := nube_private.owner_account_id();
        if v_account is null then raise exception 'Solo el dueño o un empleado con sesión' using errcode = '42501'; end if;
        v_role := 'dueno';
        v_device_role := 'owner';
        select m.id into v_member from public.account_members m where m.account_id = v_account and m.role = 'dueno';
        v_sede := coalesce(p_sede_id, (select s.id from public.sedes s where s.account_id = v_account and s.archived_at is null order by s.created_at limit 1));
    end if;
    if v_role not in ('dueno', 'administrador') then raise exception 'Solo el dueño o un administrador mueven inventario' using errcode = '42501'; end if;
    if p_reason not in ('COMPRA', 'AJUSTE', 'CONTEO', 'INICIAL') then raise exception 'Motivo inválido' using errcode = '22023'; end if;
    if p_sede_id is not null and p_session is not null and p_sede_id <> v_sede then
        if coalesce(v_device_role, '') = 'consulta' then
            v_sede := p_sede_id;
        else
            raise exception 'Este equipo solo mueve el inventario de su sede' using errcode = '42501';
        end if;
    elsif p_sede_id is not null and coalesce(v_device_role, '') = 'consulta' then
        v_sede := p_sede_id;
    end if;
    if not exists (select 1 from public.sedes s where s.id = v_sede and s.account_id = v_account and s.archived_at is null) then
        raise exception 'Sede inválida' using errcode = '22023';
    end if;
    if jsonb_typeof(p_movements) <> 'array' or jsonb_array_length(p_movements) > 1000 then raise exception 'Envía de 0 a 1000 movimientos' using errcode = '22023'; end if;

    for v_mov in select * from jsonb_array_elements(p_movements) loop
        v_id := (v_mov ->> 'id')::uuid;
        v_pid := v_mov ->> 'product_id';
        v_qty := (v_mov ->> 'qty')::numeric;
        if v_id is null or coalesce(v_pid, '') = '' or v_qty is null then raise exception 'Movimiento inválido' using errcode = '22023'; end if;

        if exists (select 1 from public.stock_movements m where m.id = v_id) then
            return query select v_id, v_pid, v_qty, true;   -- reintento (G7)
            continue;
        end if;

        if p_reason = 'CONTEO' then
            insert into public.stock_levels (account_id, sede_id, product_id, qty) values (v_account, v_sede, v_pid, 0) on conflict do nothing;
            select l.qty into v_level from public.stock_levels l
             where l.account_id = v_account and l.sede_id = v_sede and l.product_id = v_pid for update;
            -- Al confirmar conteo físico, limpiar diferencias abiertas de este producto en esta sede.
            update public.stock_discrepancies
               set resolved_at = now(),
                   resolved_by = v_member,
                   resolution_note = 'Auto-resuelta por conteo físico'
             where account_id = v_account
               and sede_id = v_sede
               and product_id = v_pid
               and resolved_at is null;
            v_qty := v_qty - v_level;
            if v_qty = 0 then
                return query select v_id, v_pid, 0::numeric, false;
                continue;
            end if;
        elsif p_reason in ('COMPRA', 'INICIAL') and v_qty <= 0 then
            raise exception 'La cantidad de % debe ser positiva', p_reason using errcode = '22023';
        elsif v_qty = 0 then
            continue;
        end if;

        insert into public.stock_movements (id, account_id, sede_id, product_id, qty, reason, reference, device_id, member_id, note)
        values (v_id, v_account, v_sede, v_pid, v_qty, p_reason, p_reference, v_device, v_member, left(v_mov ->> 'note', 300));
        return query select v_id, v_pid, v_qty, false;
    end loop;
end;
$$;

revoke all on function public.process_stock_movements(uuid, text, jsonb, text, uuid) from public, anon;
grant execute on function public.process_stock_movements(uuid, text, jsonb, text, uuid) to authenticated;
