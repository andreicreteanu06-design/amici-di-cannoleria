/**
 * DATABASE tests (real PostgreSQL 17 + Supabase stub) for MEDIUM-04B: a blocked customer withdraws marketing
 * consent with their own session (public.withdraw_my_marketing_consent), and consent rows keep the order in
 * which their writers held the customer row lock.
 * Written before the function exists: every test that calls it fails until its migration lands.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CONSENT_VERSIONS } from "@/lib/registration";
import { executableByPublic } from "./catalog";
import {
  asUser,
  award,
  count,
  createActiveProgram,
  createEmployee,
  createPhoneUser,
  createRegisteredCustomer,
  freshDb,
  lockWaiters,
  openTx,
  register,
  type Db,
} from "./helpers";

let db: Db;
const sessions: { abandon: () => Promise<void> }[] = [];
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  // A transaction left open by a failed step keeps its client checked out, and db.drop() would wait for it.
  for (const s of sessions.splice(0)) await s.abandon();
  await db.drop();
});

const V = CONSENT_VERSIONS.marketing;
type Withdrawal = { marketing: boolean; changed: boolean };

const withdraw = (authUid: string | null) =>
  asUser<{ r: Withdrawal }>(db, authUid, "select public.withdraw_my_marketing_consent() as r").then((rows) => rows[0].r);
const setMarketing = (authUid: string, granted: boolean) =>
  asUser(db, authUid, "select public.set_marketing_consent($1, $2)", [granted, V]);
const setCustomerStatus = (customerId: string, status: "active" | "blocked" | "anonymized") =>
  db.pool.query("update public.customers set status = $2 where id = $1", [customerId, status]);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Marketing rows in recorded order (created_at). Used only where no two writers overlap. */
const marketingRows = async (customerId: string) =>
  (
    await db.pool.query(
      `select status, collection_method, text_version from public.consents
        where customer_id = $1 and purpose = 'marketing' order by created_at, id`,
      [customerId],
    )
  ).rows;

/** The current choice, read the way set_marketing_consent and register_customer read it. */
const currentMarketing = async (customerId: string) =>
  (
    await db.pool.query(
      `select status from public.consents where customer_id = $1 and purpose = 'marketing'
        order by created_at desc, id desc limit 1`,
      [customerId],
    )
  ).rows[0]?.status ?? null;

const marketingAudit = async (customerId: string) =>
  (
    await db.pool.query(
      `select actor_auth_user_id, actor_employee_id, target_table, metadata from public.audit_logs
        where action = 'consent.marketing' and target_id = $1 order by created_at`,
      [customerId],
    )
  ).rows;

/** A registered customer (marketing granted at registration unless said otherwise), then blocked. */
async function blockedCustomer(opts: { marketing?: boolean } = {}) {
  const customer = await createRegisteredCustomer(db, { marketing: opts.marketing ?? true });
  await setCustomerStatus(customer.customerId, "blocked");
  return customer;
}

/** openTx, rolled back by afterEach if the test fails before commit. */
async function begin(authUid: string) {
  const tx = await openTx(db, authUid);
  let open = true;
  const session = {
    query: tx.query,
    commit: async () => {
      open = false;
      await tx.commit();
    },
    abandon: async () => {
      if (!open) return;
      open = false;
      await tx.query("rollback").catch(() => {});
      await tx.commit();
    },
  };
  sessions.push(session);
  return session;
}

