/**
 * DATABASE tests (real PostgreSQL 17 + Supabase stub) for customer registration,
 * consent and data isolation. Phone verification is represented by
 * auth.users.phone_confirmed_at, which Supabase sets only after a correct OTP.
 */
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  asUser,
  award,
  balance,
  count,
  createActiveProgram,
  createCard,
  createEmployee,
  createPhoneUser,
  createRegisteredCustomer,
  createReward,
  freshDb,
  insertTx,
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

const consentRows = (customerId: string) =>
  db.pool
    .query("select purpose, text_version, status, collection_method from public.consents where customer_id = $1 order by created_at, purpose", [
      customerId,
    ])
    .then((r) => r.rows);

describe("register_customer", () => {
  it("is not available to anonymous visitors", async () => {
    await expect(
      asUser(db, null, "select public.register_customer('A', null, true, 't', 'p', false, 'm')"),
    ).rejects.toThrow(/permission denied/);
  });

  it("refuses a user whose phone is not verified", async () => {
    const unverified = await createPhoneUser(db, { verified: false });
    await expect(register(db, unverified.authUid)).rejects.toThrow(/phone_not_verified/);
    const noPhone = await createPhoneUser(db, { phone: null });
    await expect(register(db, noPhone.authUid)).rejects.toThrow(/phone_not_verified/);
    expect(await count(db, "select 1 from public.customers")).toBe(0);
  });

  it("refuses when the program terms are not accepted", async () => {
    const user = await createPhoneUser(db);
    await expect(register(db, user.authUid, { terms: false })).rejects.toThrow(/terms_required/);
    expect(await count(db, "select 1 from public.customers")).toBe(0);
  });

  it("creates the customer from the verified phone, an active card, and records terms and privacy separately", async () => {
    const user = await createPhoneUser(db, { phone: "+40722111222" });
    const result = await register(db, user.authUid, { name: "Maria", email: "maria@example.ro" });
    expect(result.created).toBe(true);
    const { rows } = await db.pool.query("select full_name, phone_e164, email, status, auth_user_id from public.customers where id = $1", [
      result.customer_id,
    ]);
    expect(rows[0]).toEqual({
      full_name: "Maria",
      phone_e164: "+40722111222",
      email: "maria@example.ro",
      status: "active",
      auth_user_id: user.authUid,
    });
    const { rows: cards } = await db.pool.query("select customer_id, status from public.loyalty_cards where id = $1", [result.card_id]);
    expect(cards[0]).toEqual({ customer_id: result.customer_id, status: "active" });
    expect(await consentRows(result.customer_id)).toEqual([
      { purpose: "privacy_notice", text_version: "privacy-test", status: "granted", collection_method: "web_form" },
      { purpose: "program_terms", text_version: "terms-test", status: "granted", collection_method: "web_form" },
    ]);
    expect(await count(db, "select 1 from public.audit_logs where action = 'customer.register'")).toBe(1);
  });

  it("records marketing consent only when the customer opts in", async () => {
    const optedIn = await createRegisteredCustomer(db, { marketing: true });
    const rows = await consentRows(optedIn.customerId);
    expect(rows.filter((r) => r.purpose === "marketing")).toEqual([
      { purpose: "marketing", text_version: "marketing-test", status: "granted", collection_method: "web_form" },
    ]);
    const optedOut = await createRegisteredCustomer(db, { marketing: false });
    expect((await consentRows(optedOut.customerId)).some((r) => r.purpose === "marketing")).toBe(false);
  });

  it("returns the same customer and card when called again, without duplicating anything", async () => {
    const user = await createPhoneUser(db);
    const first = await register(db, user.authUid);
    const second = await register(db, user.authUid, { name: "Alt nume" });
    expect(second).toEqual({ customer_id: first.customer_id, card_id: first.card_id, created: false });
    expect(await count(db, "select 1 from public.customers")).toBe(1);
    expect(await count(db, "select 1 from public.loyalty_cards")).toBe(1);
    expect(await count(db, "select 1 from public.consents")).toBe(2);
  });

  it("links an existing customer with the same phone instead of creating a duplicate", async () => {
    const { customerId, cardId } = await createCard(db); // created without an Auth account
    const { rows } = await db.pool.query("select phone_e164 from public.customers where id = $1", [customerId]);
    const user = await createPhoneUser(db, { phone: rows[0].phone_e164 });
    expect(await register(db, user.authUid)).toEqual({ customer_id: customerId, card_id: cardId, created: false });
    expect(await count(db, "select 1 from public.customers")).toBe(1);
  });

  it("refuses a phone already linked to a different account", async () => {
    const first = await createRegisteredCustomer(db);
    await db.pool.query("update auth.users set phone = null where id = $1", [first.authUid]);
    const second = await createPhoneUser(db, { phone: first.phone });
    await expect(register(db, second.authUid)).rejects.toThrow(/phone_conflict/);
  });

  it("refuses an email already used by another customer", async () => {
    await register(db, (await createPhoneUser(db)).authUid, { email: "same@example.ro" });
    await expect(register(db, (await createPhoneUser(db)).authUid, { email: "Same@Example.ro" })).rejects.toThrow(/email_in_use/);
  });

  it("refuses employee accounts", async () => {
    const staff = await createEmployee(db, "staff");
    await db.pool.query("update auth.users set phone = '40733000000', phone_confirmed_at = now() where id = $1", [staff.authUid]);
    await expect(register(db, staff.authUid)).rejects.toThrow(/not_allowed/);
  });

  it("refuses a blocked customer", async () => {
    const customer = await createRegisteredCustomer(db);
    await db.pool.query("update public.customers set status = 'blocked' where id = $1", [customer.customerId]);
    await expect(register(db, customer.authUid)).rejects.toThrow(/customer_not_active/);
  });

  it("creates exactly one customer when the same request arrives twice at once", async () => {
    const user = await createPhoneUser(db);
    const results = await Promise.allSettled([register(db, user.authUid), register(db, user.authUid)]);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await count(db, "select 1 from public.customers")).toBe(1);
    expect(await count(db, "select 1 from public.loyalty_cards")).toBe(1);
  });
});

