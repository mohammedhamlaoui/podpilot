# Login device rollout

Use the existing private PostgreSQL socket and restricted doctor_api role. Apply login_devices.sql as database owner after approval. Schedule login_devices_cleanup.sql daily as the owner. It drops inactive records after 90 days and removes personal device details from revocations while preserving the block on old session identifiers.

Set LOGIN_DEVICES_ENABLED=1 only after the migration and socket access have been tested. Every verified PodPilot API session then checks revocation against the shared database. If the database is unavailable, authenticated requests fail closed. Keep this setting enabled across upgrades to preserve revocations.

For local country lookup, extract @ip-location-db/dbip-country (tested with 2.3.2026060120), run python scripts/device_geo.py /path/to/package and mount country4.bin, country6.bin and DBIP-LICENSE under /srv/device-geo or DEVICE_GEO_DIR. Refresh these offline indexes periodically. No client addresses are sent to a lookup service. The UI links to DB-IP for attribution.

Deploy the API first, then the customer web app and Admin HQ. No extension update is needed. The web app reports presence once per minute and on return to a tab. A connected extension means a local reply to get_status, not a guarantee of active uploads. A browser session is online for 150 seconds after its last heartbeat. First seen starts with the first observed check-in. Browser labels and extension replies are informational and grant no permissions.

Run check_login_devices.py only in a disposable isolated test container with DEVICE_TEST_DB=isolated, the schema, country indexes and local socket set up. Run the web hook test with node --experimental-vm-modules --test tests/login-presence.test.mjs from frontend.
