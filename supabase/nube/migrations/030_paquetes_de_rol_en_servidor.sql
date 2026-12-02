-- Precios al Día Nube / LAN · 030 — Paquetes de rol y permisos personalizados también en el servidor.
--
-- CASO-012 (2026-11-30). El dueño puede crear «paquetes de rol» (p. ej. un cajero que además
-- anula) y asignarlos a empleados. Viven en `pda_rbac_config_v1`, dentro de la configuración del
-- negocio (`account_records`, settings/pdn_business_config_v1), junto con la matriz por rol y las
-- excepciones por empleado. Hasta ahora el servidor ignoraba todo eso y solo miraba el rol: un
-- cajero con permiso de anular veía el botón, pero el servidor lo rechazaba.
--
-- `nube_private.member_has_permission` aplica la MISMA regla que `can()` en la caja:
--   dueño → todo; excepción del empleado (deny gana) > paquete (si su rol es el rol base) >
--   matriz personalizada del rol > matriz de fábrica (`has_permission`).
-- La usan `process_void` (redefinida sobre el núcleo de la 029) y `process_void_authorized`.
-- Idempotente.

create or replace function nube_private.app_role(p_role text)
returns text language sql immutable set search_path = public as $$
    select case p_role
        when 'dueno' then 'DUENO'
        when 'administrador' then 'ENCARGADO'
        when 'inventario' then 'INVENTARIO'
        when 'cajero' then 'CAJERO'
        else upper(coalesce(p_role, '')) end;
$$;

