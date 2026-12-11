/**
 * HIGH-03 (H-1): staff and owner rights need a session whose CURRENT sign-in method is a password.
 * A recovery link, an email magic link or an OTP gives a full Supabase session; with it, the database
 * must refuse every staff/owner function and policy, also when called directly through PostgREST.
 * Customers keep signing in by SMS code (amr "otp"). Real PostgreSQL 17 with the Supabase stub; the claims
 * have the shape Supabase Auth issues (amr ordered most recent first, {method, timestamp}).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CONSENT_VERSIONS } from "@/lib/registration";
import {
  asUser,
  createActiveProgram,
  createCard,
  createEmployee,
  createPhoneUser,
  createRegisteredCustomer,
  freshDb,
  NO_AMR,
  register,
  type Db,
} from "./helpers";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.drop();
});

const t = Math.floor(Date.now() / 1000) - 60;
const PASSWORD_SESSIONS: [string, unknown][] = [
  ["a password sign-in", [{ method: "password", timestamp: t }]],
  ["a password sign-in after an older OTP", [{ method: "password", timestamp: t }, { method: "otp", timestamp: t - 600 }]],
];
const REFUSED_SESSIONS: [string, unknown][] = [
  ["an OTP (recovery link) session", [{ method: "otp", timestamp: t }]],
  ["a magic-link session", [{ method: "magiclink", timestamp: t }]],
  ["a recovery session", [{ method: "recovery", timestamp: t }]],
  ["a token without amr", NO_AMR],
  ["amr = null", null],
  ["an empty amr", []],
  ["amr as plain strings", ["password"]],
  ["an amr entry without a timestamp", [{ method: "password" }]],
  ["an amr timestamp that is text", [{ method: "password", timestamp: String(t) }]],
  ["a password sign-in older than the current OTP", [{ method: "otp", timestamp: t }, { method: "password", timestamp: t - 600 }]],
  ["password listed first but older than the OTP", [{ method: "password", timestamp: t - 600 }, { method: "otp", timestamp: t }]],
  ["password and OTP at the same moment", [{ method: "password", timestamp: t }, { method: "otp", timestamp: t }]],
];

async function staffAndOwner() {
  const { rewardId } = await createActiveProgram(db);
  const { qrToken, cardId } = await createCard(db);
  const staff = await createEmployee(db, "staff");
  const owner = await createEmployee(db, "admin");
  return { staff, owner, qrToken, cardId, rewardId };
}
const fails = (p: Promise<unknown>) => expect(p).rejects.toThrow(/not_authorized/);

describe("staff and owner rights need the current sign-in to be a password", () => {
  it.each(PASSWORD_SESSIONS)("allows %s", async (_name, amr) => {
    const { staff, owner, qrToken } = await staffAndOwner();
    expect(await asUser(db, staff.authUid, "select public.staff_recent_operations(5) is not null as ok", [], amr)).toEqual([{ ok: true }]);
    expect(await asUser(db, staff.authUid, "select public.staff_card_preview($1) is not null as ok", [qrToken], amr)).toEqual([{ ok: true }]);
    expect(await asUser(db, staff.authUid, "select id from public.employees", [], amr)).toEqual([{ id: staff.employeeId }]);
    expect(await asUser(db, staff.authUid, "select count(*)::int as n from public.rewards", [], amr)).toEqual([{ n: 1 }]);
    expect(await asUser(db, owner.authUid, "select public.admin_overview() is not null as ok", [], amr)).toEqual([{ ok: true }]);
    expect(await asUser(db, owner.authUid, "select count(*)::int as n from public.customers", [], amr)).toEqual([{ n: 1 }]);
    expect(await asUser(db, owner.authUid, "select count(*)::int as n from public.employees where id = any($1)", [[staff.employeeId, owner.employeeId]], amr)).toEqual([{ n: 2 }]);
  });

  it.each(REFUSED_SESSIONS)("refuses every staff function and table to %s", async (_name, amr) => {
    const { staff, qrToken, rewardId } = await staffAndOwner();
    const as = (sql: string, params: unknown[] = []) => asUser(db, staff.authUid, sql, params, amr);
    await fails(as("select public.staff_recent_operations(5)"));
    await fails(as("select public.staff_card_preview($1)", [qrToken]));
    await fails(as("select public.staff_find_customer('+40740000001')"));
    await fails(as("select public.award_stamp($1, gen_random_uuid(), null, null)", [qrToken]));
    await fails(as("select public.award_stamp_by_phone('+40740000001', gen_random_uuid(), null)"));
    await fails(as("select public.redeem_reward($1, $2, gen_random_uuid())", [qrToken, rewardId]));
    for (const table of ["employees", "rewards", "loyalty_programs", "offers"]) {
      expect(await as(`select * from public.${table}`), table).toEqual([]);
    }
    expect(await as("select private.is_employee() as e")).toEqual([{ e: false }]);
  });

  it.each(REFUSED_SESSIONS)("refuses every owner function and table to %s", async (_name, amr) => {
    const { owner, staff, cardId } = await staffAndOwner();
    const as = (sql: string, params: unknown[] = []) => asUser(db, owner.authUid, sql, params, amr);
    await fails(as("select public.admin_overview()"));
    await fails(as("select public.admin_list_employees()"));
    await fails(as("select public.admin_list_customers(null, 'all', 50, 0)"));
    await fails(as("select public.admin_set_employee_status($1, 'disabled')", [staff.employeeId]));
    await fails(as("select public.rotate_card_qr_token($1)", [cardId]));
    for (const table of ["employees", "customers", "loyalty_cards", "stamp_transactions", "reward_redemptions", "consents", "audit_logs", "program_state_changes"]) {
      expect(await as(`select id from public.${table}`), table).toEqual([]); // id: loyalty_cards grants columns only
    }
    expect(await as("select private.is_admin() as a")).toEqual([{ a: false }]);
  });
});

describe("customers keep signing in by SMS code (amr otp)", () => {
  const otp = [{ method: "otp", timestamp: t }];

  it("registers, sees the card and status, changes consent and rotates the own QR code", async () => {
    await createActiveProgram(db);
    const user = await createPhoneUser(db);
    const registered = await register(db, user.authUid); // default claims of a phone user: amr otp
    expect(registered.created).toBe(true);
    const as = (sql: string, params: unknown[] = []) => asUser(db, user.authUid, sql, params, otp);
    expect(await as("select (public.get_my_card() -> 'card' ->> 'id') = $1 as mine", [registered.card_id])).toEqual([{ mine: true }]);
    expect(await as("select public.my_customer_status() as s")).toEqual([{ s: "active" }]);
    expect(await as("select id from public.customers")).toEqual([{ id: registered.customer_id }]);
    await as("select public.set_marketing_consent(true, $1)", [CONSENT_VERSIONS.marketing]);
    expect(await as("select (public.rotate_card_qr_token($1) ->> 'card_id') = $2 as ok", [registered.card_id, registered.card_id])).toEqual([{ ok: true }]);
  });

  it("gets no staff or owner rights from an SMS session", async () => {
    const customer = await createRegisteredCustomer(db);
    await fails(asUser(db, customer.authUid, "select public.staff_recent_operations(5)", [], otp));
    expect(await asUser(db, customer.authUid, "select count(*)::int as n from public.employees", [], otp)).toEqual([{ n: 0 }]);
  });
});

describe("the recovery flow learns only whether the caller is an active employee", () => {
  const recovery = [{ method: "otp", timestamp: t }];
  const isActive = (authUid: string | null, amr: unknown = recovery) =>
    asUser<{ v: boolean }>(db, authUid, "select public.current_user_is_active_employee() as v", [], amr);

  it("answers true for an active employee in a recovery session, and nothing else opens", async () => {
    const staff = await createEmployee(db, "staff");
    expect(await isActive(staff.authUid)).toEqual([{ v: true }]);
    expect(await asUser(db, staff.authUid, "select * from public.employees", [], recovery)).toEqual([]);
    await fails(asUser(db, staff.authUid, "select public.staff_recent_operations(5)", [], recovery));
  });

  it("answers false for a disabled employee, a customer and an account without an employee row", async () => {
    const disabled = await createEmployee(db, "admin", "disabled");
    const customer = await createRegisteredCustomer(db);
    const { authUid: stranger } = await createPhoneUser(db);
    for (const uid of [disabled.authUid, customer.authUid, stranger]) expect(await isActive(uid)).toEqual([{ v: false }]);
  });

  it("returns only a boolean, and is not callable without a session", async () => {
    const { rows } = await db.pool.query(
      "select pg_get_function_result(p.oid) as r, p.prosecdef as definer from pg_proc p where p.oid = to_regprocedure('public.current_user_is_active_employee()')",
    );
    expect(rows).toEqual([{ r: "boolean", definer: true }]);
    await expect(isActive(null)).rejects.toThrow(/permission denied/);
  });
});
