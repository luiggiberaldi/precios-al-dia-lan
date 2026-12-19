-- Complementa cash_day_summary sin cambiar su contrato ni recalcular ventas.
-- Reproduce el orden de eventos y la asignación de caja de la migración 035.
create or replace function public.cash_shift_openings()
returns table(device_id text, apertura_turno timestamptz)
language sql stable security definer set search_path = public as $$
    with acc as (
        select nube_private.my_account_id() as id
    ), first_caja as (
        select d.id from public.account_devices d
        join acc on d.account_id = acc.id
        left join public.sedes s on s.id = d.sede_id
        where d.revoked_at is null and d.role = 'caja'
        order by s.name nulls last, d.caja_letter, d.id limit 1
    ), events as (
        select coalesce(r.updated_by_device, nullif(substring(r.id from '@([^@]+)$'), ''), (select id from first_caja)) as device,
               coalesce(nullif(r.data->>'timestamp','')::timestamptz, r.updated_at) as ts,
               r.data->>'tipo' as kind, r.id,
               coalesce((r.data->>'cajaCerrada')::boolean, false) as closed
        from public.account_records r join acc on r.account_id = acc.id
        where not coalesce(nube_private.is_shared_cash_drawer(acc.id), false)
          and r.collection = 'cash' and r.deleted_at is null
          and r.data->>'tipo' in ('APERTURA_CAJA','REGISTRO_CIERRE')
          and coalesce(r.data->>'status','') <> 'ANULADA'
    ), latest as (
        select distinct on (device) * from events
        order by device, ts desc, (kind = 'REGISTRO_CIERRE') desc, id desc
    )
    select device, ts from latest where kind = 'APERTURA_CAJA' and not closed
    union all
    select coalesce(sh.opened_by_device_id, (select id from first_caja)), sh.opened_at
    from public.shared_cash_shifts sh join acc on sh.account_id = acc.id
    where nube_private.is_shared_cash_drawer(acc.id) and sh.status = 'open';
$$;
revoke all on function public.cash_shift_openings() from public, anon;
grant execute on function public.cash_shift_openings() to authenticated;
