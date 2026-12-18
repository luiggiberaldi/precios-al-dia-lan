-- 012 · Paquetes comerciales (tier) y vencimiento de Servicio Técnico anual (support_expires_at)
--
-- Agrega dos columnas opcionales y retrocompatibles a public.lan_licenses:
-- - tier: paquete comercial ('bodega', 'comercial', 'pro'). NULL = licencias anteriores (legacy).
-- - support_expires_at: fecha hasta la que el negocio tiene vigente el Servicio Técnico
--   y las funciones en la nube (Respaldo diario R2, Supervisor remoto, Foto IA).
--
-- Idempotente y sin impacto en filas existentes.

BEGIN;

ALTER TABLE public.lan_licenses
  ADD COLUMN IF NOT EXISTS tier text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'lan_licenses_tier_check'
  ) THEN
    ALTER TABLE public.lan_licenses
      ADD CONSTRAINT lan_licenses_tier_check
      CHECK (tier IS NULL OR tier IN ('bodega', 'comercial', 'pro'));
  END IF;
END $$;

ALTER TABLE public.lan_licenses
  ADD COLUMN IF NOT EXISTS support_expires_at timestamptz;

CREATE INDEX IF NOT EXISTS lan_licenses_support_expires_idx
  ON public.lan_licenses (support_expires_at)
  WHERE support_expires_at IS NOT NULL;

NOTIFY pgrst, 'reload schema';

COMMIT;
