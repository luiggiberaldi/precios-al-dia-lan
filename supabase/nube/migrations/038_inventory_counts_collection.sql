-- Precios al Día Nube / LAN · 038 — Colección `inventory_counts` para conteos de mercancía (ciegos o visibles).
--
-- Permite que cualquier empleado con sesión de PIN (y permiso `inventory.count` en la app)
-- envíe el resultado de su conteo físico para revisión del dueño/encargado en otra caja o en la PWA Supervisor.
-- Solo dueño o administrador pueden borrar conteos. Idempotente.

alter table public.account_records drop constraint if exists account_records_collection_check;
alter table public.account_records add constraint account_records_collection_check
    check (collection in (
        'products', 'customers', 'suppliers', 'supplier_invoices',
        'payment_methods', 'settings', 'cash', 'cashea',
        'employees', 'payroll_entries', 'purchases',
        'holds', 'audit', 'inventory_counts'
    ));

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
        'holds', 'audit', 'inventory_counts'
    ) then
        raise exception 'Colección inválida' using errcode = '22023';
    end if;
    if p_collection not in ('customers', 'cash', 'cashea', 'holds', 'audit', 'inventory_counts') and v_role not in ('dueno', 'administrador') then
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

        if p_collection in ('audit', 'inventory_counts') and v_deleted and v_role not in ('dueno', 'administrador') then
            select r.version, r.updated_at, r.deleted_at
              into v_cur_version, v_cur_updated, v_cur_deleted
              from public.account_records r
             where r.account_id = v_account and r.collection = p_collection and r.id = v_id
             for update;
            if found and v_cur_deleted is not null then
                return query select v_id, v_cur_version, v_cur_updated, false, false, null::jsonb;
                continue;
            end if;
            return query
            update public.account_records r
               set version = r.version + 1, updated_at = now()
             where r.account_id = v_account and r.collection = p_collection and r.id = v_id and r.deleted_at is null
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
