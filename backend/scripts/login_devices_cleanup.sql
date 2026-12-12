-- Run daily as the database owner. Keep only a non-reversible revocation marker
-- for blocked sessions so an old refresh token cannot restore access.
DELETE FROM public.login_devices WHERE last_seen < now()-interval '90 days' AND revoked_at IS NULL;
UPDATE public.login_devices SET ip=NULL, device_hash=NULL, browser=NULL, os=NULL, extension_seen=NULL
 WHERE last_seen < now()-interval '90 days' AND revoked_at IS NOT NULL AND browser IS NOT NULL;
