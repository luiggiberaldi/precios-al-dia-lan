-- 006 · Solicitudes temporales de activación de licencia por QR (Móvil Estación → PC LAN)
--
-- Flujo seguro de un solo uso (TTL 3 minutos):
--   1) La PC solicita un ticket temporal (recibe requestId + pollSecret aleatorio).
--   2) La Estación (autenticada por el dueño) escanea el QR, firma el token RSA-2048 y lo deposita aquí.
--   3) La PC recoge el token en <=3 s, verifica la firma RSA localmente y el ticket queda consumido.
--
-- Acceso exclusivo vía service_role. Idempotente.

BEGIN;

CREATE TABLE IF NOT EXISTS public.lan_activation_requests (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id       uuid NOT NULL,
  business_name    text NOT NULL,
  poll_secret_hash text NOT NULL CHECK (poll_secret_hash ~ '^[0-9a-f]{64}$'),
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'fulfilled', 'consumed', 'expired')),
  license_token    text,
  expires_at       timestamptz NOT NULL,
  fulfilled_at     timestamptz,
  consumed_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS lan_activation_requests_expires_idx
  ON public.lan_activation_requests (expires_at DESC);

ALTER TABLE public.lan_activation_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lan_activation_requests FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
