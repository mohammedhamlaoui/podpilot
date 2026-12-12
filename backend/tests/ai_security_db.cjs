// Isolated PostgreSQL via @electric-sql/pglite. Never connects to a remote database.
const { PGlite } = require("@electric-sql/pglite");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const assert = require("node:assert/strict");
const read = file => readFileSync(resolve(__dirname, file), "utf8");

async function run() {
  const db = new PGlite();
  try {
    await db.exec(read("listing_doctor_rls.sql").split("-- APPLY MIGRATION HERE")[0]);
    await db.exec(read("../../docs/migration_listing_doctor.sql"));
    await db.exec(read("../../docs/migration_ai_security.sql"));
    for (const role of ["anon", "authenticated"]) {
      const row = (await db.query(`select
        has_function_privilege($1,'public.ai_security_gate(jsonb,uuid,boolean)','execute') as gate,
        has_function_privilege($1,'public.ai_guest_attempt(text,integer,integer)','execute') as guest,
        has_table_privilege($1,'public.ai_security_events','select') as visible`, [role])).rows[0];
      assert.deepEqual(row, {gate:false,guest:false,visible:false});
    }
    await db.exec("set role service_role");
    const gate = async (rules, lease=null, release=false) =>
      (await db.query("select public.ai_security_gate($1::jsonb,$2::uuid,$3) as result",
        [JSON.stringify(rules),lease,release])).rows[0].result;
    const lease = "00000000-0000-0000-0000-000000000001";
    const slot = {name:"busy", bucket:"actor:a", limit:1, seconds:120, leased:true};
    const duplicate = {name:"duplicate", bucket:"request:a", limit:1, seconds:8};
    assert.deepEqual(await gate([duplicate,slot],lease),{});
    assert.equal((await gate([slot],crypto.randomUUID())).reason,"busy");
    await gate([],crypto.randomUUID(),true);
    assert.equal((await gate([slot],crypto.randomUUID())).reason,"busy");
    await gate([],lease,true);
    assert.equal((await gate([duplicate,slot],lease)).reason,"duplicate");
    const attempts = await Promise.all(Array.from({length:12}, () => gate([slot],crypto.randomUUID())));
    assert.equal(attempts.filter(x => !x.reason).length,1);
    const bad = {name:"invalid",bucket:"invalid:a",limit:2,seconds:60,cooldown:30};
    await gate([bad]); await gate([bad]);
    assert.equal((await gate([{...bad,check_only:true}])).reason,"invalid");
    assert.equal((await gate([bad])).reason,"cooldown");
    assert.deepEqual(await gate([{...bad,bucket:"invalid:b"}]),{});
    await db.exec("reset role; update public.ai_security_events set expires_at=now()-interval '1 second'; set role service_role");
    assert.deepEqual(await gate([bad]),{});
    for(const [client,expected] of [["a",true],["a",false],["b",true],["c",false]]) {
      assert.equal((await db.query("select public.ai_guest_attempt($1,1,2) as ok",[client])).rows[0].ok,expected);
    }
    console.log("PASS isolated SQL permissions, budgets, lease ownership, expiry, cooldown and duplicate control");
  } finally { await db.close(); }
}
run().catch(e=>{ console.error(e.message); process.exitCode=1; });
