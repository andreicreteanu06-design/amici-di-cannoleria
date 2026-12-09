/**
 * DATABASE regression tests for the Phase 4.1 security review (migration 600).
 * Each block names the issue it guards against.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CONSENT_VERSIONS } from "@/lib/registration";
import {
  asUser,
  award,
  count,
  createActiveProgram,
  createCard,
  createEmployee,
  createPhoneUser,
  createRegisteredCustomer,
  freshDb,
  insertTx,
  openTx,
  register,
  stateAfter,
  type Db,
} from "./helpers";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.drop();
});

type MyCard = {
  card: { id: string; qr_token: string; created_at: string } | null;
  balance: number;
  transactions: Record<string, unknown>[];
};
const myCard = (authUid: string) => asUser<{ r: MyCard }>(db, authUid, "select public.get_my_card() as r").then((rows) => rows[0].r);
const rotate = (authUid: string, cardId: string) =>
  asUser<{ r: { card_id: string } }>(db, authUid, "select public.rotate_card_qr_token($1) as r", [cardId]).then((rows) => rows[0].r);
const tokenOf = (cardId: string) =>
  db.pool.query("select qr_token from public.loyalty_cards where id = $1", [cardId]).then((r) => r.rows[0].qr_token as string);

describe("customers do not see internal ledger fields (employee ids, receipts, idempotency keys)", () => {
  it("reads the card, balance and history only through get_my_card, without employee ids", async () => {
    const { programId, owner } = await createActiveProgram(db);
    const a = await createRegisteredCustomer(db);
    await award(db, owner.authUid, a.qrToken, { receipt: 42, visit: "bon-1" });
    await insertTx(db, a.cardId, programId, "earn", 2);

    const card = await myCard(a.authUid);
    expect(card.card).toEqual({ id: a.cardId, qr_token: a.qrToken, created_at: expect.any(String) });
    expect(card.balance).toBe(3);
    expect(card.transactions).toHaveLength(2);
    for (const tx of card.transactions) expect(Object.keys(tx).sort()).toEqual(["created_at", "delta", "id", "type"]);

    // The tables themselves no longer return ledger, redemption or card rows to customers.
    expect(await asUser(db, a.authUid, "select employee_id, receipt_amount from public.stamp_transactions")).toEqual([]);
    expect(await asUser(db, a.authUid, "select employee_id from public.reward_redemptions")).toEqual([]);
    expect(await asUser(db, a.authUid, "select id from public.loyalty_cards")).toEqual([]);
  });

  it("returns only the caller's own card, nothing for strangers and blocked customers, and is closed to anonymous visitors", async () => {
    const a = await createRegisteredCustomer(db);
    const b = await createRegisteredCustomer(db);
    expect((await myCard(a.authUid)).card?.id).toBe(a.cardId);
    expect((await myCard(b.authUid)).card?.id).toBe(b.cardId);
    const stranger = await createPhoneUser(db);
    expect(await myCard(stranger.authUid)).toEqual({ card: null, balance: 0, transactions: [] });
    await db.pool.query("update public.customers set status = 'blocked' where id = $1", [a.customerId]);
    expect(await myCard(a.authUid)).toEqual({ card: null, balance: 0, transactions: [] });
    await expect(asUser(db, null, "select public.get_my_card()")).rejects.toThrow(/permission denied/);
  });
});

describe("staff cannot list QR tokens", () => {
  it("keeps the qr_token column closed to staff and owner, while scanning still works", async () => {
    await createActiveProgram(db);
    const { qrToken, cardId } = await createCard(db);
    const staff = await createEmployee(db, "staff");
    const admin = await createEmployee(db, "admin");
    const cards = "select id, customer_id, status, created_at from public.loyalty_cards";
    expect(await asUser(db, admin.authUid, cards)).toHaveLength(1);
    expect(await asUser(db, staff.authUid, cards)).toEqual([]); // migration 1200: no card rows for staff
    for (const who of [staff, admin]) {
      await expect(asUser(db, who.authUid, "select qr_token from public.loyalty_cards")).rejects.toThrow(/permission denied/);
      await expect(asUser(db, who.authUid, "select * from public.loyalty_cards")).rejects.toThrow(/permission denied/);
      await expect(
        asUser(db, who.authUid, "select id from public.loyalty_cards where qr_token = $1", [qrToken]),
      ).rejects.toThrow(/permission denied/);
    }
    expect((await award(db, staff.authUid, qrToken)).stamps_awarded).toBeGreaterThan(0);
    expect(cardId).toBeTruthy();
  });
});

describe("QR token rotation", () => {
  it("lets a customer replace their own token: the old QR stops working, the card and its stamps stay", async () => {
    await createActiveProgram(db);
    const staff = await createEmployee(db, "staff");
    const a = await createRegisteredCustomer(db);
    await award(db, staff.authUid, a.qrToken);

    expect(await rotate(a.authUid, a.cardId)).toEqual({ card_id: a.cardId });
    const fresh = await tokenOf(a.cardId);
    expect(fresh).toMatch(/^[0-9a-f]{64}$/);
    expect(fresh).not.toBe(a.qrToken);
    await expect(award(db, staff.authUid, a.qrToken)).rejects.toThrow(/card_not_found/);
    expect((await award(db, staff.authUid, fresh)).balance).toBe(2);
    expect((await myCard(a.authUid)).card?.qr_token).toBe(fresh);
  });

  it("lets the owner rotate any active card, and refuses other customers, staff, blocked cards and anonymous visitors", async () => {
    const a = await createRegisteredCustomer(db);
    const b = await createRegisteredCustomer(db);
    const staff = await createEmployee(db, "staff");
    const admin = await createEmployee(db, "admin");

    await expect(rotate(b.authUid, a.cardId)).rejects.toThrow(/not_authorized/);
    await expect(rotate(staff.authUid, a.cardId)).rejects.toThrow(/not_authorized/);
    expect(await tokenOf(a.cardId)).toBe(a.qrToken);

    expect(await rotate(admin.authUid, a.cardId)).toEqual({ card_id: a.cardId });
    expect(await tokenOf(a.cardId)).not.toBe(a.qrToken);

    await db.pool.query("update public.loyalty_cards set status = 'blocked' where id = $1", [b.cardId]);
    await expect(rotate(admin.authUid, b.cardId)).rejects.toThrow(/card_not_active/);
    await expect(asUser(db, null, "select public.rotate_card_qr_token(gen_random_uuid())")).rejects.toThrow(/permission denied/);
  });

  it("audits the rotation without writing either token", async () => {
    const a = await createRegisteredCustomer(db);
    await rotate(a.authUid, a.cardId);
    const fresh = await tokenOf(a.cardId);
    const { rows } = await db.pool.query("select metadata::text as m from public.audit_logs where action = 'card.qr_rotated'");
    expect(rows).toHaveLength(1);
    expect(rows[0].m).not.toContain(a.qrToken);
    expect(rows[0].m).not.toContain(fresh);
  });
});

describe("consent text versions are decided by the database, not the caller", () => {
  it("keeps the database versions in step with the versions the app shows", async () => {
    const { rows } = await db.pool.query("select purpose, version from private.consent_text_versions order by purpose");
    expect(Object.fromEntries(rows.map((r) => [r.purpose, r.version]))).toEqual(CONSENT_VERSIONS);
  });

  it("refuses a registration that claims any other version of the terms, privacy notice or marketing text", async () => {
    const user = await createPhoneUser(db);
    const v = CONSENT_VERSIONS;
    for (const [terms, privacy, marketing] of [
      ["v999", v.privacy_notice, v.marketing],
      [v.program_terms, "old", v.marketing],
      [v.program_terms, v.privacy_notice, "x"],
    ]) {
      await expect(
        asUser(db, user.authUid, "select public.register_customer('A', null, true, $1, $2, true, $3)", [terms, privacy, marketing]),
      ).rejects.toThrow(/consent_version_mismatch/);
    }
    expect(await count(db, "select 1 from public.customers")).toBe(0);
    expect(await count(db, "select 1 from public.consents")).toBe(0);
  });

  it("refuses a marketing choice with another version, and follows a version change made in the database", async () => {
    const a = await createRegisteredCustomer(db);
    await expect(asUser(db, a.authUid, "select public.set_marketing_consent(true, 'v999')")).rejects.toThrow(/consent_version_mismatch/);

    await db.pool.query("update private.consent_text_versions set version = 'v2' where purpose = 'marketing'");
    await expect(
      asUser(db, a.authUid, "select public.set_marketing_consent(true, $1)", [CONSENT_VERSIONS.marketing]),
    ).rejects.toThrow(/consent_version_mismatch/);
    await asUser(db, a.authUid, "select public.set_marketing_consent(true, 'v2')");
    const { rows } = await db.pool.query("select text_version from public.consents where purpose = 'marketing'");
    expect(rows).toEqual([{ text_version: "v2" }]);
  });

  it("keeps the version table out of reach of the API roles", async () => {
    const a = await createRegisteredCustomer(db);
    const admin = await createEmployee(db, "admin");
    for (const uid of [null, a.authUid, admin.authUid]) {
      await expect(asUser(db, uid, "select * from private.consent_text_versions")).rejects.toThrow(/permission denied/);
    }
  });
});

describe("consent history is immutable and personal", () => {
  it("cannot be edited or deleted, even by the database owner", async () => {
    const a = await createRegisteredCustomer(db, { marketing: true });
    await asUser(db, a.authUid, "select public.set_marketing_consent(false, $1)", [CONSENT_VERSIONS.marketing]);
    await expect(db.pool.query("update public.consents set status = 'granted' where customer_id = $1", [a.customerId])).rejects.toThrow();
    await expect(db.pool.query("delete from public.consents where customer_id = $1", [a.customerId])).rejects.toThrow();
    const { rows } = await db.pool.query(
      "select status from public.consents where customer_id = $1 and purpose = 'marketing' order by created_at",
      [a.customerId],
    );
    expect(rows.map((r) => r.status)).toEqual(["granted", "revoked"]);
  });

  it("changes only the caller's own consent", async () => {
    const a = await createRegisteredCustomer(db);
    const b = await createRegisteredCustomer(db);
    await asUser(db, a.authUid, "select public.set_marketing_consent(true, $1)", [CONSENT_VERSIONS.marketing]);
    expect(await count(db, "select 1 from public.consents where customer_id = $1 and purpose = 'marketing'", [b.customerId])).toBe(0);
    expect(await count(db, "select 1 from public.consents where customer_id = $1 and purpose = 'marketing'", [a.customerId])).toBe(1);
  });
});

describe("registration does not reveal which emails belong to customers", () => {
  it("registers without the email when another customer already uses it, with no error to probe", async () => {
    await register(db, (await createPhoneUser(db)).authUid, { email: "same@example.ro" });
    const second = await register(db, (await createPhoneUser(db)).authUid, { email: "Same@Example.ro" });
    expect(second).toMatchObject({ created: true, email_saved: false });
    const { rows } = await db.pool.query("select email from public.customers where id = $1", [second.customer_id]);
    expect(rows).toEqual([{ email: null }]);
  });

  it("reports email_saved for a new address", async () => {
    const result = await register(db, (await createPhoneUser(db)).authUid, { email: "new@example.ro" });
    expect(result).toMatchObject({ created: true, email_saved: true });
  });
});

describe("QR token rotation under concurrency and with existing history (Phase 4.2)", () => {
  // Phase 8A (migration 1000): the second of two simultaneous rotations is refused instead of rotating twice.
  it("serializes two rotations of the same card: the first wins, the second is refused, one is audited", async () => {
    const a = await createRegisteredCustomer(db);
    const admin = await createEmployee(db, "admin");
    const first = await openTx(db, a.authUid);
    await first.query("select public.rotate_card_qr_token($1)", [a.cardId]);
    const second = rotate(admin.authUid, a.cardId);
    expect(await stateAfter(second, 300)).toBe("pending"); // waits for the row lock
    const { rows: mid } = await first.query("select (public.get_my_card() -> 'card' ->> 'qr_token') as t");
    await first.commit();
    await expect(second).rejects.toThrow(/rotation_too_soon/);
    const final = await tokenOf(a.cardId);
    expect(final).toBe(mid[0].t);
    expect(final).not.toBe(a.qrToken);
    expect(await count(db, "select 1 from public.audit_logs where action = 'card.qr_rotated' and target_id = $1", [a.cardId])).toBe(1);
  });

  it("refuses a scan with the old token that was waiting while the rotation committed", async () => {
    await createActiveProgram(db);
    const staff = await createEmployee(db, "staff");
    const a = await createRegisteredCustomer(db);
    const tx = await openTx(db, a.authUid);
    await tx.query("select public.rotate_card_qr_token($1)", [a.cardId]);
    const scan = award(db, staff.authUid, a.qrToken);
    expect(await stateAfter(scan, 300)).toBe("pending");
    await tx.commit();
    await expect(scan).rejects.toThrow(/card_not_found/);
    expect(await count(db, "select 1 from public.stamp_transactions where card_id = $1", [a.cardId])).toBe(0);
  });

  it("keeps stamps, redemptions and the balance of the card", async () => {
    const { rewardId } = await createActiveProgram(db, { required_stamps: 1 });
    const staff = await createEmployee(db, "staff");
    const a = await createRegisteredCustomer(db);
    await award(db, staff.authUid, a.qrToken);
    await award(db, staff.authUid, a.qrToken, { visit: "v2" });
    await asUser(db, staff.authUid, "select public.redeem_reward($1, $2, gen_random_uuid())", [a.qrToken, rewardId]);
    const before = await myCard(a.authUid);
    const ledger = () => db.pool.query("select id from public.stamp_transactions where card_id = $1 order by id", [a.cardId]).then((r) => r.rows);
    const redemptions = () => db.pool.query("select id from public.reward_redemptions where card_id = $1", [a.cardId]).then((r) => r.rows);
    const [ledgerBefore, redemptionsBefore] = [await ledger(), await redemptions()];

    await rotate(a.authUid, a.cardId);
    const after = await myCard(a.authUid);
    expect(after.balance).toBe(before.balance);
    expect(after.transactions).toEqual(before.transactions);
    expect(await ledger()).toEqual(ledgerBefore);
    expect(await redemptions()).toEqual(redemptionsBefore);
    expect(redemptionsBefore).toHaveLength(1);
  });

  it("waits for a concurrent block of the card and then refuses to rotate it", async () => {
    const a = await createRegisteredCustomer(db);
    const blocker = await db.pool.connect();
    await blocker.query("begin");
    await blocker.query("update public.loyalty_cards set status = 'blocked' where id = $1", [a.cardId]);
    const rotation = rotate(a.authUid, a.cardId);
    expect(await stateAfter(rotation, 300)).toBe("pending");
    await blocker.query("commit");
    blocker.release();
    await expect(rotation).rejects.toThrow(/card_not_active/);
    expect(await tokenOf(a.cardId)).toBe(a.qrToken);
  });

  it("refuses a disabled owner", async () => {
    const a = await createRegisteredCustomer(db);
    const admin = await createEmployee(db, "admin", "disabled");
    await expect(rotate(admin.authUid, a.cardId)).rejects.toThrow(/not_authorized/);
  });
});
