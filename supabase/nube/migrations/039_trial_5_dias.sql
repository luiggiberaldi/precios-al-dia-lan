-- Precios al Día Nube/LAN · Prueba base de 5 días para negocios nuevos.
--
-- Reduce la prueba inicial de fábrica de 15 días a 5 días (con 2 cajas y 1 sede),
-- complementada con canje único de código promocional (p. ej. Ruleta PAD-XD-XXXX
-- u otras campañas futuras). No altera licencias existentes. Idempotente.

begin;

alter table public.nube_settings
    alter column trial_days set default 5;

update public.nube_settings
   set trial_days = 5,
       updated_at = now()
 where id = 1
   and trial_days = 15;

create or replace function public.create_account(p_name text, p_sede_name text, p_owner_name text, p_owner_pin text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
    v_uid uuid := auth.uid();
    v_account uuid;
    v_days integer;
    v_cajas integer;
begin
    if v_uid is null then raise exception 'Inicia sesión con tu correo' using errcode = '42501'; end if;
    if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
        raise exception 'Solo el dueño, con su correo, puede crear la cuenta' using errcode = '42501';
    end if;
    select id into v_account from public.accounts where owner_user_id = v_uid;
    if v_account is not null then return v_account; end if;  -- reintento: ya existe (G7)

    perform public.nube_validate_pin(p_owner_pin, 'dueno');

    select trial_days, trial_max_cajas into v_days, v_cajas from public.nube_settings where id = 1;
    v_days  := coalesce(v_days, 5);
    v_cajas := coalesce(v_cajas, 2);

    insert into public.accounts (name, owner_user_id) values (btrim(p_name), v_uid) returning id into v_account;
    insert into public.account_licenses (account_id, status, max_cajas, max_sedes, expires_at)
        values (v_account, 'trial', v_cajas, 1, now() + make_interval(days => v_days));
    insert into public.sedes (account_id, name) values (v_account, btrim(coalesce(nullif(p_sede_name, ''), 'Principal')));
    insert into public.account_members (account_id, display_name, role, pin_hash, pin_length, user_id)
        values (v_account, btrim(p_owner_name), 'dueno', crypt(p_owner_pin, gen_salt('bf')), length(p_owner_pin), v_uid);
    return v_account;
end;
$$;

notify pgrst, 'reload schema';

commit;
