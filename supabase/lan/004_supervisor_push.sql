-- Precios al Día LAN · Suscripciones Web Push para PWA del Dueño (Android e iOS 16.4+).
--
-- Permite enviar notificaciones push al celular del dueño incluso con la PWA cerrada
-- (conteos enviados, anulaciones de venta, cierres de caja y productos recién agotados).
--
-- Seguridad:
--   · Tabla cerrada con RLS (sin acceso directo para `anon` / `authenticated`).
--   · Escritura/lectura del dueño autenticada vía `lan_verify_supervisor_session(p_session)`.
--   · Despacho desde Caja Principal autenticado vía `lan_verify_master(p_account_id, p_master_secret)`.
-- Idempotente. Vuelta atrás al final.

create table if not exists public.lan_supervisor_push_subscriptions (
    id              uuid primary key default gen_random_uuid(),
    account_id      uuid not null references public.lan_cloud_accounts(account_id) on delete cascade,
    endpoint        text not null,
    p256dh          text not null,
    auth            text not null,
    prefs           jsonb not null default '{"counts":true,"voids":true,"closures":true,"outOfStock":false}'::jsonb,
    device_label    text not null default '',
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now(),
    unique (account_id, endpoint)
);

create index if not exists lan_supervisor_push_subs_account_idx
    on public.lan_supervisor_push_subscriptions (account_id, updated_at desc);

alter table public.lan_supervisor_push_subscriptions enable row level security;
revoke all on public.lan_supervisor_push_subscriptions from public, anon, authenticated;

