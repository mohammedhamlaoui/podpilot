const { PGlite } = require("@electric-sql/pglite");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const assert = require("node:assert/strict");

async function test() {
  const db = new PGlite();
  try {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
    await db.exec(readFileSync(resolve(__dirname, "../../docs/migration_pod_trends.sql"),"utf8"));
    for (const role of ["anon","authenticated"]) {
      await db.exec("set role " + role);
      for (const table of ["pod_trends","pod_trend_sources","pod_trend_observations"]) {
        await assert.rejects(db.exec("select * from " + table),/permission denied/);
        await assert.rejects(db.exec("insert into " + table + " default values"),/permission denied/);
      }
      for(const call of ["save_pod_snapshot('[]')","claim_pod_refresh()","read_pod_snapshot(1,null,null)"])
        await assert.rejects(db.exec("select "+call),/permission denied/);
      await db.exec("reset role");
    }
    await db.exec("set role service_role");
    const query = async (sql,args=[]) => (await db.query("select "+sql+" as result",args)).rows[0].result;
    const save = rows => query("save_pod_snapshot($1)",[JSON.stringify(rows)]);
    const read = days => query("read_pod_snapshot($1,null,null)",[days]);
    const term={term_key:"cat",term:"Cat",category:"Animals",keyword:"cat",published_at:"2026-01-01",traffic:"200+",news:[]};
    const excluded={...term,term_key:"other",term:"Other",category:null,keyword:null};
    assert.equal(await query("claim_pod_refresh()"),true);
    assert.equal(await query("claim_pod_refresh()"),false);
    await assert.rejects(save([]),/Invalid daily/);
    await assert.rejects(save([{...term,news:null}]),/not-null/);
    assert.equal((await read(1)).last_success,null);
    assert.equal(await save([term,excluded]),2);
    assert.equal(await save([term]),0);
    const first=await read(1);
    assert.equal(first.items.length,1);
    assert.equal(first.items[0].appearances,1);
    async function advance(){
      await db.exec("reset role; update pod_trend_sources set last_success=last_success-interval '1 day',last_attempt=last_attempt-interval '1 day'; update pod_trend_observations set snapshot_day=snapshot_day-1; update pod_trends set first_seen=first_seen-1,last_seen=last_seen-1;set role service_role");
    }
    await advance();
    await save([excluded]);
    assert.equal((await read(1)).items.length,0);
    assert.equal((await read(7)).items.length,1);
    await advance();
    await save([term]);
    const row=(await read(90)).items[0];
    assert.equal(row.appearances,2);
    assert.equal(row.history.length,2);
    assert.equal(row.id,first.items[0].id);
    assert.equal((await query("read_pod_snapshot(1,'Sports',null)")).items.length,0);

    await db.exec("reset role");
    await db.exec(readFileSync(resolve(__dirname, "../../docs/migration_pod_hourly.sql"),"utf8"));
    await db.exec("set role authenticated");
    await assert.rejects(db.exec("select claim_pod_hour('google')"),/permission denied/);
    await assert.rejects(db.exec("select pod_feed('google',0,null,null,false,0)"),/permission denied/);
    await db.exec("reset role; set role service_role");
    const feed = (src="google",days=0,pod=false,id=null) =>
      query("pod_feed($1,$2,null,$3,$4,0)",[src,days,id,pod]);
    assert.equal((await feed()).items[0].id,row.id);
    await db.exec("update pod_trend_sources set last_success=last_success-interval '1 hour', last_attempt=null");
    assert.equal(await query("claim_pod_hour('google')"),true);
    assert.equal(await query("claim_pod_hour('google')"),false);
    const batch = (src,rows) => query("save_pod_batch($1,current_date,$2)",[src,JSON.stringify(rows)]);
    assert.equal(await batch("google",[term,excluded]),2);
    assert.equal(await batch("google",[term]),0);
    assert.equal((await feed()).total,2);
    assert.equal((await feed()).matches,1);
    assert.equal((await feed("google",0,true)).items.length,1);
    assert.equal((await feed("google",90,false,row.id)).items[0].history.length,3);
    await batch("wiki",[{...term,views_ceil:500,published_at:null}]);
    assert.equal((await feed("wiki")).items[0].history[0].views_ceil,500);
    await batch("calendar",[{term:"Event",date:"2027-01-01"}]);
    assert.equal((await feed("calendar")).events.length,1);
    console.log("Hourly migration, cache, source isolation, permissions and history passed");
  } finally { await db.close(); }
}
test().catch(error=>{console.error(error);process.exitCode=1});
