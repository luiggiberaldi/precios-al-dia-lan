-- 009 · Automatización de recordatorios y lista «No molestar» de WhatsApp (Estación Precios al Día)
--
-- 1) public.lan_whatsapp_settings: configuración única (id = 1) del piloto automático diario y tope de promos.
-- 2) public.lan_whatsapp_optouts: negocios excluidos de recordatorios automáticos y campañas promocionales.
--
-- Acceso exclusivo vía service_role. Idempotente.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lan_whatsapp_settings (
  id                     smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  auto_reminders_enabled boolean NOT NULL DEFAULT false,
  remind_days_before     integer[] NOT NULL DEFAULT '{5,1}',
  remind_after_expired   boolean NOT NULL DEFAULT true,
  daily_promo_limit      integer NOT NULL DEFAULT 40 CHECK (daily_promo_limit BETWEEN 5 AND 200),
  last_cron_run_at       timestamptz,
  last_cron_summary      text,
  updated_at             timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.lan_whatsapp_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.lan_whatsapp_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lan_whatsapp_settings FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.lan_whatsapp_optouts (
  account_id    uuid PRIMARY KEY,
  business_name text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.lan_whatsapp_optouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lan_whatsapp_optouts FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
