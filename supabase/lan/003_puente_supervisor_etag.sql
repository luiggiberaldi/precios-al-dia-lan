-- Precios al Día LAN · Puente de Internet para Modo Supervisor (003 — Consulta condicional sin re-descargar sin cambios)
--
-- Ahorra >95% de Egress en Supabase: cuando el Supervisor Web consulta periódicamente
-- desde el celular y `lan_cloud_snapshots.pushed_at <= p_since`, devuelve `not_modified = true`
-- con `snapshot = null` (~150 bytes en vez de 1.5–3 MB), manteniendo `recent_commands` al día.
-- Idempotente y 100% retrocompatible con `lan_supervisor_get_snapshot`.

create or replace function public.lan_supervisor_get_snapshot_if_changed(
    p_session uuid,
    p_since timestamptz default null
)
returns table (
    account_id uuid,
    account_name text,
    pushed_at timestamptz,
    not_modified boolean,
    snapshot jsonb,
    recent_commands jsonb
)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
    v_acc public.lan_cloud_accounts := public.lan_verify_supervisor_session(p_session);
    v_snap public.lan_cloud_snapshots;
    v_cmds jsonb;
    v_unchanged boolean;
begin
    select * into v_snap from public.lan_cloud_snapshots s where s.account_id = v_acc.account_id;
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'action', c.action, 'status', c.status, 'error', c.error,
        'created_at', c.created_at, 'applied_at', c.applied_at
    ) order by c.created_at desc), '[]'::jsonb)
      into v_cmds
      from (
          select * from public.lan_supervisor_commands cm
           where cm.account_id = v_acc.account_id
           order by cm.created_at desc
           limit 20
      ) c;

    v_unchanged := (p_since is not null and v_snap.pushed_at is not null and v_snap.pushed_at <= p_since);

    return query
    select v_acc.account_id,
           v_acc.account_name,
           v_snap.pushed_at,
           v_unchanged,
           case when v_unchanged then null::jsonb else coalesce(v_snap.snapshot, '{}'::jsonb) end,
           v_cmds;
end;
$$;

revoke all on function public.lan_supervisor_get_snapshot_if_changed(uuid, timestamptz) from public;
grant execute on function public.lan_supervisor_get_snapshot_if_changed(uuid, timestamptz) to anon, authenticated;

notify pgrst, 'reload schema';
