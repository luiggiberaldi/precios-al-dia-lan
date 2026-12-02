-- Precios al Día Nube / LAN · 029 — Carnets en el servidor y anulación autorizada (también sin conexión).
--
-- CASO-011 (2026-11-30). Antes:
--   · Las huellas de los carnets vivían en la configuración del negocio (`pda_rbac_config_v1`):
--     un administrador podía inventarse un carnet del dueño, y un empleado desactivado seguía
--     con su carnet válido.
--   · Un cajero autorizado con carnet o PIN de un encargado no podía anular: `process_void`
--     exige que la SESIÓN sea de dueño o administrador.
--   · Anular exigía conexión (A-08).
--
-- Ahora:
--   · `member_badges`: una fila por empleado, con su verificador (sal + huella iterada, que se
--     reparte a las cajas para reconocer el carnet sin conexión) y su `proof_key` (solo queda en
--     el servidor). La caja nunca guarda el código del carnet: con él calcula la llave y firma
--     cada anulación (`proof = sha256(llave:void_id:sale_id)`). El servidor comprueba esa firma.
--   · Solo el dueño hace carnets de administradores y del dueño; un administrador, de cajeros e
--     inventario (y el suyo).
--   · `process_void_authorized`: anula con la identidad del EQUIPO (no hace falta la sesión de
--     quien esté conectado al subir la cola) y la prueba del autorizador (carnet o PIN). Queda
--     marcado si fue sin conexión y con qué método.
--   · `nube_private.offline_pin_proof_key`: en la nube devuelve null (el PIN sin conexión no se
--     puede comprobar); la Caja Principal LAN la reemplaza para leer la llave del PIN.
-- Idempotente.

create table if not exists public.member_badges (
    member_id   uuid primary key references public.account_members(id) on delete cascade,
    account_id  uuid not null references public.accounts(id) on delete cascade,
    salt        text not null check (salt ~ '^[0-9a-f]{32}$'),
    hash        text not null check (hash ~ '^[0-9a-f]{64}$'),
    proof_key   text not null check (proof_key ~ '^[0-9a-f]{64}$'),
    iterations  integer not null check (iterations between 1000 and 200000),
    created_at  timestamptz not null default now(),
    created_by  uuid references public.account_members(id) on delete set null
);
alter table public.member_badges enable row level security;
revoke all on public.member_badges from public, anon, authenticated;

alter table public.sales add column if not exists voided_offline boolean not null default false;
alter table public.sales add column if not exists void_auth_method text;
alter table public.sales add column if not exists void_authorized_by uuid references public.account_members(id);
alter table public.sales add column if not exists void_device_at timestamptz;

-- ─── Quién administra carnets ────────────────────────────────────────────────

create or replace function nube_private.badge_manager(p_session uuid)
returns table (account_id uuid, member_id uuid, role text)
language plpgsql stable security definer set search_path = public as $$
declare
    v_me public.account_members;
    v_account uuid;
begin
    if p_session is not null then
        v_me := public.nube_session_member(p_session);
        if v_me.id is null then
            raise exception 'Tu sesión venció. Vuelve a entrar con tu PIN.' using errcode = '42501';
        end if;
        return query select v_me.account_id, v_me.id, v_me.role;
        return;
    end if;
    v_account := nube_private.owner_account_id();
    if v_account is null then
        raise exception 'Solo el dueño o un encargado con sesión gestionan carnets' using errcode = '42501';
    end if;
    return query select v_account, m.id, 'dueno'::text
        from public.account_members m where m.account_id = v_account and m.role = 'dueno' limit 1;
end;
$$;

create or replace function nube_private.badge_target(p_session uuid, p_member_id uuid)
returns table (account_id uuid, manager_id uuid)
language plpgsql stable security definer set search_path = public as $$
declare
    v_ctx record;
    v_target public.account_members;
begin
    select * into v_ctx from nube_private.badge_manager(p_session);
    if v_ctx.role not in ('dueno', 'administrador') then
        raise exception 'Solo el dueño o un encargado gestionan carnets' using errcode = '42501';
    end if;
    select * into v_target from public.account_members m where m.id = p_member_id and m.account_id = v_ctx.account_id;
    if not found then raise exception 'Empleado no encontrado' using errcode = 'P0002'; end if;
    if v_ctx.role = 'administrador' and v_target.id <> v_ctx.member_id
       and v_target.role not in ('cajero', 'inventario') then
        raise exception 'Solo el dueño hace carnets del dueño o de administradores' using errcode = '42501';
    end if;
    return query select v_ctx.account_id, v_ctx.member_id;
