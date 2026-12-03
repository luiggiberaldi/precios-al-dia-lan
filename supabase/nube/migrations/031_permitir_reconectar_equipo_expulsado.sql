-- Permite al dueño volver a registrar un equipo (mismo auth_user_id) que había sido expulsado.
-- Al expulsar un equipo (`revoked_at is not null`), su fila queda en histórico por integridad
-- referencial de ventas/sesiones, pero tenía `auth_user_id unique`. Desligar la fila revocada
-- con un UUID aleatorio antes de insertar la nueva deja que el mismo equipo físico vuelva a
-- conectarse sin ver «Ese equipo fue expulsado», respetando siempre licencia y sedes activas.

create or replace function public.register_device(
    p_device_user_id uuid, p_label text, p_role text default 'caja', p_sede_id uuid default null)
returns public.account_devices language plpgsql security definer set search_path = public, extensions as $$
declare
    v_account uuid := public.nube_owner_account_id();
    v_lic public.account_licenses;
    v_sede uuid;
    v_letter text;
    v_count integer;
    v_revoked_id text := null;
    v_row public.account_devices;
begin
    if v_account is null then raise exception 'Solo el dueño registra equipos' using errcode = '42501'; end if;
    if p_device_user_id is null or p_device_user_id = auth.uid() then
        raise exception 'El equipo necesita su propia sesión' using errcode = '22023';
    end if;
    if p_role not in ('caja', 'consulta') then raise exception 'Rol de equipo inválido' using errcode = '22023'; end if;

    -- Reintento del mismo equipo: si sigue activo devuelve el existente (G7);
    -- si fue expulsado antes, se permite re-vincularlo desligando su auth_user_id histórico.
    select * into v_row from public.account_devices where auth_user_id = p_device_user_id;
    if found then
        if v_row.revoked_at is null then
            if v_row.account_id <> v_account then raise exception 'Ese equipo es de otra cuenta' using errcode = '42501'; end if;
            return v_row;
        end if;
        v_revoked_id := v_row.id;
    end if;

    select * into v_lic from public.account_licenses where account_id = v_account for update;
    if v_lic.status = 'suspended' or (v_lic.expires_at is not null and v_lic.expires_at < now()) then
        raise exception 'La licencia no está activa' using errcode = 'P0001';
    end if;

    v_sede := coalesce(p_sede_id, (select id from public.sedes where account_id = v_account and archived_at is null order by created_at limit 1));
    if not exists (select 1 from public.sedes where id = v_sede and account_id = v_account and archived_at is null) then
        raise exception 'Sede inválida' using errcode = '22023';
    end if;

    if p_role = 'caja' then
        select count(*) into v_count from public.account_devices
            where account_id = v_account and role = 'caja' and revoked_at is null;
        if v_count >= v_lic.max_cajas then
            raise exception 'Tu licencia permite % caja(s). Expulsa una o amplía la licencia.', v_lic.max_cajas
                using errcode = 'P0001';
        end if;
        select l into v_letter from (
            select chr(65 + g) as l from generate_series(0, 25) g
        ) letters
        where l not in (select caja_letter from public.account_devices
                        where account_id = v_account and revoked_at is null and caja_letter is not null)
        order by l limit 1;
    end if;

    if v_revoked_id is not null then
        update public.account_devices set auth_user_id = gen_random_uuid() where id = v_revoked_id;
    end if;

    insert into public.account_devices (id, account_id, auth_user_id, sede_id, role, caja_letter, label, registered_by)
    values ('PDN-' || upper(encode(gen_random_bytes(16), 'hex')), v_account, p_device_user_id, v_sede,
            p_role, v_letter, btrim(p_label), auth.uid())
    returning * into v_row;
    return v_row;
end;
$$;

revoke all on function public.register_device(uuid, text, text, uuid) from public, anon;
grant execute on function public.register_device(uuid, text, text, uuid) to authenticated;

-- ROLLBACK
-- Restaurar la comprobación previa de `v_row.revoked_at is not null` de 001_cuentas_equipos_licencia.sql.
