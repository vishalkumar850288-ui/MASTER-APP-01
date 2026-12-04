-- Keep the legacy UUID-only access check out of the exposed client API.
-- Student clients must use master-access, which validates the installation token.
REVOKE EXECUTE ON FUNCTION public.has_platform_access(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_platform_access(uuid) TO service_role;