create or replace function nube_private.rbac_config(p_account uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
    v_raw jsonb;
begin
    select r.data -> 'pda_rbac_config_v1' into v_raw
      from public.account_records r
     where r.account_id = p_account and r.collection = 'settings'
       and r.id = 'pdn_business_config_v1' and r.deleted_at is null;
    if v_raw is null then return '{}'::jsonb; end if;
    -- En la caja se guarda como texto JSON; si alguna vez llega como objeto, también sirve.
    if jsonb_typeof(v_raw) = 'string' then
        begin
            return (v_raw #>> '{}')::jsonb;
        exception when others then
            return '{}'::jsonb;
        end;
    end if;
    return case when jsonb_typeof(v_raw) = 'object' then v_raw else '{}'::jsonb end;
end;
$$;

create or replace function nube_private.member_has_permission(p_member uuid, p_permission text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
    v_m public.account_members;
    v_cfg jsonb;
    v_app text;
    v_ov jsonb;
    v_pack jsonb;
    v_custom jsonb;
begin
    select * into v_m from public.account_members where id = p_member and active;
    if not found then return false; end if;
    if v_m.role = 'dueno' then return true; end if;
    v_cfg := nube_private.rbac_config(v_m.account_id);
    v_app := nube_private.app_role(v_m.role);

    v_ov := v_cfg -> 'memberOverrides' -> (v_m.id::text);
    if jsonb_typeof(v_ov -> 'deny') = 'array' and (v_ov -> 'deny') ? p_permission then return false; end if;
    if jsonb_typeof(v_ov -> 'allow') = 'array' and (v_ov -> 'allow') ? p_permission then return true; end if;

    v_pack := v_cfg -> 'rolePacks' -> (v_cfg -> 'memberPacks' ->> (v_m.id::text));
    if v_pack is not null and v_pack ->> 'baseRole' = v_app then
        if jsonb_typeof(v_pack -> 'deny') = 'array' and (v_pack -> 'deny') ? p_permission then return false; end if;
        if jsonb_typeof(v_pack -> 'allow') = 'array' and (v_pack -> 'allow') ? p_permission then return true; end if;
    end if;

    v_custom := v_cfg -> 'rolePermissions' -> v_app;
    if jsonb_typeof(v_custom) = 'array' then return v_custom ? p_permission; end if;

    return nube_private.has_permission(v_m.role, p_permission);
end;
$$;

-- Anular con la sesión de quien está conectado: ahora vale para cualquiera con el permiso
-- (antes solo dueño o administrador). Mismo efecto que la 019, sobre el núcleo de la 029.
create or replace function public.process_void(p_session uuid, p_sale_id uuid, p_reason text default null)
returns table (sale_id uuid, number text, already_voided boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
    v_account uuid; v_member uuid; v_role text; v_device text;
begin
    if p_session is not null then
        select c.account_id, c.member_id, c.role, c.device_id
          into v_account, v_member, v_role, v_device
          from nube_private.session_context(p_session) c;
        if v_account is null then raise exception 'Tu sesión venció. Vuelve a entrar con tu PIN.' using errcode = '42501'; end if;
    else
        v_account := nube_private.owner_account_id();
        if v_account is null then raise exception 'Solo el dueño o un empleado con sesión anulan ventas' using errcode = '42501'; end if;
        v_role := 'dueno';
        select m.id into v_member from public.account_members m where m.account_id = v_account and m.role = 'dueno';
    end if;
    if not nube_private.member_has_permission(v_member, 'sales.void') then
        raise exception 'No tienes permiso para anular ventas: pide el carnet o el PIN de un encargado' using errcode = '42501';
    end if;
    return query select * from nube_private.void_sale_core(v_account, v_member, v_device, p_sale_id, p_reason);
end;
$$;

-- Anulación autorizada (029): el permiso del autorizador también respeta paquetes y excepciones.
create or replace function public.process_void_authorized(
    p_sale_id uuid, p_reason text, p_auth jsonb, p_void_id uuid,
    p_offline boolean default false, p_device_at timestamptz default null)
returns table (sale_id uuid, number text, already_voided boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
    v_device public.account_devices;
    v_member public.account_members;
    v_method text := p_auth ->> 'method';
    v_key text;
    v_expected text;
    v_res record;
begin
    select * into v_device from public.account_devices d
     where d.auth_user_id = auth.uid() and d.revoked_at is null limit 1;
    if not found then raise exception 'Este equipo no está registrado o fue expulsado' using errcode = '42501'; end if;
    if p_void_id is null or p_sale_id is null then raise exception 'Faltan datos de la anulación' using errcode = '22023'; end if;

    begin
        select * into v_member from public.account_members m
         where m.id = (p_auth ->> 'member_id')::uuid and m.account_id = v_device.account_id and m.active;
    exception when invalid_text_representation then
        raise exception 'Autorización inválida' using errcode = '22023';
    end;
    if v_member.id is null then raise exception 'Quien autorizó no es un empleado activo' using errcode = '42501'; end if;
    if not nube_private.member_has_permission(v_member.id, 'sales.void') then
        raise exception '% no tiene permiso para anular ventas', v_member.display_name using errcode = '42501';
    end if;

    v_key := case v_method
        when 'badge' then (select b.proof_key from public.member_badges b where b.member_id = v_member.id)
        when 'pin' then nube_private.offline_pin_proof_key(v_member.id)
        else null end;
    if v_key is null then
        raise exception 'No se pudo comprobar la autorización (carnet revocado o PIN sin llave)' using errcode = '42501';
    end if;
    v_expected := encode(sha256(convert_to(v_key || ':' || p_void_id::text || ':' || p_sale_id::text, 'UTF8')), 'hex');
    if v_expected <> coalesce(p_auth ->> 'proof', '') then
        raise exception 'La autorización no es válida' using errcode = '42501';
    end if;

    select * into v_res from nube_private.void_sale_core(v_device.account_id, v_member.id, v_device.id, p_sale_id, p_reason);
    if not v_res.already_voided then
        update public.sales
           set voided_offline = coalesce(p_offline, false), void_auth_method = v_method,
               void_authorized_by = v_member.id, void_device_at = p_device_at
         where id = p_sale_id;
    end if;
    return query select v_res.sale_id, v_res.number, v_res.already_voided;
end;
$$;

revoke all on function nube_private.app_role(text), nube_private.rbac_config(uuid),
    nube_private.member_has_permission(uuid, text) from public, anon, authenticated;

notify pgrst, 'reload schema';