end;
$$;

-- ─── Crear / regenerar y revocar ─────────────────────────────────────────────

create or replace function public.set_member_badge(
    p_session uuid, p_member_id uuid, p_salt text, p_hash text, p_proof_key text, p_iterations integer)
returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
    v_ctx record;
    v_at timestamptz;
begin
    select * into v_ctx from nube_private.badge_target(p_session, p_member_id);
    if not exists (select 1 from public.account_members where id = p_member_id and active) then
        raise exception 'El empleado está desactivado' using errcode = '22023';
    end if;
    if p_salt !~ '^[0-9a-f]{32}$' or p_hash !~ '^[0-9a-f]{64}$' or p_proof_key !~ '^[0-9a-f]{64}$'
       or p_iterations is null or p_iterations not between 1000 and 200000 then
        raise exception 'Datos del carnet inválidos' using errcode = '22023';
    end if;
    insert into public.member_badges (member_id, account_id, salt, hash, proof_key, iterations, created_at, created_by)
    values (p_member_id, v_ctx.account_id, p_salt, p_hash, p_proof_key, p_iterations, now(), v_ctx.manager_id)
    on conflict (member_id) do update
        set salt = excluded.salt, hash = excluded.hash, proof_key = excluded.proof_key,
            iterations = excluded.iterations, created_at = excluded.created_at, created_by = excluded.created_by
    returning created_at into v_at;
    return v_at;
end;
$$;

create or replace function public.revoke_member_badge(p_session uuid, p_member_id uuid)
returns boolean
language plpgsql security definer set search_path = public as $$
begin
    perform 1 from nube_private.badge_target(p_session, p_member_id);
    delete from public.member_badges where member_id = p_member_id;
    return found;
end;
$$;

