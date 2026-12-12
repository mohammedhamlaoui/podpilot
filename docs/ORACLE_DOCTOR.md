# Listing Doctor history on Oracle

Production uses a dedicated postgres:16-alpine container named podpilot-doctor-db with network none, listen_addresses empty, a persistent podpilot-doctor-data volume at /var/lib/postgresql/data and podpilot-doctor-socket at /var/run/postgresql. Initialize with POSTGRES_INITDB_ARGS=--auth-local=scram-sha-256. Keep a generated admin password in root-only /etc/podpilot/doctor-admin.env.

Apply docs/oracle_doctor.sql once on this dedicated database. Set doctor_api to an independent random password through psql. Store DOCTOR_DB_PASSWORD in root-only /etc/podpilot/doctor.env. Only mount that env file and podpilot-doctor-socket:/run/doctor:ro on the API. Declare the socket volume external. Never supply the administrator password to the API.

Run python -m scripts.migrate_doctor in the candidate API before cutover. It verifies full records and retains Supabase originals. Repeat immediately after cutover to catch late saves. Deleting imported reports through PodPilot deletes both copies. Supabase Auth account removal no longer cascades into Oracle. Include a scoped Oracle purge in account erasure procedures. Do not remove the Oracle configuration during rollback without reconciling new reports.

Install deploy/doctor-backup.sh as /usr/local/sbin/podpilot-doctor-backup with root-only execute permission. Production runs it via podpilot-doctor-backup.timer at 03:17 UTC. Restore into an empty database with doctor_api already provisioned using pg_restore -e. Backups are local to the same host and retained for approximately 14 days. Include them in a separate encrypted disaster recovery system before relying on them for host loss.
