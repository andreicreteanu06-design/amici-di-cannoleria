import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { inject } from "vitest";
import { CONSENT_VERSIONS } from "@/lib/registration";

/** Test helpers: a fresh database per test, role switching, and fixtures inserted as the database owner. */

const TEMPLATE_DB = "amici_template";
const conn = () => ({ host: "localhost", port: inject("pgPort"), user: "postgres", password: "postgres" });

export type Db = { pool: Pool; drop: () => Promise<void> };

export async function freshDb(): Promise<Db> {
  const name = `t_${randomUUID().replaceAll("-", "")}`;
  const admin = new Pool({ ...conn(), database: "postgres", max: 1 });
  await admin.query(`create database ${name} template ${TEMPLATE_DB}`);
  const pool = new Pool({ ...conn(), database: name, max: 20 });
  // A client still closing when `drop ... with (force)` runs gets 57P01; expected at teardown only.
  pool.on("error", (error: Error & { code?: string }) => {
    if (error.code !== "57P01") throw error;
  });
  return {
    pool,
    drop: async () => {
      await pool.end();
      await admin.query(`drop database ${name} with (force)`);
      await admin.end();
    },
  };
}

// ---------- JWT claims, shaped like the access tokens Supabase Auth issues ----------

/** Pass as `amr` to leave the claim out of the token entirely. */
export const NO_AMR = Symbol("no amr");
export type Amr = unknown;

const phoneUsers = new Set<string>();
const nowSeconds = () => Math.floor(Date.now() / 1000);

/**
 * How the account signs in, as Supabase records it in `amr` (most recent first): customers by phone OTP,
 * everyone else (staff and owner) by email and password.
 */
export const signInAmr = (authUid: string): Amr =>
  [{ method: phoneUsers.has(authUid) ? "otp" : "password", timestamp: nowSeconds() - 60 }];

/** The claims PostgREST puts in request.jwt.claims for this user's access token. */
export function jwtClaims(authUid: string, amr: Amr | typeof NO_AMR = signInAmr(authUid)): Record<string, unknown> {
  const t = nowSeconds();
  return {
    aud: "authenticated",
    sub: authUid,
    role: "authenticated",
    aal: "aal1",
    session_id: randomUUID(),
    is_anonymous: false,
    iat: t,
    exp: t + 3600,
    ...(amr === NO_AMR ? {} : { amr }),
  };
}

/**
 * Runs one statement as an API role, the way Supabase/PostgREST does:
 * SET LOCAL ROLE plus JWT claims, inside a transaction.
 * authUid = null runs as `anon`. `amr` overrides how the session signed in.
 */
export async function asUser<T = Record<string, unknown>>(
  db: Db,
  authUid: string | null,
  sql: string,
  params: unknown[] = [],
  amr?: Amr | typeof NO_AMR,
): Promise<T[]> {
  const client = await db.pool.connect();
  try {
    await client.query("begin");
    await client.query(`set local role ${authUid ? "authenticated" : "anon"}`);
    if (authUid) {
      await client.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify(amr === undefined ? jwtClaims(authUid) : jwtClaims(authUid, amr)),
      ]);
    }
    const result = await client.query(sql, params);
    await client.query("commit");
    return result.rows as T[];
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Opens a transaction as an employee and leaves it open, so a test can run a
 * second call while the first still holds its locks. Call commit() to finish.
 */
export async function openTx(db: Db, authUid: string) {
  const client = await db.pool.connect();
  await client.query("begin");
  await client.query("set local role authenticated");
  await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(jwtClaims(authUid))]);
  return {
    query: (sql: string, params: unknown[] = []) => client.query(sql, params),
    commit: async () => {
      await client.query("commit");
      client.release();
    },
  };
}

/** Resolves to "pending" if the promise has not settled within ms. */
export async function stateAfter(promise: Promise<unknown>, ms: number) {
  return Promise.race([
    promise.then(
      () => "fulfilled",
      () => "rejected",
    ),
    new Promise((resolve) => setTimeout(() => resolve("pending"), ms)),
  ]);
}

/**
 * Waits until n sessions of this database wait for a lock (with blockedBy: a lock held by that backend pid):
 * proof that a call is blocked, where "still pending after a few ms" may only mean it is slow (a loaded machine).
 */