describe("withdraw_my_marketing_consent: a blocked customer withdraws marketing consent", () => {
  it("appends a revoked row collected by self-service and keeps the earlier grant", async () => {
    const a = await blockedCustomer();
    expect(await withdraw(a.authUid)).toEqual({ marketing: false, changed: true });
    expect(await marketingRows(a.customerId)).toEqual([
      { status: "granted", collection_method: "web_form", text_version: V },
      { status: "revoked", collection_method: "customer_self_service", text_version: V },
    ]);
    expect(await currentMarketing(a.customerId)).toBe("revoked");
  });

  it("records the same neutral self-service method for a blocked customer and for one unblocked meanwhile", async () => {
    const blocked = await blockedCustomer();
    const unblocked = await blockedCustomer();
    await setCustomerStatus(unblocked.customerId, "active"); // unblocked while the suspended page was open
    await withdraw(blocked.authUid);
    await withdraw(unblocked.authUid);
    for (const c of [blocked, unblocked]) {
      expect((await marketingRows(c.customerId)).at(-1)).toEqual({
        status: "revoked",
        collection_method: "customer_self_service",
        text_version: V,
      });
    }
  });

  it("records consent.marketing with the customer as actor, granted false and the customer status, nothing else", async () => {
    const a = await blockedCustomer();
    await withdraw(a.authUid);
    expect(await marketingAudit(a.customerId)).toEqual([
      {
        actor_auth_user_id: a.authUid,
        actor_employee_id: null,
        target_table: "customers",
        metadata: { granted: false, customer_status: "blocked" },
      },
    ]);
  });

  it("is idempotent: a second withdrawal adds no consent row and no audit row", async () => {
    const a = await blockedCustomer();
    await withdraw(a.authUid);
    expect(await withdraw(a.authUid)).toEqual({ marketing: false, changed: false });
    expect(await marketingRows(a.customerId)).toHaveLength(2);
    expect(await marketingAudit(a.customerId)).toHaveLength(1);
  });

  it("adds nothing for a blocked customer who never consented or whose last choice was already a withdrawal", async () => {
    const never = await blockedCustomer({ marketing: false });
    expect(await withdraw(never.authUid)).toEqual({ marketing: false, changed: false });
    expect(await marketingRows(never.customerId)).toEqual([]);
    expect(await marketingAudit(never.customerId)).toEqual([]);

    const earlier = await createRegisteredCustomer(db, { marketing: true });
    await setMarketing(earlier.authUid, false); // withdrawn on the profile page while still active
    await setCustomerStatus(earlier.customerId, "blocked");
    expect(await withdraw(earlier.authUid)).toEqual({ marketing: false, changed: false });
    expect((await marketingRows(earlier.customerId)).map((r) => r.status)).toEqual(["granted", "revoked"]);
    expect(await marketingAudit(earlier.customerId)).toHaveLength(1); // the profile withdrawal only
  });

  it("never grants: it takes no choice, and set_marketing_consent stays closed to a blocked customer", async () => {
    const a = await blockedCustomer({ marketing: false });
    await expect(asUser(db, a.authUid, "select public.withdraw_my_marketing_consent(true)")).rejects.toThrow(/does not exist/);
    await expect(setMarketing(a.authUid, true)).rejects.toThrow(/not_a_customer/);
    expect(await withdraw(a.authUid)).toEqual({ marketing: false, changed: false });
    expect(await marketingRows(a.customerId)).toEqual([]);
  });

  it("refuses an anonymized customer and leaves the profile anonymized", async () => {
    const a = await createRegisteredCustomer(db, { marketing: true });
    await setCustomerStatus(a.customerId, "anonymized");
    await expect(withdraw(a.authUid)).rejects.toThrow(/not_a_customer/);
    const { rows } = await db.pool.query("select status from public.customers where id = $1", [a.customerId]);
    expect(rows).toEqual([{ status: "anonymized" }]);
    expect((await marketingRows(a.customerId)).map((r) => r.status)).toEqual(["granted"]);
    expect(await marketingAudit(a.customerId)).toEqual([]);
  });

  it("is closed to anonymous visitors and refused to staff, the owner and users without a customer profile", async () => {
    await expect(withdraw(null)).rejects.toThrow(/permission denied/);
    const staff = await createEmployee(db, "staff");
    const owner = await createEmployee(db, "admin");
    const stranger = await createPhoneUser(db);
    for (const authUid of [staff.authUid, owner.authUid, stranger.authUid]) {
      await expect(withdraw(authUid), authUid).rejects.toThrow(/not_a_customer/);
    }
    expect(await count(db, "select 1 from public.consents")).toBe(0);
    expect(await count(db, "select 1 from public.audit_logs where action = 'consent.marketing'")).toBe(0);
  });

  it("withdraws only the caller's own consent and accepts no customer id", async () => {
    const a = await blockedCustomer();
    const b = await blockedCustomer();
    await expect(
      asUser(db, a.authUid, "select public.withdraw_my_marketing_consent($1::uuid)", [b.customerId]),
    ).rejects.toThrow(/does not exist/);
    await withdraw(a.authUid);
    expect(await currentMarketing(a.customerId)).toBe("revoked");
    expect(await currentMarketing(b.customerId)).toBe("granted");
    expect(await marketingAudit(b.customerId)).toEqual([]);
  });

  it("gives a blocked customer no card, balance, history, rewards or other rows, before or after withdrawing", async () => {
    await createActiveProgram(db);
    const staff = await createEmployee(db, "staff");
    const a = await createRegisteredCustomer(db, { marketing: true });
    await award(db, staff.authUid, a.qrToken);
    await setCustomerStatus(a.customerId, "blocked");

    const view = async () => ({
      card: (await asUser<{ c: unknown }>(db, a.authUid, "select public.get_my_card() as c"))[0].c,
      rows: (
        await asUser(
          db,
          a.authUid,
          `select (select count(*) from public.customers)::int as customers,
                  (select count(id) from public.loyalty_cards)::int as cards,
                  (select count(*) from public.stamp_transactions)::int as transactions,
                  (select count(*) from public.reward_redemptions)::int as redemptions,
                  (select count(*) from public.rewards)::int as rewards,
                  (select count(*) from public.loyalty_programs)::int as programs,
                  (select count(*) from public.consents)::int as consents,
                  (select count(*) from public.audit_logs)::int as audit`,
        )
      )[0],
    });
    const nothing = {
      card: { card: null, balance: 0, transactions: [] },
      rows: { customers: 0, cards: 0, transactions: 0, redemptions: 0, rewards: 0, programs: 0, consents: 0, audit: 0 },
    };

    expect(await view()).toEqual(nothing);
    expect(Object.keys(await withdraw(a.authUid)).sort()).toEqual(["changed", "marketing"]);
    expect(await view()).toEqual(nothing);
    await expect(asUser(db, a.authUid, "select public.rotate_card_qr_token($1)", [a.cardId])).rejects.toThrow(/not_authorized/);
  });

  it("leaves an active customer whose card is blocked on the existing profile withdrawal", async () => {
    const a = await createRegisteredCustomer(db, { marketing: true });
    await db.pool.query("update public.loyalty_cards set status = 'blocked' where id = $1", [a.cardId]);
    await setMarketing(a.authUid, false);
    expect((await marketingRows(a.customerId)).at(-1)).toEqual({
      status: "revoked",
      collection_method: "customer_profile",
      text_version: V,
    });
    expect(await currentMarketing(a.customerId)).toBe("revoked");
  });
});

