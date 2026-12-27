import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const db = new PGlite();
const sql = name => readFileSync(new URL("../supabase/" + name, import.meta.url), "utf8");
const query = async (s, args = []) => (await db.query(s, args)).rows;
const analytics = async () => (await query("select get_product_analytics() as result"))[0].result;
try {
  const schema = sql("schema.sql").replace('CREATE EXTENSION IF NOT EXISTS "pgcrypto";', "");
  const migration = sql("migrations/011_closed_retention_days.sql");
  await db.exec(schema);
  // Anchor the entire fixture and observation at one database timestamp.
  // Non-UTC session timezone must not move the UTC cohort boundary.
  await db.exec("BEGIN; SET LOCAL TIME ZONE 'Pacific/Kiritimati';");
  for (const n of [1, 3, 7]) {
    const ids = await query(
      "insert into users(first_name, telegram_id, is_guest) select 'Fixture',null,true from generate_series(1,6) returning id"
    );
    const put = async (index, age, key) => {
      await query(
        "insert into product_events(event_key,user_id,kind,source,created_at) values($1,$2,'open','web',(((now() at time zone 'UTC')::date-$3::int)::timestamp at time zone 'UTC'))",
        [n + ":" + key, ids[index].id, age]
      );
    };
    await put(0, n + 1, "closed-return-first");
    await put(0, 1, "closed-return");
    await put(1, n + 1, "closed-no-return");
    await put(2, n, "open-return-first");
    await put(2, 0, "open-return");
    await put(3, n, "open-no-return");
    await put(4, 31, "old-first");
    await put(4, 31 - n, "old-return");
    await put(5, 0, "today-first");

    const assertClosed = async () => {
      const r = (await analytics()).retention;
      assert.equal(r["n" + n], 2, "D" + n + " counts only closed target dates within 30 days");
      assert.equal(r["d" + n], 1, "D" + n + " excludes even returns during an unfinished target date");
    };
    await assertClosed(); // Canonical schema, as used in self-hosted deploy.
    // Reproduce prior migration definition, then apply new incremental migration.
    const previous = sql("migrations/008_web_payments.sql");
    const offset = previous.indexOf("CREATE OR REPLACE FUNCTION get_product_analytics()");
    assert.ok(offset >= 0);
    await db.exec(previous.slice(offset));
    assert.equal((await analytics()).retention["n" + n], 4, "old denominator includes two unfinished targets");
    await db.exec(migration);
    await db.exec(migration); // idempotent on an already upgraded installation
    await assertClosed();
    await db.exec("DELETE FROM product_events; DELETE FROM users;");
  }
  await db.exec("ROLLBACK");
  console.log("PASS: mature D1/D3/D7, UTC boundary, early returns, 30-day window, old SQL reproduced, incremental migration idempotent");
} finally {
  await db.close();
}
