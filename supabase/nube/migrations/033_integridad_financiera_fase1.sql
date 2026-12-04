-- 033_integridad_financiera_fase1.sql
-- Fase 1 "Reloj Suizo" (CASO-014):
--   Impide la doble reversión de cartera de clientes al anular una venta fiada o
--   con saldo a favor en modo LAN/Nube.
--   Si `process_void` / `void_sale_core` ya insertó la reversión `ANULACION` para
--   un `reversal_of` dado, `push_customer_movements` la reconoce como idempotente
--   aunque llegue desde un cliente con un `id` diferente, devolviendo el saldo
--   actual con `already_registered = true` sin volver a acreditar al cliente.

create or replace function public.push_customer_movements(p_session uuid, p_movements jsonb)
returns table (id text, customer_id text, balance_after numeric, already_registered boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
    v_account uuid; v_member uuid; v_role text; v_device text; v_sede uuid;
    v_m jsonb; v_id text; v_cust text; v_type text; v_dir text; v_amount numeric; v_balance numeric;
    v_source_type text; v_source_id text; v_reversal_of text;
    v_existing public.customer_movements;
begin
    if p_session is not null then
        select c.account_id, c.member_id, c.role, c.device_id, c.sede_id
          into v_account, v_member, v_role, v_device, v_sede
          from nube_private.session_context(p_session) c;
        if v_account is null then raise exception 'Tu sesión venció. Vuelve a entrar con tu PIN.' using errcode = '42501'; end if;
    else
        v_account := nube_private.owner_account_id();
        if v_account is null then raise exception 'Solo el dueño o un empleado con sesión' using errcode = '42501'; end if;
        v_role := 'dueno';
        select m.id into v_member from public.account_members m where m.account_id = v_account and m.role = 'dueno';
    end if;
    if jsonb_typeof(p_movements) <> 'array' or jsonb_array_length(p_movements) > 500 then
        raise exception 'Envía de 0 a 500 movimientos' using errcode = '22023';
    end if;

    for v_m in select * from jsonb_array_elements(p_movements) loop
        v_id := v_m ->> 'id';
        v_cust := v_m ->> 'customer_id';
        v_type := v_m ->> 'type';
        v_amount := round((v_m ->> 'amount_usd')::numeric, 2);
        v_source_type := v_m ->> 'source_type';
        v_source_id := v_m ->> 'source_id';
        v_reversal_of := nullif(trim(coalesce(v_m ->> 'reversal_of', '')), '');
        if coalesce(v_id, '') = '' or coalesce(v_cust, '') = '' or v_type is null or v_amount is null or v_amount = 'NaN'::numeric or v_amount < 0 then
            raise exception 'Movimiento de cliente inválido' using errcode = '22023';
        end if;

        -- A8: ajustes administrativos, anulaciones y migraciones solo dueño/administrador.
        if v_type in ('AJUSTE_CREDITO', 'AJUSTE_DEBITO', 'ANULACION', 'SALDO_INICIAL_MIGRADO')
           and v_role not in ('dueno', 'administrador') then
            raise exception 'Solo el dueño o un administrador pueden registrar %', v_type using errcode = '42501';
        end if;

        select * into v_existing from public.customer_movements cm where cm.id = v_id;
        if found then
            if v_existing.account_id <> v_account then raise exception 'Movimiento de otra cuenta' using errcode = '42501'; end if;
            return query select v_existing.id, v_existing.customer_id, v_existing.balance_after, true;
            continue;
        end if;

        v_dir := coalesce(v_m ->> 'direction', case
            when v_type in ('SALDO_INICIAL_MIGRADO', 'ABONO_DEUDA', 'VUELTO_ACREDITADO', 'DEVOLUCION_A_FAVOR', 'AJUSTE_CREDITO') then 'CREDIT'
            when v_type in ('VENTA_FIADA', 'SALDO_FAVOR_USADO', 'AJUSTE_DEBITO') then 'DEBIT'
        end);
        if v_dir is null then raise exception 'La anulación necesita su dirección (CREDIT o DEBIT)' using errcode = '22023'; end if;

        -- Bloqueo de la fila de saldo del cliente: dos cajas a la vez se ordenan aquí (E5).
        insert into public.customer_balances (account_id, customer_id, balance_usd) values (v_account, v_cust, 0) on conflict do nothing;
        select b.balance_usd into v_balance from public.customer_balances b
         where b.account_id = v_account and b.customer_id = v_cust for update;

        -- CASO-014 (FIN-RELOJ-01): una reversión ANULACION por `reversal_of` es única
        -- por (account_id, customer_id, reversal_of), aunque llegue con un `id` distinto
        -- al `void-rev:<orig>` generado por `process_void` / `void_sale_core`.
        if v_type = 'ANULACION' and v_reversal_of is not null then
            select * into v_existing
              from public.customer_movements cm
             where cm.account_id = v_account
               and cm.customer_id = v_cust
               and cm.type = 'ANULACION'
               and cm.reversal_of = v_reversal_of
             order by cm.seq asc
             limit 1;
            if found then
                return query select v_existing.id, v_existing.customer_id, v_existing.balance_after, true;
                continue;
            end if;
        end if;

        -- C8: SALDO_INICIAL_MIGRADO es único por (account_id, customer_id, source_id) o
        -- por (account_id, customer_id) para migraciones sin source_id distinto.
        if v_type = 'SALDO_INICIAL_MIGRADO' then
            select * into v_existing
              from public.customer_movements cm
             where cm.account_id = v_account
               and cm.customer_id = v_cust
               and cm.type = 'SALDO_INICIAL_MIGRADO'
               and (
                   (v_source_id is not null and cm.source_id = v_source_id)
                   or (v_source_id is null and cm.source_id is null)
                   or coalesce(v_source_type, 'MIGRATION') = 'MIGRATION'
               )
             order by cm.seq asc
             limit 1;
            if found then
                return query select v_existing.id, v_existing.customer_id, v_existing.balance_after, true;
                continue;
            end if;
        end if;

        v_balance := v_balance + case when v_dir = 'CREDIT' then v_amount else -v_amount end;
        update public.customer_balances b set balance_usd = v_balance, updated_at = now()
         where b.account_id = v_account and b.customer_id = v_cust;

        insert into public.customer_movements (id, account_id, customer_id, type, direction, amount_usd, balance_after,
            source_type, source_id, source_sale_id, reversal_of, reason, sede_id, device_id, member_id, device_at)
        values (v_id, v_account, v_cust, v_type, v_dir, v_amount, v_balance,
            v_source_type, v_source_id, v_m ->> 'source_sale_id', v_reversal_of, left(v_m ->> 'reason', 300),
            v_sede, v_device, v_member, (v_m ->> 'device_at')::timestamptz);

        return query select v_id, v_cust, v_balance, false;
    end loop;
end;
$$;