describe("withdraw_my_marketing_consent: shape and privileges", () => {
  it("exists once, takes no arguments and runs as SECURITY DEFINER with an empty search_path", async () => {
    const { rows } = await db.pool.query(
      `select p.pronargs, p.prosecdef, p.proconfig from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.proname = 'withdraw_my_marketing_consent'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ pronargs: 0, prosecdef: true });
    expect(rows[0].proconfig).toContain('search_path=""');
  });

  it("is executable by signed-in users, never by anon or PUBLIC", async () => {
    const { rows } = await db.pool.query(
      `select has_function_privilege('authenticated', 'public.withdraw_my_marketing_consent()', 'execute') as authenticated,
              has_function_privilege('anon', 'public.withdraw_my_marketing_consent()', 'execute') as anon`,
    );
    expect(rows[0]).toEqual({ authenticated: true, anon: false });
    expect(await executableByPublic((sql, params) => db.pool.query(sql, params))).not.toContain(
      "public.withdraw_my_marketing_consent",
    );
  });

  it("takes the caller only from auth.uid(), never from request settings", async () => {
    const { rows } = await db.pool.query(
      "select prosrc from pg_proc where oid = to_regprocedure('public.withdraw_my_marketing_consent()')",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].prosrc).toMatch(/auth\.uid\(\)/);
    expect(rows[0].prosrc).not.toMatch(/current_setting|request\.jwt/);
  });
});

describe("consent order follows the customer row lock", () => {
  it("control: a withdrawal that started after the grant and waited for its lock is the current choice", async () => {
    const a = await createRegisteredCustomer(db, { marketing: false });
    const grant = await begin(a.authUid);
    await grant.query("select public.set_marketing_consent(true, $1)", [V]); // holds the customer row lock
    const withdrawal = setMarketing(a.authUid, false); // a later request, waits for the lock
    await lockWaiters(db, 1);
    await grant.commit();
    await withdrawal;
    expect(await currentMarketing(a.customerId)).toBe("revoked");
  });

  it("set_marketing_consent: a withdrawal serialized after a grant is the current choice even if its request started first", async () => {
    const a = await createRegisteredCustomer(db, { marketing: false });
    const withdrawal = await begin(a.authUid); // the withdrawal request starts first...
    const { rows: started } = await withdrawal.query("select now() as at");
    await sleep(5);
    const grant = await begin(a.authUid);
    await grant.query("select public.set_marketing_consent(true, $1)", [V]); // ...the grant takes the lock first
    const waiting = withdrawal.query("select public.set_marketing_consent(false, $1)", [V]);
    await Promise.race([lockWaiters(db, 1), waiting]);
    await grant.commit();
    await waiting; // reads the committed grant, then writes after it
    await withdrawal.commit();

    const { rows: grantRow } = await db.pool.query(
      "select created_at from public.consents where customer_id = $1 and purpose = 'marketing' and status = 'granted'",
      [a.customerId],
    );
    expect(started[0].at.getTime()).toBeLessThan(grantRow[0].created_at.getTime()); // the inversion is real
    expect(await count(db, "select 1 from public.consents where customer_id = $1 and purpose = 'marketing'", [a.customerId])).toBe(2);
    expect(await currentMarketing(a.customerId)).toBe("revoked");
  });

  it("withdraw_my_marketing_consent: a withdrawal serialized after a grant and a block is the current choice even if its request started first", async () => {
    const a = await createRegisteredCustomer(db, { marketing: false });
    const owner = await createEmployee(db, "admin");
    const withdrawal = await begin(a.authUid); // the customer's request starts first
    const { rows: started } = await withdrawal.query("select now() as at");
    await sleep(5);
    await setMarketing(a.authUid, true); // a grant from the profile page commits while the customer is active
    const block = await begin(owner.authUid);
    await block.query("select public.admin_set_customer_status($1, 'blocked', 'Test block')", [a.customerId]);
    const waiting = withdrawal.query("select public.withdraw_my_marketing_consent() as r");
    await Promise.race([lockWaiters(db, 1), waiting]); // the withdrawal waits for the owner's row lock
    await block.commit();
    expect((await waiting).rows[0].r).toEqual({ marketing: false, changed: true });
    await withdrawal.commit();

    const { rows: grantRow } = await db.pool.query(
      "select created_at from public.consents where customer_id = $1 and purpose = 'marketing' and status = 'granted'",
      [a.customerId],
    );
    expect(started[0].at.getTime()).toBeLessThan(grantRow[0].created_at.getTime());
    expect(await currentMarketing(a.customerId)).toBe("revoked");
    // audit_logs.created_at is the request start (now()) for every audit row: find the event, not its position.
    const audit = (await marketingAudit(a.customerId)).map((r) => r.metadata);
    expect(audit).toHaveLength(2);
    expect(audit).toEqual(expect.arrayContaining([{ granted: true }, { granted: false, customer_status: "blocked" }]));
  });
});

describe("withdrawal and the owner's unblock serialize on the customer row", () => {
  it("a withdrawal that waits for the owner's unblock still withdraws, recorded with the status it found", async () => {
    const a = await blockedCustomer();
    const owner = await createEmployee(db, "admin");
    const unblock = await begin(owner.authUid);
    await unblock.query("select public.admin_set_customer_status($1, 'active', null)", [a.customerId]);
    const waiting = withdraw(a.authUid);
    await Promise.race([lockWaiters(db, 1), waiting]);
    await unblock.commit();
    expect(await waiting).toEqual({ marketing: false, changed: true });
    expect(await currentMarketing(a.customerId)).toBe("revoked");
    expect((await marketingAudit(a.customerId)).map((r) => r.metadata)).toEqual([{ granted: false, customer_status: "active" }]);
  });

  it("an unblock that waits for a withdrawal keeps it", async () => {
    const a = await blockedCustomer();
    const owner = await createEmployee(db, "admin");
    const withdrawal = await begin(a.authUid);
    await withdrawal.query("select public.withdraw_my_marketing_consent()");
    const unblock = asUser(db, owner.authUid, "select public.admin_set_customer_status($1, 'active', null)", [a.customerId]);
    await Promise.race([lockWaiters(db, 1), unblock]);
    await withdrawal.commit();
    await unblock;
    const { rows } = await db.pool.query("select status from public.customers where id = $1", [a.customerId]);
    expect(rows).toEqual([{ status: "active" }]);
    expect(await currentMarketing(a.customerId)).toBe("revoked");
    expect((await marketingAudit(a.customerId)).map((r) => r.metadata)).toEqual([{ granted: false, customer_status: "blocked" }]);
  });

  it("a withdrawal that waits for a grant holding the customer row is applied after it", async () => {
    const a = await createRegisteredCustomer(db, { marketing: false });
    const grant = await begin(a.authUid);
    await grant.query("select public.set_marketing_consent(true, $1)", [V]);
    const waiting = withdraw(a.authUid);
    await Promise.race([lockWaiters(db, 1), waiting]);
    await grant.commit();
    expect(await waiting).toEqual({ marketing: false, changed: true });
    expect((await marketingRows(a.customerId)).map((r) => r.status)).toEqual(["granted", "revoked"]);
    expect(await currentMarketing(a.customerId)).toBe("revoked");
  });
});

describe("set_marketing_consent and the owner's block serialize on the customer row", () => {
  /** The owner's block, uncommitted: it holds the customer row lock. Returns its backend pid to wait on. */
  async function ownerBlocking(customerId: string) {
    const owner = await createEmployee(db, "admin");
    const block = await begin(owner.authUid);
    const { rows } = await block.query("select pg_backend_pid() as pid");
    await block.query("select public.admin_set_customer_status($1, 'blocked', 'Test block')", [customerId]);
    return { block, pid: rows[0].pid as number };
  }
  const customerStatus = async (customerId: string) =>
    (await db.pool.query("select status from public.customers where id = $1", [customerId])).rows[0].status;

  it("a grant that read the customer as active and waited for the owner's block is refused once the block commits", async () => {
    const a = await createRegisteredCustomer(db, { marketing: false });
    const { block, pid } = await ownerBlocking(a.customerId);
    const grant = setMarketing(a.authUid, true); // reads the customer as active, then waits for the row
    await Promise.race([lockWaiters(db, 1, { blockedBy: pid }), grant.catch(() => undefined)]);
    await block.commit();
    await expect(grant).rejects.toThrow(/not_a_customer/);
    expect(await customerStatus(a.customerId)).toBe("blocked");
    expect(await marketingRows(a.customerId)).toEqual([]);
    expect(await marketingAudit(a.customerId)).toEqual([]);
  });

  it("a profile withdrawal that waited for the owner's block is refused too; the dedicated withdrawal still works", async () => {
    const a = await createRegisteredCustomer(db, { marketing: true });
    const { block, pid } = await ownerBlocking(a.customerId);
    const profileWithdrawal = setMarketing(a.authUid, false);
    await Promise.race([lockWaiters(db, 1, { blockedBy: pid }), profileWithdrawal.catch(() => undefined)]);
    await block.commit();
    await expect(profileWithdrawal).rejects.toThrow(/not_a_customer/);
    await expect(setMarketing(a.authUid, false)).rejects.toThrow(/not_a_customer/); // nor afterwards
    expect((await marketingRows(a.customerId)).map((r) => r.status)).toEqual(["granted"]);

    expect(await withdraw(a.authUid)).toEqual({ marketing: false, changed: true });
    expect(await customerStatus(a.customerId)).toBe("blocked");
    expect(await marketingRows(a.customerId)).toEqual([
      { status: "granted", collection_method: "web_form", text_version: V },
      { status: "revoked", collection_method: "customer_self_service", text_version: V },
    ]);
    expect((await marketingAudit(a.customerId)).map((r) => r.metadata)).toEqual([{ granted: false, customer_status: "blocked" }]);
  });
});

describe("set_marketing_consent and an anonymized customer", () => {
  const totals = async () => ({
    consents: await count(db, "select 1 from public.consents"),
    audit: await count(db, "select 1 from public.audit_logs"),
  });

  it("refuses to grant or withdraw: no consent row, no audit row, the customer stays anonymized", async () => {
    // One customer with marketing granted, one without, so each call would change something if it ran.
    for (const marketing of [true, false]) {
      const a = await createRegisteredCustomer(db, { marketing });
      await setCustomerStatus(a.customerId, "anonymized");
      const before = await totals();
      const rowsBefore = await marketingRows(a.customerId);
      for (const granted of [true, false]) {
        await expect(setMarketing(a.authUid, granted), `marketing ${marketing}, set ${granted}`).rejects.toMatchObject({
          code: "42501", // insufficient_privilege
          message: "not_a_customer",
        });
      }
      expect(await totals()).toEqual(before);
      expect(await marketingRows(a.customerId)).toEqual(rowsBefore);
      const { rows } = await db.pool.query("select status from public.customers where id = $1", [a.customerId]);
      expect(rows).toEqual([{ status: "anonymized" }]);
    }

    // Control: the same call for an active customer writes one consent row and one audit row.
    const control = await createRegisteredCustomer(db, { marketing: false });
    const before = await totals();
    await setMarketing(control.authUid, true);
    expect(await totals()).toEqual({ consents: before.consents + 1, audit: before.audit + 1 });
  });
});

describe("register_customer serializes its marketing write on the customer row", () => {
  const REGISTER = "select public.register_customer($1, $2, $3, $4, $5, $6, $7) as r";
  const registerParams = (marketing: boolean) => [
    "Client Test",
    null,
    true,
    CONSENT_VERSIONS.program_terms,
    CONSENT_VERSIONS.privacy_notice,
    marketing,
    V,
  ];

  it("a re-registration waits for a grant holding the customer row instead of writing a second grant", async () => {
    const a = await createRegisteredCustomer(db, { marketing: false });
    const grant = await begin(a.authUid);
    await grant.query("select public.set_marketing_consent(true, $1)", [V]); // holds the customer row lock
    const again = register(db, a.authUid, { marketing: true }); // the form sent again from another tab
    await Promise.race([lockWaiters(db, 1), again]);
    await grant.commit();
    await again;
    expect((await marketingRows(a.customerId)).map((r) => r.status)).toEqual(["granted"]);
  });

  it("a re-registration waits for a withdrawal holding the customer row instead of writing a second withdrawal", async () => {
    const a = await createRegisteredCustomer(db, { marketing: true });
    const withdrawal = await begin(a.authUid);
    await withdrawal.query("select public.withdraw_my_marketing_consent()");
    const again = register(db, a.authUid, { marketing: false });
    await Promise.race([lockWaiters(db, 1), again]);
    await withdrawal.commit();
    await again;
    expect((await marketingRows(a.customerId)).map((r) => r.status)).toEqual(["granted", "revoked"]);
  });

  it("a re-registration that read the customer while the owner was blocking them grants nothing", async () => {
    const a = await createRegisteredCustomer(db, { marketing: false });
    const owner = await createEmployee(db, "admin");
    const block = await begin(owner.authUid);
    await block.query("select public.admin_set_customer_status($1, 'blocked', 'Test block')", [a.customerId]);
    const again = register(db, a.authUid, { marketing: true });
    await Promise.race([lockWaiters(db, 1), again.catch(() => undefined)]);
    await block.commit();
    await expect(again).rejects.toThrow(/customer_not_active/);
    expect(await marketingRows(a.customerId)).toEqual([]);
  });

  it("a re-registration serialized after a withdrawal is the current choice even if its request started first", async () => {
    const a = await createRegisteredCustomer(db, { marketing: true });
    const again = await begin(a.authUid); // the re-registration request starts first...
    const { rows: started } = await again.query("select now() as at");
    await sleep(5);
    await setMarketing(a.authUid, false); // ...a withdrawal on the profile page commits...
    await again.query(REGISTER, registerParams(true)); // ...then the form, ticked, is saved
    await again.commit();

    const { rows: revoked } = await db.pool.query(
      "select created_at from public.consents where customer_id = $1 and purpose = 'marketing' and status = 'revoked'",
      [a.customerId],
    );
    expect(started[0].at.getTime()).toBeLessThan(revoked[0].created_at.getTime()); // the inversion is real
    expect(await currentMarketing(a.customerId)).toBe("granted");
  });
});

describe("my_marketing_consent", () => {
  const myMarketing = (authUid: string | null) =>
    asUser<{ m: boolean | null }>(db, authUid, "select public.my_marketing_consent() as m").then((rows) => rows[0].m);

  it("tells an active or blocked customer only whether their own latest marketing choice is a grant", async () => {
    const active = await createRegisteredCustomer(db, { marketing: true });
    const never = await createRegisteredCustomer(db, { marketing: false });
    const blocked = await blockedCustomer();
    expect(await myMarketing(active.authUid)).toBe(true);
    expect(await myMarketing(never.authUid)).toBe(false);
    expect(await myMarketing(blocked.authUid)).toBe(true);
    await withdraw(blocked.authUid);
    expect(await myMarketing(blocked.authUid)).toBe(false);
    await setMarketing(active.authUid, false);
    expect(await myMarketing(active.authUid)).toBe(false);
    expect(await myMarketing(never.authUid)).toBe(false);
  });

  it("returns null to anonymized customers, staff, the owner and users without a customer profile", async () => {
    const anonymized = await createRegisteredCustomer(db, { marketing: true });
    await setCustomerStatus(anonymized.customerId, "anonymized");
    const staff = await createEmployee(db, "staff");
    const owner = await createEmployee(db, "admin");
    const stranger = await createPhoneUser(db);
    for (const authUid of [anonymized.authUid, staff.authUid, owner.authUid, stranger.authUid]) {
      expect(await myMarketing(authUid), authUid).toBeNull();
    }
  });

  it("is closed to anonymous visitors", async () => {
    await expect(myMarketing(null)).rejects.toThrow(/permission denied/);
  });

  it("exists once, takes no arguments, returns only a boolean and runs as SECURITY DEFINER with an empty search_path", async () => {
    const { rows } = await db.pool.query(
      `select p.pronargs, p.prosecdef, p.proconfig, pg_get_function_result(p.oid) as result, p.prosrc from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.proname = 'my_marketing_consent'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ pronargs: 0, prosecdef: true, result: "boolean" });
    expect(rows[0].proconfig).toContain('search_path=""');
    expect(rows[0].prosrc).toMatch(/auth\.uid\(\)/);
    expect(rows[0].prosrc).not.toMatch(/current_setting|request\.jwt/);
  });

  it("is executable by signed-in users, never by anon or PUBLIC", async () => {
    const { rows } = await db.pool.query(
      `select has_function_privilege('authenticated', 'public.my_marketing_consent()', 'execute') as authenticated,
              has_function_privilege('anon', 'public.my_marketing_consent()', 'execute') as anon`,
    );
    expect(rows[0]).toEqual({ authenticated: true, anon: false });
    expect(await executableByPublic((sql, params) => db.pool.query(sql, params))).not.toContain("public.my_marketing_consent");
  });
});
