-- 034_blindaje_lan_fase4.sql
-- Fase 4 "Reloj Suizo" (CASO-017):
--   1) process_checkout: rechaza `qty = 'NaN'`, `total_usd`/`total_bs` negativos o NaN, y `rate <= 0` o NaN.
--   2) push_supplier_movements: rechaza `amount_usd = 'NaN'`.
--   3) supplier_movements: trigger de inmutabilidad (BEFORE UPDATE OR DELETE), igual que stock y clientes.
--   4) push_records_v2 (caja compartida): cualquier movimiento rezagado de un turno ya cerrado
--      en `shared_cash_shifts` entra con `cajaCerrada = true` (no solo APERTURA_CAJA).

-- ─── 1. process_checkout con validación anti-NaN y anti-negativos ───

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

-- ─── 2. push_supplier_movements anti-NaN + inmutabilidad de supplier_movements ───

create or replace function public.push_supplier_movements(p_session uuid, p_movements jsonb)
returns table (id text, supplier_id text, debt_after numeric, already_registered boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
    v_account uuid; v_member uuid; v_role text; v_device text; v_sede uuid;
    v_m jsonb; v_id text; v_sup text; v_type text; v_dir text; v_amount numeric; v_debt numeric;
    v_existing public.supplier_movements;
begin
    if p_session is not null then
        select c.account_id, c.member_id, c.role, c.device_id, c.sede_id
          into v_account, v_member, v_role, v_device, v_sede
          from nube_private.session_context(p_session) c;
        if v_account is null then raise exception 'Tu sesión venció. Vuelve a entrar con tu PIN.' using errcode = '42501'; end if;
    else
        v_account := nube_private.owner_account_id();
        if v_account is null then raise exception 'Solo el dueño o un administrador pueden mover cuentas de proveedores' using errcode = '42501'; end if;
        v_role := 'dueno';
        select m.id into v_member from public.account_members m where m.account_id = v_account and m.role = 'dueno';
    end if;
    if v_role not in ('dueno', 'administrador') then
        raise exception 'Solo el dueño o un administrador pueden mover cuentas de proveedores' using errcode = '42501';
    end if;
    if jsonb_typeof(p_movements) <> 'array' or jsonb_array_length(p_movements) > 500 then
        raise exception 'Envía de 0 a 500 movimientos' using errcode = '22023';
    end if;

    for v_m in select * from jsonb_array_elements(p_movements) loop
        v_id := v_m ->> 'id';
        v_sup := v_m ->> 'supplier_id';
        v_type := v_m ->> 'type';
        v_amount := round((v_m ->> 'amount_usd')::numeric, 2);
        if coalesce(v_id, '') = '' or coalesce(v_sup, '') = '' or v_type is null or v_amount is null or v_amount = 'NaN'::numeric or v_amount < 0 then
            raise exception 'Movimiento de proveedor inválido' using errcode = '22023';
        end if;

        select * into v_existing from public.supplier_movements sm where sm.id = v_id;
        if found then
            if v_existing.account_id <> v_account then raise exception 'Movimiento de otra cuenta' using errcode = '42501'; end if;
            return query select v_existing.id, v_existing.supplier_id, v_existing.debt_after, true;
            continue;
        end if;

        v_dir := coalesce(v_m ->> 'direction', case
            when v_type in ('FACTURA', 'AJUSTE_DEBITO', 'ANULACION_PAGO', 'SALDO_INICIAL_MIGRADO') then 'DEBIT'
            when v_type in ('PAGO', 'AJUSTE_CREDITO') then 'CREDIT'
        end);
        if v_dir is null then raise exception 'Dirección de movimiento de proveedor inválida' using errcode = '22023'; end if;

        insert into public.supplier_balances (account_id, supplier_id, debt_usd)
        values (v_account, v_sup, 0) on conflict do nothing;

        select b.debt_usd into v_debt from public.supplier_balances b
         where b.account_id = v_account and b.supplier_id = v_sup for update;

        v_debt := round(v_debt + case when v_dir = 'DEBIT' then v_amount else -v_amount end, 2);
        update public.supplier_balances b set debt_usd = v_debt, updated_at = now()
         where b.account_id = v_account and b.supplier_id = v_sup;

        insert into public.supplier_movements (
            id, account_id, supplier_id, type, direction, amount_usd, debt_after,
            invoice_id, source_id, reason, sede_id, device_id, member_id, device_at
        ) values (
            v_id, v_account, v_sup, v_type, v_dir, v_amount, v_debt,
            v_m ->> 'invoice_id', v_m ->> 'source_id', left(v_m ->> 'reason', 300),
            v_sede, v_device, v_member, (v_m ->> 'device_at')::timestamptz
        );

        return query select v_id, v_sup, v_debt, false;
    end loop;
end;
$$;

create or replace function nube_private.reject_supplier_ledger_change()
returns trigger language plpgsql set search_path = public as $$
begin
    raise exception 'El libro de proveedores no se edita ni se borra: registra un ajuste o anulación.' using errcode = '42501';
end;
$$;

drop trigger if exists supplier_movements_no_change on public.supplier_movements;
create trigger supplier_movements_no_change before update or delete on public.supplier_movements
    for each row execute function nube_private.reject_supplier_ledger_change();

-- ─── 3. push_records_v2: ningún registro rezagado reabre un turno cerrado en caja compartida ───

create or replace function public.push_records_v2(p_session uuid, p_collection text, p_records jsonb)
returns table (id text, version integer, updated_at timestamptz, merged boolean, rejected boolean, data jsonb)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
    v_account uuid;
    v_role text;
    v_member uuid;
    v_device text;
    v_rec jsonb;
    v_data jsonb;
    v_id text;
    v_deleted boolean;
    v_base integer;
    v_base_data jsonb;
    v_cur_version integer;
    v_cur_data jsonb;
    v_cur_deleted timestamptz;
    v_cur_updated timestamptz;
    v_merged boolean;
    v_owner_device text;
    v_balance numeric;
    v_shared_cash boolean;
    v_existing_cash jsonb;
    v_shift_status text;
begin
    if p_session is not null then
        select m.account_id, m.role, m.id into v_account, v_role, v_member
        from public.nube_session_member(p_session) m where m.id is not null;
        if v_account is null then raise exception 'Tu sesión venció. Vuelve a entrar con tu PIN.' using errcode = '42501'; end if;
        select d.id into v_device from public.account_devices d where d.auth_user_id = auth.uid() and d.revoked_at is null;
    else
        v_account := nube_private.owner_account_id();
        if v_account is null then raise exception 'Solo el dueño o un empleado con sesión pueden guardar' using errcode = '42501'; end if;
        v_role := 'dueno';
        select m.id into v_member from public.account_members m where m.account_id = v_account and m.role = 'dueno';
    end if;

    if p_collection not in (
        'products', 'customers', 'suppliers', 'supplier_invoices',
        'payment_methods', 'settings', 'cash', 'cashea',
        'employees', 'payroll_entries', 'purchases',
        'holds', 'audit'
    ) then
        raise exception 'Colección inválida' using errcode = '22023';
    end if;
    if p_collection not in ('customers', 'cash', 'cashea', 'holds', 'audit') and v_role not in ('dueno', 'administrador') then
        raise exception 'Solo el dueño o un administrador pueden cambiar esto' using errcode = '42501';
    end if;
    if p_collection = 'cash' and v_device is null then
        raise exception 'Los registros de caja se suben desde una caja registrada' using errcode = '42501';
    end if;
    if jsonb_typeof(p_records) <> 'array' or jsonb_array_length(p_records) > 500 then
        raise exception 'Envía de 0 a 500 registros por vez' using errcode = '22023';
    end if;

    v_shared_cash := (p_collection = 'cash') and nube_private.is_shared_cash_drawer(v_account);

    for v_rec in select * from jsonb_array_elements(p_records) loop
        v_id := coalesce(v_rec ->> 'id', '');
        if v_id = '' then raise exception 'Registro sin id' using errcode = '22023'; end if;
        v_data := nube_private.strip_ledger_fields(p_collection, coalesce(v_rec -> 'data', '{}'::jsonb));
        if jsonb_typeof(v_data) <> 'object' then raise exception 'Registro inválido' using errcode = '22023'; end if;
        if pg_column_size(v_data) > 100000 then
            raise exception 'El registro % es demasiado grande (¿imagen incrustada?)', v_id using errcode = '22023';
        end if;
        v_deleted := coalesce((v_rec ->> 'deleted')::boolean, false);
        v_base := case when jsonb_typeof(v_rec -> 'base_version') = 'number' then (v_rec ->> 'base_version')::integer end;
        v_merged := false;
        v_existing_cash := null;

        if p_collection = 'cash' then
            select r.updated_by_device, case when r.deleted_at is null then r.data else null end
              into v_owner_device, v_existing_cash
              from public.account_records r
             where r.account_id = v_account and r.collection = 'cash' and r.id = v_id;
            if v_owner_device is not null and v_owner_device <> v_device and not v_shared_cash then
                raise exception 'Ese registro de caja es de otra caja' using errcode = '42501';
            end if;
        end if;

        if p_collection = 'audit' and v_deleted and v_role not in ('dueno', 'administrador') then
            select r.version, r.updated_at, r.deleted_at
              into v_cur_version, v_cur_updated, v_cur_deleted
              from public.account_records r
             where r.account_id = v_account and r.collection = 'audit' and r.id = v_id
             for update;
            if found and v_cur_deleted is not null then
                return query select v_id, v_cur_version, v_cur_updated, false, false, null::jsonb;
                continue;
            end if;
            return query
            update public.account_records r
               set version = r.version + 1, updated_at = now()
             where r.account_id = v_account and r.collection = 'audit' and r.id = v_id and r.deleted_at is null
            returning r.id, r.version, r.updated_at, false, true, null::jsonb;
            if not found then
                return query select v_id, 0, now(), false, true, null::jsonb;
            end if;
            continue;
        end if;

        if p_collection = 'customers' and v_deleted and v_role not in ('dueno', 'administrador') then
            select r.version, r.updated_at, r.deleted_at
              into v_cur_version, v_cur_updated, v_cur_deleted
              from public.account_records r
             where r.account_id = v_account and r.collection = 'customers' and r.id = v_id
             for update;
            if found and v_cur_deleted is not null then
                return query select v_id, v_cur_version, v_cur_updated, false, false, null::jsonb;
                continue;
            end if;
            return query
            update public.account_records r
               set version = r.version + 1, updated_at = now()
             where r.account_id = v_account and r.collection = 'customers' and r.id = v_id and r.deleted_at is null
            returning r.id, r.version, r.updated_at, false, true, null::jsonb;
            if not found then
                return query select v_id, 0, now(), false, true, null::jsonb;
            end if;
            continue;
        end if;

        if p_collection = 'customers' and v_deleted then
            select coalesce((
                select b.balance_usd from public.customer_balances b
                 where b.account_id = v_account and b.customer_id = v_id
            ), 0) into v_balance;
            if abs(v_balance) > 0.005 then
                return query
                update public.account_records r
                   set version = r.version + 1, updated_at = now()
                 where r.account_id = v_account and r.collection = 'customers' and r.id = v_id and r.deleted_at is null
                returning r.id, r.version, r.updated_at, false, true, null::jsonb;
                if not found then
                    return query select v_id, 0, now(), false, true, null::jsonb;
                end if;
                continue;
            end if;
        end if;

        if not v_deleted and v_base is not null then
            select r.version, r.data into v_cur_version, v_cur_data
              from public.account_records r
             where r.account_id = v_account
               and r.collection = p_collection
               and r.id = v_id
               and r.deleted_at is null
             for update;
            if found and v_cur_version > v_base then
                select h.data into v_base_data from public.account_record_history h
                 where h.account_id = v_account and h.collection = p_collection and h.id = v_id and h.version = v_base;
                if found then
                    v_data := nube_private.merge_record_3way(v_base_data, v_cur_data, v_data);
                    v_merged := true;
                end if;
            end if;
        end if;

        if v_shared_cash and not v_deleted then
            if v_existing_cash is not null then
                if coalesce((v_existing_cash ->> 'cajaCerrada')::boolean, false) = true
                   and coalesce((v_data ->> 'cajaCerrada')::boolean, false) = false then
                    v_data := v_data || jsonb_build_object('cajaCerrada', true)
                        || case when v_existing_cash ? 'cierreId' then jsonb_build_object('cierreId', v_existing_cash -> 'cierreId') else '{}'::jsonb end
                        || case when v_existing_cash ? 'shiftId' and not (v_data ? 'shiftId') then jsonb_build_object('shiftId', v_existing_cash -> 'shiftId') else '{}'::jsonb end;
                    v_merged := true;
                end if;
                if coalesce(v_existing_cash ->> 'status', '') = 'ANULADA'
                   and coalesce(v_data ->> 'status', '') <> 'ANULADA' then
                    v_data := v_data || jsonb_build_object('status', 'ANULADA');
                    v_merged := true;
                end if;
            end if;

            -- CASO-017 (ERR-052): cualquier movimiento rezagado (no solo APERTURA_CAJA) cuyo
            -- shiftId ya esté cerrado en shared_cash_shifts entra marcado como cerrado para no
            -- contaminar el turno siguiente.
            if coalesce((v_data ->> 'cajaCerrada')::boolean, false) = false
               and coalesce(v_data ->> 'shiftId', '') <> '' then
                select s.status into v_shift_status
                  from public.shared_cash_shifts s
                 where s.account_id = v_account and s.id = (v_data ->> 'shiftId');
                if v_shift_status = 'closed' then
                    v_data := v_data || jsonb_build_object('cajaCerrada', true, 'lateAfterClose', true);
                    v_merged := true;
                end if;
            end if;
        end if;

        return query
        insert into public.account_records as r (account_id, collection, id, data, deleted_at, updated_by_device, updated_by_member)
        values (v_account, p_collection, v_id, v_data, case when v_deleted then now() end, v_device, v_member)
        on conflict (account_id, collection, id) do update
            set data = excluded.data,
                deleted_at = excluded.deleted_at,
                version = r.version + 1,
                updated_at = now(),
                updated_by_device = case
                    when v_shared_cash and r.updated_by_device is not null then r.updated_by_device
                    else excluded.updated_by_device
                end,
                updated_by_member = excluded.updated_by_member
        returning r.id, r.version, r.updated_at, v_merged, false, case when v_merged then r.data end;
    end loop;
end;
$$;
