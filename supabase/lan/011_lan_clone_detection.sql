-- 011 · Detección de clonación de licencias por Caja Principal (`lan_id`)
--
-- Registra cada Caja Principal (`lan_id`) que hace latido de licencia para una cuenta (`account_id`).
-- Si una misma cuenta reporta latidos recientes desde 2 o más `lan_id` distintos (en 72 h),
-- la Estación muestra una alerta de posible clonación sin bloquear clientes legítimos.
-- Idempotente.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lan_license_heartbeats (
  account_id    uuid NOT NULL,
  lan_id        text NOT NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, lan_id),
  CONSTRAINT lan_license_heartbeats_lan_id_len CHECK (char_length(lan_id) BETWEEN 4 AND 80)
);

CREATE INDEX IF NOT EXISTS lan_license_heartbeats_last_seen_idx
  ON public.lan_license_heartbeats (last_seen_at DESC);

ALTER TABLE public.lan_license_heartbeats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lan_license_heartbeats FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