describe("customer data isolation", () => {
  it("lets a customer read only their own profile, card, ledger, redemptions and consents", async () => {
    const { programId, rewardId, owner } = await createActiveProgram(db, { required_stamps: 1 });
    const a = await createRegisteredCustomer(db);
    const b = await createRegisteredCustomer(db, { marketing: true });
    await insertTx(db, a.cardId, programId, "earn", 1);
    await insertTx(db, b.cardId, programId, "earn", 2);
    await asUser(db, owner.authUid, "select public.redeem_reward($1, $2, gen_random_uuid())", [b.qrToken, rewardId]);

    const read = (sql: string) => asUser<{ id: string }>(db, a.authUid, sql);
    expect((await read("select id from public.customers")).map((r) => r.id)).toEqual([a.customerId]);
    expect((await read("select id from public.loyalty_cards")).map((r) => r.id)).toEqual([a.cardId]);
    expect(await asUser(db, a.authUid, "select card_id from public.stamp_transactions")).toEqual([{ card_id: a.cardId }]);
    expect(await read("select id from public.reward_redemptions")).toEqual([]);
    expect(await asUser(db, a.authUid, "select distinct customer_id from public.consents")).toEqual([{ customer_id: a.customerId }]);
  });

  it("returns nothing when a customer asks for another customer's records by id or QR token", async () => {
    const a = await createRegisteredCustomer(db);
    const b = await createRegisteredCustomer(db);
    expect(await asUser(db, a.authUid, "select * from public.customers where id = $1", [b.customerId])).toEqual([]);
    expect(await asUser(db, a.authUid, "select * from public.loyalty_cards where qr_token = $1", [b.qrToken])).toEqual([]);
    expect(await asUser(db, a.authUid, "select * from public.stamp_transactions where card_id = $1", [b.cardId])).toEqual([]);
    expect(await asUser(db, a.authUid, "select * from public.consents where customer_id = $1", [b.customerId])).toEqual([]);
  });

  it("shows a customer their own balance and zero for anyone else's card", async () => {
    const { programId } = await createActiveProgram(db);
    const a = await createRegisteredCustomer(db);
    const b = await createRegisteredCustomer(db);
    await insertTx(db, a.cardId, programId, "earn", 2);
    await insertTx(db, b.cardId, programId, "earn", 5);
    const sql = "select public.calculate_stamp_balance($1) as b";
    expect((await asUser<{ b: number }>(db, a.authUid, sql, [a.cardId]))[0].b).toBe(2);
    expect((await asUser<{ b: number }>(db, a.authUid, sql, [b.cardId]))[0].b).toBe(0);
  });

  it("hides employees, audit logs, offers and referrals from customers", async () => {
    await createEmployee(db, "admin");
    const a = await createRegisteredCustomer(db);
    for (const table of ["employees", "audit_logs", "offers", "referrals"]) {
      expect(await asUser(db, a.authUid, `select * from public.${table}`), table).toEqual([]);
    }
  });

  it("hides a draft program and its rewards, and shows the live program with its active rewards", async () => {
    const { rows } = await db.pool.query("insert into public.loyalty_programs (name) values ('Draft') returning id");
    await createReward(db, rows[0].id);
    const a = await createRegisteredCustomer(db);
    expect(await asUser(db, a.authUid, "select * from public.loyalty_programs")).toEqual([]);
    expect(await asUser(db, a.authUid, "select * from public.rewards")).toEqual([]);

    const { programId, rewardId } = await createActiveProgram(db, { stamp_threshold: 7 });
    await createReward(db, programId, { is_active: false });
    expect(await asUser(db, a.authUid, "select id, stamp_threshold from public.loyalty_programs")).toEqual([
      { id: programId, stamp_threshold: 7 },
    ]);
    expect(await asUser(db, a.authUid, "select id from public.rewards")).toEqual([{ id: rewardId }]);
  });

  it("gives a signed-in user who never registered no customer data", async () => {
    await createRegisteredCustomer(db);
    const stranger = await createPhoneUser(db);
    for (const table of ["customers", "loyalty_cards", "stamp_transactions", "consents"]) {
      expect(await asUser(db, stranger.authUid, `select * from public.${table}`), table).toEqual([]);
    }
  });

  it("stops showing data to a customer who has been blocked", async () => {
    const a = await createRegisteredCustomer(db);
    await db.pool.query("update public.customers set status = 'blocked' where id = $1", [a.customerId]);
    expect(await asUser(db, a.authUid, "select * from public.loyalty_cards")).toEqual([]);
  });
});

