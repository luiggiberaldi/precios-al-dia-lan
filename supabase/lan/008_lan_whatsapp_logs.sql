-- 008 · Historial de mensajes WhatsApp enviados desde la Estación Precios al Día (wuapi.dev)
--
-- Registra recordatorios de renovación, entregas de licencia, mensajes de prueba y promociones
-- para evitar envíos duplicados y mostrar trazabilidad en la ficha de cada negocio.
--
-- Acceso exclusivo vía service_role (Server Actions protegidas con requireAdmin).
-- Idempotente.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lan_whatsapp_logs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id          uuid,
  license_id          uuid,
  business_name       text,
  phone               text NOT NULL,
  kind                text NOT NULL CHECK (kind IN ('renewal_reminder', 'license_delivery', 'backup_code', 'promo', 'test', 'custom')),
  message_preview     text,
  status              text NOT NULL CHECK (status IN ('sent', 'failed')),
  provider_message_id text,
  error_message       text,
  sent_by             text,
  sent_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lan_whatsapp_logs_phone_len CHECK (char_length(btrim(phone)) BETWEEN 7 AND 30),
  CONSTRAINT lan_whatsapp_logs_preview_len CHECK (message_preview IS NULL OR char_length(message_preview) <= 400),
  CONSTRAINT lan_whatsapp_logs_error_len CHECK (error_message IS NULL OR char_length(error_message) <= 500)
);

CREATE INDEX IF NOT EXISTS lan_whatsapp_logs_account_sent_idx
  ON public.lan_whatsapp_logs (account_id, sent_at DESC);

CREATE INDEX IF NOT EXISTS lan_whatsapp_logs_sent_at_idx
  ON public.lan_whatsapp_logs (sent_at DESC);

ALTER TABLE public.lan_whatsapp_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lan_whatsapp_logs FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