export async function lockWaiters(db: Db, n: number, { timeoutMs = 5000, blockedBy }: { timeoutMs?: number; blockedBy?: number } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { rows } = await db.pool.query(
      `select count(*)::int as n from pg_stat_activity
       where datname = current_database() and wait_event_type = 'Lock' and ($1::int is null or $1 = any(pg_blocking_pids(pid)))`,
      [blockedBy ?? null],
    );
    if (rows[0].n >= n) return;
    if (Date.now() > deadline) throw new Error(`expected ${n} session(s) waiting for a lock, saw ${rows[0].n}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

// ---------- fixtures (run as the database owner, bypassing RLS) ----------

export async function createEmployee(db: Db, role: "admin" | "staff" = "staff", status = "active") {
  const authUid = randomUUID();
  await db.pool.query("insert into auth.users (id, email) values ($1, $2)", [authUid, `${authUid}@test.local`]);
  const { rows } = await db.pool.query(
    "insert into public.employees (auth_user_id, display_name, role, status) values ($1, $2, $3, $4) returning id",
    [authUid, `Test ${role}`, role, status],
  );
  return { authUid, employeeId: rows[0].id as string };
}

export type ProgramOptions = {
  stamp_threshold?: number;
  min_receipt_amount?: number | null;
  stamp_inactivity_expiry_days?: number | null;
  min_minutes_between_stamps?: number | null;
  double_stamp_schedule?: unknown[];
  required_stamps?: number;
};

/** Creates an approved, active program with one active reward. */
export async function createActiveProgram(db: Db, opts: ProgramOptions = {}) {
  const owner = await createEmployee(db, "admin");
  const { rows: p } = await db.pool.query(
    `insert into public.loyalty_programs
       (name, stamp_threshold, min_receipt_amount, stamp_inactivity_expiry_days, min_minutes_between_stamps, double_stamp_schedule)
     values ('Test program', $1, $2, $3, $4, $5) returning id`,
    [
      opts.stamp_threshold ?? 5,
      opts.min_receipt_amount ?? null,
      opts.stamp_inactivity_expiry_days ?? null,
      opts.min_minutes_between_stamps ?? null,
      JSON.stringify(opts.double_stamp_schedule ?? []),
    ],
  );
  const programId = p[0].id as string;
  const rewardId = await createReward(db, programId, { required_stamps: opts.required_stamps ?? 3 });
  await db.pool.query(
    "update public.loyalty_programs set status = 'active', approved_by = $2, approved_at = now() where id = $1",
    [programId, owner.employeeId],
  );
  return { programId, rewardId, owner };
}

export async function createReward(
  db: Db,
  programId: string,
  opts: { required_stamps?: number; is_active?: boolean; valid_from?: string | null; valid_until?: string | null } = {},
) {
  const { rows } = await db.pool.query(
    `insert into public.rewards (program_id, name, description, required_stamps, is_active, valid_from, valid_until)
     values ($1, 'Test reward', 'For tests', $2, $3, $4, $5) returning id`,
    [programId, opts.required_stamps ?? 3, opts.is_active ?? true, opts.valid_from ?? null, opts.valid_until ?? null],
  );
  return rows[0].id as string;
}

let phoneCounter = 0;
export async function createCard(db: Db, cardStatus = "active", customerStatus = "active") {
  phoneCounter += 1;
  const phone = `+4072${String(phoneCounter).padStart(7, "0")}`;
  const { rows: c } = await db.pool.query(
    "insert into public.customers (full_name, phone_e164, status) values ('Test Customer', $1, $2) returning id",
    [phone, customerStatus],
  );
  const { rows: k } = await db.pool.query(
    "insert into public.loyalty_cards (customer_id, status) values ($1, $2) returning id, qr_token",
    [c[0].id, cardStatus],
  );
  return { customerId: c[0].id as string, cardId: k[0].id as string, qrToken: k[0].qr_token as string };
}

/**
 * Inserts a ledger row directly (owner only), e.g. to backdate history. source (migration 1300) is sent only
 * when given; a stamp written without it is recorded with source 'unknown'.
 */
export async function insertTx(
  db: Db,
  cardId: string,
  programId: string,
  type: string,
  delta: number,
  createdAt = new Date(),
  source?: "qr" | "phone" | "unknown",
) {
  const { rows } = await db.pool.query(
    source === undefined
      ? `insert into public.stamp_transactions (card_id, program_id, type, delta, idempotency_key, created_at)
         values ($1, $2, $3, $4, $5, $6) returning id`
      : `insert into public.stamp_transactions (card_id, program_id, type, delta, idempotency_key, created_at, source)
         values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [cardId, programId, type, delta, randomUUID(), createdAt, ...(source === undefined ? [] : [source])],
  );
  return rows[0].id as string;
}

