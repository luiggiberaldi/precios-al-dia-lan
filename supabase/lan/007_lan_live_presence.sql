-- Precios al Día LAN · Presencia en tiempo real para la Estación de Licencias.
--
-- Aprovecha el sondeo existente `lan_bridge_claim_commands` (sin peticiones extra
-- ni consumo adicional de datos) para registrar `last_seen_at` en `lan_cloud_accounts`
-- como máximo 1 vez cada 45 segundos mientras la Caja Principal está encendida y online.
-- Idempotente.

alter table public.lan_cloud_accounts
    add column if not exists last_seen_at timestamptz;

create or replace function public.lan_bridge_claim_commands(
    p_account_id uuid,
    p_master_secret text,
    p_limit integer default 20
)
returns table (id uuid, action text, payload jsonb, created_at timestamptz)
language plpgsql security definer set search_path = public, extensions as $$
#variable_conflict use_column
declare
    v_limit integer := greatest(1, least(coalesce(p_limit, 20), 50));
begin
    perform public.lan_verify_master(p_account_id, p_master_secret);

    -- Latido ligero (máx. 1 escritura cada 45 s por cuenta) para saber si está en línea en tiempo real.
    update public.lan_cloud_accounts a
       set last_seen_at = now()
     where a.account_id = p_account_id
       and (a.last_seen_at is null or a.last_seen_at < now() - interval '45 seconds');

    return query
    with picked as (
        select c.id
          from public.lan_supervisor_commands c
         where c.account_id = p_account_id and c.status = 'pending'
         order by c.created_at
         limit v_limit
         for update skip locked
    )
    update public.lan_supervisor_commands c
       set status = 'processing',
           updated_at = now()
      from picked
     where c.id = picked.id
    returning c.id, c.action, c.payload, c.created_at;
end;
$$;
