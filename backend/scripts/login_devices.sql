BEGIN;
CREATE TABLE IF NOT EXISTS public.login_devices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL,
 session_hash text NOT NULL,
 device_hash text,
 browser text, os text, ip inet,
 first_seen timestamptz NOT NULL DEFAULT now(),
 last_seen timestamptz NOT NULL DEFAULT now(),
 extension_seen timestamptz,
 revoked_at timestamptz,
 UNIQUE(user_id, session_hash)
);
CREATE INDEX IF NOT EXISTS login_devices_activity ON public.login_devices(user_id,last_seen DESC);
CREATE INDEX IF NOT EXISTS login_devices_expiry ON public.login_devices(last_seen);
ALTER TABLE public.login_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.login_devices FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON public.login_devices TO doctor_api;
DROP POLICY IF EXISTS login_devices_owner ON public.login_devices;
CREATE POLICY login_devices_owner ON public.login_devices FOR ALL TO doctor_api
 USING (user_id=current_setting('doctor.owner', true)::uuid)
 WITH CHECK (user_id=current_setting('doctor.owner', true)::uuid);
COMMIT;