// ---------- customers (phone OTP users) ----------

let customerPhoneCounter = 0;

/** A Supabase Auth user that signed in with a phone. verified = phone_confirmed_at is set (OTP passed). */
export async function createPhoneUser(db: Db, opts: { phone?: string | null; verified?: boolean } = {}) {
  customerPhoneCounter += 1;
  const phone = opts.phone === undefined ? `+4074${String(customerPhoneCounter).padStart(7, "0")}` : opts.phone;
  const authUid = randomUUID();
  phoneUsers.add(authUid);
  await db.pool.query("insert into auth.users (id, phone, phone_confirmed_at) values ($1, $2, $3)", [
    authUid,
    phone?.replace(/^\+/, "") ?? null,
    opts.verified === false || phone === null ? null : new Date(),
  ]);
  return { authUid, phone };
}

export type RegisterResult = { customer_id: string; card_id: string; created: boolean; email_saved: boolean };

export async function register(
  db: Db,
  authUid: string,
  opts: { name?: string; email?: string | null; terms?: boolean; marketing?: boolean } = {},
): Promise<RegisterResult> {
  const rows = await asUser<{ r: RegisterResult }>(
    db,
    authUid,
    "select public.register_customer($1, $2, $3, $4, $5, $6, $7) as r",
    [
      opts.name ?? "Client Test",
      opts.email ?? null,
      opts.terms ?? true,
      CONSENT_VERSIONS.program_terms,
      CONSENT_VERSIONS.privacy_notice,
      opts.marketing ?? false,
      CONSENT_VERSIONS.marketing,
    ],
  );
  return rows[0].r;
}

/** A registered customer with an active card (through register_customer, as in production). */
export async function createRegisteredCustomer(db: Db, opts: { marketing?: boolean } = {}) {
  const user = await createPhoneUser(db);
  const result = await register(db, user.authUid, opts);
  const { rows } = await db.pool.query("select qr_token from public.loyalty_cards where id = $1", [result.card_id]);
  return { ...user, customerId: result.customer_id, cardId: result.card_id, qrToken: rows[0].qr_token as string };
}

// ---------- calls to the database API, as a signed-in employee ----------

export type AwardResult = { transaction_id: string; stamps_awarded: number; balance: number; duplicate: boolean };
export type RedeemResult = { redemption_id: string; redemption_reference: string; balance: number; duplicate: boolean };
export type ReverseResult = { transaction_id: string; balance: number; duplicate: boolean };

export async function award(
  db: Db,
  authUid: string,
  qrToken: string,
  opts: { key?: string; receipt?: number | null; visit?: string | null } = {},
): Promise<AwardResult> {
  const rows = await asUser<{ r: AwardResult }>(db, authUid, "select public.award_stamp($1, $2, $3, $4) as r", [
    qrToken,
    opts.key ?? randomUUID(),
    opts.receipt ?? null,
    opts.visit ?? null,
  ]);
  return rows[0].r;
}

export async function redeem(db: Db, authUid: string, qrToken: string, rewardId: string, key = randomUUID()) {
  const rows = await asUser<{ r: RedeemResult }>(db, authUid, "select public.redeem_reward($1, $2, $3) as r", [
    qrToken,
    rewardId,
    key,
  ]);
  return rows[0].r;
}

export async function reverse(db: Db, authUid: string, transactionId: string, reason: string | null, key = randomUUID()) {
  const rows = await asUser<{ r: ReverseResult }>(
    db,
    authUid,
    "select public.reverse_stamp_transaction($1, $2, $3) as r",
    [transactionId, reason, key],
  );
  return rows[0].r;
}

export async function balance(db: Db, cardId: string): Promise<number> {
  const { rows } = await db.pool.query("select public.calculate_stamp_balance($1) as b", [cardId]);
  return rows[0].b as number;
}

export async function count(db: Db, sql: string, params: unknown[] = []): Promise<number> {
  const { rows } = await db.pool.query(`select count(*)::int as n from (${sql}) q`, params);
  return rows[0].n as number;
}
