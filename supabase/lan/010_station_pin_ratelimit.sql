-- 010 · Bloqueo persistente contra fuerza bruta del PIN en la Estación Precios al Día
--
-- Almacena el contador de intentos fallidos y la hora de desbloqueo en Supabase
-- para que el límite de 5 intentos / 15 min sea global entre todas las instancias
-- de Cloudflare Workers (en lugar de depender de memoria RAM efímera).
-- Idempotente.

BEGIN;

ALTER TABLE public.lan_station_settings
  ADD COLUMN IF NOT EXISTS failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  ADD COLUMN IF NOT EXISTS locked_until timestamptz;

NOTIFY pgrst, 'reload schema';

COMMIT;
