# PodPilot checkout emails

Create /var/lib/podpilot-recovery owned by the API container user with mode 0700. The worker applies backend/app/api/recovery.sql to SQLite automatically. Use a single host and back up with the SQLite backup API. Existing auth and billing data stay in Supabase. No Supabase migration. Deploy the API, Admin HQ, checkout frontend and the checkout-recovery Compose service together. The worker runs once per minute and requires the same environment as the API. Outside Compose run python -m scripts.checkout_recovery from backend.

Set RESEND_API_KEY in the server secret environment /etc/podpilot/recovery.env, RECOVERY_FROM to an authorized sender, the business mailing address in Admin HQ, RECOVERY_API_URL to the public API origin and PUBLIC_APP_URL to the app origin. Verify SPF and DKIM for the sending domain, configure DMARC and disable tracking for reward links. Keep Paddle native recovery disabled to avoid duplicate reminders. Check Paddle customer read/write, subscription read and transaction write permissions.

Admin HQ → Checkout emails starts paused. Preview uses TeePublic sample data. Timing is in minutes from explicit opt-in. Scheduled changes can take up to an hour. Only the latest reward link is valid. Claiming it ends the sequence and reopening it resumes the same transaction. An unsubscribe stops future mail. Pausing delivery does not revoke prior rewards. One sequence per account. No historical import.

Before live activation, test in staging with Paddle Sandbox and a verified consenting test account. Check the first-month total, full renewal amount, webhook attribution, forwarded link rejection, unsubscribe and purchase suppression. Check Resend delivery events. API acceptance alone does not establish inbox placement.

If a Paddle request times out after claiming, reconcile its custom_data.checkout_intent_id in Paddle before manually restoring the matching transaction_id. Never reset a claim without ruling out an existing transaction. Resend retries reuse a frozen payload and idempotency key and stop after 23 hours. Inspect pending records with null next_at before retrying. Keep tokens and payloads private.
