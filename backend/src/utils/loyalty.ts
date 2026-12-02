/**
 * Loyalty discount engine.
 *
 * One code is issued per delivered order. Its value steps down over time:
 *   0-30 days after delivery  -> tier 1 (10% of the order's final paid amount, rounded to nearest 5)
 *   31-60 days                -> tier 2 (2/3 of the 10%, rounded to nearest 5)
 *   61-90 days                -> tier 3 (1/3 of the 10%, rounded to nearest 5)
 *   after 90 days             -> expired
 * The code can be redeemed once, by anyone (it can be shared with a friend).
 *
 * Codes issued before the tiered system existed have NULL tier columns and keep behaving
 * as a flat-value code until their own expires_at ("legacy" codes).
 */

export const FLAT_DELIVERY_FEE = 200;
export const LOYALTY_RATE = 0.1;
export const TIER_END_DAYS = [30, 60, 90] as const;
export const REMINDER_LEAD_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

export type Queryable = { query: (text: string, params?: any[]) => Promise<any> };

export type LoyaltyCodeRow = {
  id: string;
  order_id: string;
  customer_phone: string;
  code: string;
  discount_amount: number;
  expires_at: string | Date;
  used_at: string | Date | null;
  used_on_order_id: string | null;
  amount_tier_1: number | null;
  amount_tier_2: number | null;
  amount_tier_3: number | null;
  valid_from: string | Date | null;
  used_by_phone: string | null;
};

export type TierStep = { amount: number; until: Date };

export const addDays = (d: Date, days: number): Date => new Date(d.getTime() + days * DAY_MS);

const COLOMBO_OFFSET_MS = 5.5 * 60 * 60 * 1000; // Asia/Colombo is a fixed UTC+05:30 (no DST)

/** 23:59:59.999 (Colombo time) on the Colombo calendar day that `d` falls on. */
export function endOfColomboDay(d: Date): Date {
  const local = d.getTime() + COLOMBO_OFFSET_MS;
  const dayStartLocal = Math.floor(local / DAY_MS) * DAY_MS;
  return new Date(dayStartLocal + DAY_MS - 1 - COLOMBO_OFFSET_MS);
}

/** Colombo calendar date (YYYY-MM-DD) of an instant. */
export const colomboDay = (d: Date): string => new Date(d.getTime() + COLOMBO_OFFSET_MS).toISOString().slice(0, 10);

export const roundToNearest5 = (n: number): number => Math.round(n / 5) * 5;

/** Final amount the customer pays for the order (including delivery and after discounts). */
export const loyaltyBaseForOrder = (order: { final_amount: number }): number =>
  Math.max(0, Number(order.final_amount || 0));

/** [tier1, tier2, tier3] - each rounded independently from the un-rounded 10% reward. */
export function computeTierAmounts(base: number): [number, number, number] {
  const reward = base * LOYALTY_RATE;
  return [roundToNearest5(reward), roundToNearest5((reward * 2) / 3), roundToNearest5(reward / 3)];
}

export const isTiered = (row: LoyaltyCodeRow): boolean =>
  row.amount_tier_1 !== null && row.amount_tier_1 !== undefined && !!row.valid_from;

/** The schedule of value steps for a tiered code. Empty for legacy codes. */
export function getTierSchedule(row: LoyaltyCodeRow): TierStep[] {
  if (!isTiered(row)) return [];
  const start = new Date(row.valid_from as string | Date);
  const amounts = [row.amount_tier_1 as number, row.amount_tier_2 ?? 0, row.amount_tier_3 ?? 0];
  // Each step lasts until the END of the Colombo calendar day that is N days after delivery, so the
  // date printed in the customer's message ("Order by 1 Jan") is honoured all the way to midnight.
  return TIER_END_DAYS.map((days, i) => ({ amount: amounts[i], until: endOfColomboDay(addDays(start, days)) }));
}

/** What the code is worth right now (0 if redeemed / expired). */
export function getCurrentAmount(row: LoyaltyCodeRow, now: Date = new Date()): number {
  if (row.used_at) return 0;
  if (now.getTime() > new Date(row.expires_at).getTime()) return 0;
  if (!isTiered(row)) return row.discount_amount;
  const step = getTierSchedule(row).find((s) => now.getTime() <= s.until.getTime());
  return step ? step.amount : 0;
}

export const formatColomboDate = (d: Date): string =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Colombo",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);

// ---------------------------------------------------------------------------------------
// Message templates
// ---------------------------------------------------------------------------------------

export function buildInitialMessage(name: string, orderNumber: string, row: LoyaltyCodeRow): string {
  const schedule = getTierSchedule(row).filter((s) => s.amount > 0);
  const lines = schedule.map((s) => `- Order by ${formatColomboDate(s.until)}: Rs ${s.amount} off`);
  return (
    `Hi ${name}! Thank you for your Kurkees order ${orderNumber}. ` +
    `Here is your loyalty discount code: ${row.code}.\n\n` +
    `${lines.join("\n")}\n\n` +
    `It is applied automatically when you order with this number, or you can share the code with a friend. ` +
    `It can be used once only.`
  );
}

export type ScheduledMessage = { sendBy: Date; text: string };