describe("customers cannot change their loyalty data", () => {
  it("denies direct writes to the ledger, card, profile status and consents", async () => {
    const { programId } = await createActiveProgram(db);
    const a = await createRegisteredCustomer(db);
    const attempts = [
      ["insert into public.stamp_transactions (card_id, program_id, type, delta) values ($1, $2, 'earn', 10)", [a.cardId, programId]],
      ["update public.customers set status = 'active', full_name = 'X' where id = $1", [a.customerId]],
      ["update public.loyalty_cards set status = 'active' where id = $1", [a.cardId]],
      [
        "insert into public.consents (customer_id, purpose, text_version, status, collection_method) values ($1, 'marketing', 'v', 'granted', 'x')",
        [a.customerId],
      ],
      ["insert into public.reward_redemptions (card_id, reward_id, employee_id, stamp_transaction_id, idempotency_key) values ($1, $1, $1, $1, $1)", [a.cardId]],
    ] as const;
    for (const [sql, params] of attempts) {
      await expect(asUser(db, a.authUid, sql, [...params]), sql).rejects.toThrow(/permission denied/);
    }
  });

  it("refuses to let a customer award, redeem or reverse with their own card", async () => {
    const { programId, rewardId } = await createActiveProgram(db, { required_stamps: 1 });
    const a = await createRegisteredCustomer(db);
    const txId = await insertTx(db, a.cardId, programId, "earn", 3);
    const calls = [
      ["select public.award_stamp($1, gen_random_uuid(), null, null)", [a.qrToken]],
      ["select public.redeem_reward($1, $2, gen_random_uuid())", [a.qrToken, rewardId]],
      ["select public.reverse_stamp_transaction($1, 'x', gen_random_uuid())", [txId]],
    ] as const;
    for (const [sql, params] of calls) {
      await expect(asUser(db, a.authUid, sql, [...params]), sql).rejects.toThrow(/not_authorized/);
    }
    expect(await balance(db, a.cardId)).toBe(3);
  });
});

describe("set_marketing_consent", () => {
  const setMarketing = (authUid: string, granted: boolean) =>
    asUser<{ r: { marketing: boolean } }>(db, authUid, "select public.set_marketing_consent($1, 'marketing-test') as r", [granted]).then(
      (rows) => rows[0].r,
    );

  it("appends a grant and a withdrawal, keeping the history", async () => {
    const a = await createRegisteredCustomer(db);
    expect(await setMarketing(a.authUid, true)).toEqual({ marketing: true });
    expect(await setMarketing(a.authUid, false)).toEqual({ marketing: false });
    const rows = (await consentRows(a.customerId)).filter((r) => r.purpose === "marketing");
    expect(rows.map((r) => [r.status, r.collection_method])).toEqual([
      ["granted", "customer_profile"],
      ["revoked", "customer_profile"],
    ]);
  });

  it("does not add a row when the choice does not change", async () => {
    const a = await createRegisteredCustomer(db, { marketing: false });
    await setMarketing(a.authUid, false);
    expect((await consentRows(a.customerId)).some((r) => r.purpose === "marketing")).toBe(false);
  });

  it("is refused to users who are not customers and to anonymous visitors", async () => {
    const stranger = await createPhoneUser(db);
    await expect(setMarketing(stranger.authUid, true)).rejects.toThrow(/not_a_customer/);
    await expect(asUser(db, null, "select public.set_marketing_consent(true, 'v')")).rejects.toThrow(/permission denied/);
  });
});

describe("QR tokens", () => {
  it("are 64 random hex characters, unique, and unrelated to the card id or phone", async () => {
    const tokens = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const card = await createCard(db);
      const { rows } = await db.pool.query(
        "select c.id, cu.phone_e164 from public.loyalty_cards c join public.customers cu on cu.id = c.customer_id where c.id = $1",
        [card.cardId],
      );
      expect(card.qrToken).toMatch(/^[0-9a-f]{64}$/);
      expect(card.qrToken).not.toContain(rows[0].id.replaceAll("-", "").slice(0, 12));
      expect(card.qrToken).not.toContain(rows[0].phone_e164.slice(-9));
      tokens.add(card.qrToken);
    }
    expect(tokens.size).toBe(200);
  });

  it("give no hint when an employee scans a guessed token", async () => {
    await createActiveProgram(db);
    const staff = await createEmployee(db);
    await createRegisteredCustomer(db);
    for (const guess of ["0".repeat(64), "f".repeat(64), randomUUID().replaceAll("-", "").repeat(2)]) {
      await expect(award(db, staff.authUid, guess)).rejects.toThrow(/card_not_found/);
    }
  });
});
