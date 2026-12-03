-- =================================================================================
-- Migración aplicada en producción (sodgzkablshladvbtnes) el 2026-12-03
-- Corrige ERR-034: public.verify_activation_code ignoraba p_code y consultaba
-- cloud_licenses en lugar de public.licenses.
-- Normaliza guiones, espacios, mayúsculas y O -> 0 igual que src/hooks/useSecurity.jsx.
-- =================================================================================

CREATE OR REPLACE FUNCTION public.verify_activation_code(
    p_device_id TEXT,
    p_code      TEXT
) RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        p_device_id IS NOT NULL
        AND p_code IS NOT NULL
        AND length(trim(p_code)) > 0
        AND EXISTS (
            SELECT 1 FROM public.licenses
            WHERE device_id = p_device_id
              AND is_active = true
              AND (expires_at IS NULL OR expires_at > NOW())
              AND replace(replace(upper(trim(code)), '-', ''), 'O', '0')
                = replace(replace(upper(trim(p_code)), '-', ''), 'O', '0')
        );
$$;

GRANT EXECUTE ON FUNCTION public.verify_activation_code(TEXT, TEXT) TO anon, authenticated;
REVOKE SELECT (code) ON public.licenses FROM anon, authenticated;