/** Reminders go out 3 days before each step-down (and before final expiry). */
export function buildReminders(name: string, row: LoyaltyCodeRow): ScheduledMessage[] {
  if (!isTiered(row)) {
    const expires = new Date(row.expires_at);
    return [
      {
        sendBy: addDays(expires, -REMINDER_LEAD_DAYS),
        text: `Hi ${name}! Just a reminder that your Rs ${row.discount_amount} discount code (${row.code}) expires in 3 days!`,
      },
    ];
  }

  const schedule = getTierSchedule(row);
  const start = new Date(row.valid_from as string | Date);
  const out: ScheduledMessage[] = [];
  schedule.forEach((step, i) => {
    if (step.amount <= 0) return;
    const next = schedule[i + 1];
    const when = formatColomboDate(step.until);
    const text =
      next && next.amount > 0
        ? `Hi ${name}! Your Kurkees loyalty code ${row.code} is worth Rs ${step.amount} until ${when}. ` +
          `After that it drops to Rs ${next.amount}. Order before then to get the full Rs ${step.amount} off!`
        : `Hi ${name}! Your Kurkees loyalty code ${row.code} (Rs ${step.amount} off) expires on ${when}. ` +
          `Use it before then!`;
    // 3 days before the cutoff date, at the same time of day the order was delivered (not at midnight)
    out.push({ sendBy: addDays(start, TIER_END_DAYS[i] - REMINDER_LEAD_DAYS), text });
  });
  return out;
}

export async function queueReminders(
  db: Queryable,
  row: LoyaltyCodeRow,
  ownerName: string,
  onlyFuture: boolean
): Promise<void> {
  const now = new Date();
  for (const r of buildReminders(ownerName, row)) {
    if (onlyFuture && r.sendBy.getTime() <= now.getTime()) continue;
    await db.query(
      `INSERT INTO message_queue (to_phone, to_name, message_text, type, reference_id, send_by)
       VALUES ($1, $2, $3, 'loyalty_reminder', $4, $5)`,
      [row.customer_phone, ownerName, r.text, row.order_id, r.sendBy]
    );
  }
}

// ---------------------------------------------------------------------------------------
// Lookup / redemption
// ---------------------------------------------------------------------------------------

export type LoyaltyPick = { row: LoyaltyCodeRow; amount: number; auto: boolean };

/**
 * Finds the loyalty code a customer should get on an order.
 *  - manualCode given: that exact code (anyone may use it; throws a readable Error if unusable).
 *  - otherwise: the customer's own best currently-valid code (auto-apply), or null.
 */
export async function resolveLoyaltyCandidate(
  db: Queryable,
  opts: { phone: string; manualCode?: string; forUpdate?: boolean }
): Promise<LoyaltyPick | null> {
  const lock = opts.forUpdate ? " FOR UPDATE" : "";
  const now = new Date();

  if (opts.manualCode) {
    const code = opts.manualCode.trim().toUpperCase();
    const res = await db.query(`SELECT * FROM loyalty_codes WHERE code = $1${lock}`, [code]);
    const row: LoyaltyCodeRow | undefined = res.rows[0];

    if (!row) throw new Error("Invalid discount code. This code does not exist in our database.");
    if (row.used_at) throw new Error("This loyalty code has already been redeemed on a prior order.");
    if (now.getTime() > new Date(row.expires_at).getTime()) {
      throw new Error("This loyalty code has expired and is no longer valid.");
    }
    const amount = getCurrentAmount(row, now);
    if (amount <= 0) throw new Error("This loyalty code no longer carries a discount value.");
    return { row, amount, auto: false };
  }

  const res = await db.query(
    `SELECT * FROM loyalty_codes
      WHERE customer_phone = $1 AND used_at IS NULL AND expires_at > now()
      ORDER BY expires_at ASC${lock}`,
    [opts.phone]
  );
  let best: LoyaltyPick | null = null;
  for (const row of res.rows as LoyaltyCodeRow[]) {
    const amount = getCurrentAmount(row, now);
    if (amount > 0 && (!best || amount > best.amount)) best = { row, amount, auto: true };
  }
  return best;
}

/** Marks a code redeemed (once only) and drops its still-unsent reminders. */
export async function redeemLoyaltyCode(
  db: Queryable,
  row: LoyaltyCodeRow,
  orderId: string,
  redeemerPhone: string
): Promise<void> {
  const res = await db.query(
    `UPDATE loyalty_codes
        SET used_at = now(), used_on_order_id = $1, used_by_phone = $2
      WHERE id = $3 AND used_at IS NULL`,
    [orderId, redeemerPhone, row.id]
  );
  if (res.rowCount === 0) throw new Error("This loyalty code has already been redeemed on a prior order.");

  await db.query(
    `DELETE FROM message_queue
      WHERE type = 'loyalty_reminder' AND reference_id = $1 AND sent_at IS NULL`,
    [row.order_id]
  );
}

/** Undo a redemption (order cancelled) and re-queue reminders that are still in the future. */
export async function releaseLoyaltyCode(db: Queryable, orderId: string): Promise<void> {
  const res = await db.query(
    `UPDATE loyalty_codes
        SET used_at = NULL, used_on_order_id = NULL, used_by_phone = NULL
      WHERE used_on_order_id = $1
      RETURNING *`,
    [orderId]
  );

  for (const row of res.rows as LoyaltyCodeRow[]) {
    if (new Date(row.expires_at).getTime() <= Date.now()) continue;
    const owner = await db.query(`SELECT name FROM customers WHERE phone = $1`, [row.customer_phone]);
    if (owner.rows.length === 0) continue;
    // Safety: never duplicate reminders that are still waiting in the queue.
    await db.query(
      `DELETE FROM message_queue
        WHERE type = 'loyalty_reminder' AND reference_id = $1 AND sent_at IS NULL`,
      [row.order_id]
    );
    await queueReminders(db, row, owner.rows[0].name, true);
  }
}