-- Apply after migration_billing_lifecycle_safety.sql. Preserve deployed lifecycle logic and grants.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('public.consume_ai_token_atomic(uuid,integer)'::regprocedure);
  rule record;
BEGIN
  FOR rule IN SELECT * FROM (VALUES
    ('redbubble',30,50), ('teepublic',30,50), ('all_platforms',75,100)
  ) AS plans(plan,previous,updated)
  LOOP
    definition := replace(definition, format('WHEN %L THEN %s', rule.plan, rule.previous),
                                     format('WHEN %L THEN %s', rule.plan, rule.updated));
    IF definition !~ format('WHEN %L THEN %s[[:space:]]', rule.plan, rule.updated) THEN
      RAISE EXCEPTION 'Unexpected daily limit for %', rule.plan;
    END IF;
  END LOOP;
  EXECUTE definition;
END
$migration$;
