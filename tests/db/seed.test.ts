import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it } from "vitest";
import { freshDb, type Db } from "./helpers";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.drop();
});

it("loads the development seed without activating a program or assuming rules", async () => {
  await db.pool.query(readFileSync("supabase/seed.sql", "utf8"));
  const { rows } = await db.pool.query("select status, stamp_threshold, min_receipt_amount, stamp_inactivity_expiry_days from public.loyalty_programs");
  expect(rows).toEqual([{ status: "draft", stamp_threshold: null, min_receipt_amount: null, stamp_inactivity_expiry_days: null }]);
  const { rows: cards } = await db.pool.query("select count(*)::int as n from public.loyalty_cards");
  expect(cards[0].n).toBeGreaterThan(0);
});
