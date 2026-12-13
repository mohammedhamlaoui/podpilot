# Pinterest US growing keywords

Search links send only the selected public term when clicked. TikTok data is not imported.
Pinterest is optional. No advertising or paid services are required by the code.

Create /var/lib/podpilot-pinterest owned by the API UID with mode 0700 before
starting Compose. Keep it outside public files and ordinary trend backups.
Register https://api.podpilot.space/api/pinterest/callback exactly in Pinterest.
Keep callback query strings out of proxy logs. From a trusted workstation run
python deploy/connect_pinterest.py USER@HOST APP_ID --identity SSH_KEY_PATH
and enter the app secret at the hidden prompt. Approve user_accounts:read
in the browser within ten minutes. Restart this flow if authorization is revoked.

The SSH-only provisioning step starts a one-use state. The API exchanges the code
and stores credentials in the private SQLite directory. The hourly discovery
worker rotates credentials within 24 hours of expiry and on a keyword 401.
It fetches a new report daily. GET /api/trends/pinterest defaults to an active
owner preview with a 24-hour display limit. Only after explicit authorization for
commercial redistribution set PINTEREST_PUBLIC_APPROVED=1 in the API environment.
No provider credentials belong in the frontend or Git.