-- 1. Dueño guarda o actualiza su suscripción Web Push y preferencias de alerta.
create or replace function public.lan_supervisor_save_push_sub(
    p_session       uuid,
    p_endpoint      text,
    p_p256dh        text,
    p_auth          text,
    p_prefs         jsonb default null,
    p_device_label  text default ''
)
returns table (endpoint text, prefs jsonb, updated_at timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
    v_acc public.lan_cloud_accounts;
    v_endpoint text := btrim(coalesce(p_endpoint, ''));
    v_p256dh text := btrim(coalesce(p_p256dh, ''));
    v_auth text := btrim(coalesce(p_auth, ''));
    v_prefs jsonb := coalesce(
        p_prefs,
        '{"counts":true,"voids":true,"closures":true,"outOfStock":false}'::jsonb
    );
begin
    v_acc := public.lan_verify_supervisor_session(p_session);

    if v_endpoint = '' or v_endpoint !~ '^https://' or length(v_endpoint) > 1024 then
        raise exception 'Endpoint de notificación inválido' using errcode = '22023';
    end if;
    if length(v_p256dh) < 16 or length(v_auth) < 8 then
        raise exception 'Llaves de suscripción incompletas' using errcode = '22023';
    end if;

    insert into public.lan_supervisor_push_subscriptions (
        account_id, endpoint, p256dh, auth, prefs, device_label, updated_at
    )
    values (
        v_acc.account_id,
        v_endpoint,
        v_p256dh,
        v_auth,
        v_prefs,
        left(btrim(coalesce(p_device_label, '')), 80),
        now()
    )
    on conflict (account_id, endpoint) do update
       set p256dh = excluded.p256dh,
           auth = excluded.auth,
           prefs = excluded.prefs,
           device_label = case when excluded.device_label <> '' then excluded.device_label else lan_supervisor_push_subscriptions.device_label end,
           updated_at = now()
    returning lan_supervisor_push_subscriptions.endpoint,
              lan_supervisor_push_subscriptions.prefs,
              lan_supervisor_push_subscriptions.updated_at
         into endpoint, prefs, updated_at;

    -- Mantener como máximo los 12 dispositivos más recientes por negocio.
    delete from public.lan_supervisor_push_subscriptions
     where account_id = v_acc.account_id
       and id not in (
           select id from public.lan_supervisor_push_subscriptions
            where account_id = v_acc.account_id
            order by updated_at desc
            limit 12
       );

    return next;
end;
$$;

-- 2. Dueño elimina la suscripción push de este teléfono.
create or replace function public.lan_supervisor_delete_push_sub(
    p_session   uuid,
    p_endpoint  text
)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
    v_acc public.lan_cloud_accounts;
    v_deleted integer;
begin
    v_acc := public.lan_verify_supervisor_session(p_session);
    delete from public.lan_supervisor_push_subscriptions
     where account_id = v_acc.account_id
       and endpoint = btrim(coalesce(p_endpoint, ''));
    get diagnostics v_deleted = row_count;
    return v_deleted > 0;
end;
$$;

-- 3. Dueño consulta sus preferencias guardadas para este teléfono.
create or replace function public.lan_supervisor_get_push_sub(
    p_session   uuid,
    p_endpoint  text
)
returns table (endpoint text, p256dh text, auth text, prefs jsonb, device_label text, updated_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare
    v_acc public.lan_cloud_accounts;
begin
    v_acc := public.lan_verify_supervisor_session(p_session);
    return query
    select s.endpoint, s.p256dh, s.auth, s.prefs, s.device_label, s.updated_at
      from public.lan_supervisor_push_subscriptions s
     where s.account_id = v_acc.account_id
       and s.endpoint = btrim(coalesce(p_endpoint, ''))
     limit 1;
end;
$$;

-- 4. Caja Principal (o Worker autenticado con master_secret) lista dispositivos suscritos para despachar.
create or replace function public.lan_bridge_list_push_subs(
    p_account_id    uuid,
    p_master_secret text
)
returns table (endpoint text, p256dh text, auth text, prefs jsonb)
language plpgsql security definer set search_path = public as $$
declare
    v_acc public.lan_cloud_accounts;
begin
    v_acc := public.lan_verify_master(p_account_id, p_master_secret);
    return query
    select s.endpoint, s.p256dh, s.auth, s.prefs
      from public.lan_supervisor_push_subscriptions s
     where s.account_id = v_acc.account_id
     order by s.updated_at desc
     limit 12;
end;
$$;

-- 5. Caja Principal / Worker limpia suscripciones vencidas (410 Gone / 404).
create or replace function public.lan_bridge_prune_push_sub(
    p_account_id    uuid,
    p_master_secret text,
    p_endpoint      text
)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
    v_acc public.lan_cloud_accounts;
    v_deleted integer;
begin
    v_acc := public.lan_verify_master(p_account_id, p_master_secret);
    delete from public.lan_supervisor_push_subscriptions
     where account_id = v_acc.account_id
       and endpoint = btrim(coalesce(p_endpoint, ''));
    get diagnostics v_deleted = row_count;
    return v_deleted > 0;
end;
$$;

grant execute on function public.lan_supervisor_save_push_sub(uuid, text, text, text, jsonb, text) to anon, authenticated;
grant execute on function public.lan_supervisor_delete_push_sub(uuid, text) to anon, authenticated;
grant execute on function public.lan_supervisor_get_push_sub(uuid, text) to anon, authenticated;
grant execute on function public.lan_bridge_list_push_subs(uuid, text) to anon, authenticated;
grant execute on function public.lan_bridge_prune_push_sub(uuid, text, text) to anon, authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
-- VUELTA ATRÁS (descomentar solo si se desea revertir esta migración):
-- drop function if exists public.lan_bridge_prune_push_sub(uuid, text, text);
-- drop function if exists public.lan_bridge_list_push_subs(uuid, text);
-- drop function if exists public.lan_supervisor_get_push_sub(uuid, text);
-- drop function if exists public.lan_supervisor_delete_push_sub(uuid, text);
-- drop function if exists public.lan_supervisor_save_push_sub(uuid, text, text, text, jsonb, text);
-- drop table if exists public.lan_supervisor_push_subscriptions;
-- ═══════════════════════════════════════════════════════════════════════════