-- Verificadores para reconocer carnets en la caja (sin `proof_key`). Lo pide un equipo
-- registrado, el dueño con su correo o una sesión de PIN.
create or replace function public.list_badge_verifiers(p_session uuid default null)
returns table (member_id uuid, salt text, hash text, iterations integer, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
    v_account uuid := coalesce(nube_private.device_account_id(), nube_private.owner_account_id());
begin
    if v_account is null and p_session is not null then
        v_account := (public.nube_session_member(p_session)).account_id;
    end if;
    if v_account is null then raise exception 'Equipo no registrado' using errcode = '42501'; end if;
    return query
        select b.member_id, b.salt, b.hash, b.iterations, b.created_at
          from public.member_badges b
          join public.account_members m on m.id = b.member_id and m.active
         where b.account_id = v_account;
end;
$$;

-- Llave de la prueba de PIN sin conexión. En la nube no hay: la Caja Principal LAN la reemplaza.
create or replace function nube_private.offline_pin_proof_key(p_member uuid)
returns text language sql stable security definer set search_path = public as $$
    select null::text;
$$;

-- ─── Anulación (núcleo compartido, misma lógica que process_void de la 019) ──

create or replace function nube_private.void_sale_core(
    p_account uuid, p_member uuid, p_device text, p_sale_id uuid, p_reason text)
returns table (sale_id uuid, number text, already_voided boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
    v_sale public.sales;
    v_local_id text;
    v_cm record;
    v_rev_dir text;
    v_rev_id text;
    v_balance numeric;
    v_void_iso text;
begin
    select * into v_sale from public.sales where id = p_sale_id and account_id = p_account for update;
    if not found then raise exception 'Venta no encontrada' using errcode = 'P0002'; end if;
    if v_sale.status = 'anulada' then
        return query select v_sale.id, v_sale.number, true;
        return;
    end if;

    v_local_id := nullif(v_sale.payload ->> 'localId', '');
    v_void_iso := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');

    update public.sales
       set status = 'anulada', voided_at = now(), voided_by_device = p_device,
           voided_by_member = p_member, void_reason = left(p_reason, 300)
     where id = v_sale.id;

    insert into public.stock_movements (id, account_id, sede_id, product_id, qty, reason, reference, device_id, member_id, note)
    select gen_random_uuid(), m.account_id, m.sede_id, m.product_id, -m.qty, 'ANULACION', v_sale.id::text,
           p_device, p_member, left(p_reason, 300)
    from public.stock_movements m
    where m.account_id = p_account and m.reference = v_sale.id::text and m.reason = 'VENTA';

    for v_cm in
        select cm.*
          from public.customer_movements cm
         where cm.account_id = p_account
           and cm.type <> 'ANULACION'
           and (cm.source_sale_id = v_sale.id::text or (v_local_id is not null and cm.source_sale_id = v_local_id))
           and not exists (select 1 from public.customer_movements r where r.account_id = p_account and r.reversal_of = cm.id)
         order by cm.seq asc
    loop
        v_rev_id := left('void-rev:' || v_cm.id, 120);
        if exists (select 1 from public.customer_movements r where r.id = v_rev_id) then
            continue;
        end if;
        v_rev_dir := case when v_cm.direction = 'CREDIT' then 'DEBIT' else 'CREDIT' end;
        insert into public.customer_balances (account_id, customer_id, balance_usd)
        values (p_account, v_cm.customer_id, 0) on conflict do nothing;
        select b.balance_usd into v_balance
          from public.customer_balances b
         where b.account_id = p_account and b.customer_id = v_cm.customer_id
         for update;
        v_balance := v_balance + case when v_rev_dir = 'CREDIT' then v_cm.amount_usd else -v_cm.amount_usd end;
        update public.customer_balances b
           set balance_usd = v_balance, updated_at = now()
         where b.account_id = p_account and b.customer_id = v_cm.customer_id;
        insert into public.customer_movements (
            id, account_id, customer_id, type, direction, amount_usd, balance_after,
            source_type, source_id, source_sale_id, reversal_of, reason,
            sede_id, device_id, member_id, device_at
        ) values (
            v_rev_id, p_account, v_cm.customer_id, 'ANULACION', v_rev_dir, v_cm.amount_usd, v_balance,
            'REVERSAL', v_rev_id, v_cm.source_sale_id, v_cm.id,
            coalesce(left(p_reason, 300), 'Anulación de venta'),
            v_sale.sede_id, p_device, p_member, now()
        );
    end loop;

    update public.account_records r
       set data = r.data || jsonb_build_object('status', 'ANULADA', 'voidedAt', v_void_iso, 'voidReason', coalesce(left(p_reason, 300), '')),
           version = r.version + 1,
           updated_at = now(),
           updated_by_member = p_member
     where r.account_id = p_account
       and r.collection = 'cash'
       and r.deleted_at is null
       and (
           r.id = v_sale.id::text || '@' || v_sale.device_id
           or (v_local_id is not null and r.id = v_local_id || '@' || v_sale.device_id)
           or r.data ->> 'id' = v_sale.id::text
           or (v_local_id is not null and r.data ->> 'id' = v_local_id)
           or r.data -> 'nube' ->> 'saleId' = v_sale.id::text
       );

    insert into public.account_sync_state as s (account_id, collection, changed_at)
    values (p_account, 'cash_voids', now())
    on conflict (account_id, collection) do update set changed_at = excluded.changed_at;

    return query select v_sale.id, v_sale.number, false;
end;
$$;

-- ─── Anulación autorizada con carnet o PIN (en línea o subida desde la cola) ──
-- p_auth = { "method": "badge" | "pin", "member_id": uuid, "proof": hex64 }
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
    if not nube_private.has_permission(v_member.role, 'sales.void') then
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

revoke all on function nube_private.badge_manager(uuid), nube_private.badge_target(uuid, uuid),
    nube_private.offline_pin_proof_key(uuid), nube_private.void_sale_core(uuid, uuid, text, uuid, text)
    from public, anon, authenticated;
revoke all on function public.set_member_badge(uuid, uuid, text, text, text, integer), public.revoke_member_badge(uuid, uuid),
    public.list_badge_verifiers(uuid), public.process_void_authorized(uuid, text, jsonb, uuid, boolean, timestamptz)
    from public, anon;
grant execute on function public.set_member_badge(uuid, uuid, text, text, text, integer), public.revoke_member_badge(uuid, uuid),
    public.list_badge_verifiers(uuid), public.process_void_authorized(uuid, text, jsonb, uuid, boolean, timestamptz)
    to authenticated;

notify pgrst, 'reload schema';
