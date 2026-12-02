import { PoolClient } from "pg";
import { generateLoyaltyCode } from "../utils/codeGenerator";
import {
  addDays,
  endOfColomboDay,
  buildInitialMessage,
  computeTierAmounts,
  loyaltyBaseForOrder,
  LoyaltyCodeRow,
  queueReminders,
  TIER_END_DAYS,
} from "../utils/loyalty";

/**
 * Runs when an order is marked as delivered (i.e. delivered and paid).
 *
 * Loyalty: issues ONE code worth 10% of the order's product value for the next order.
 * The value steps down 100% -> 2/3 -> 1/3 at 30 / 60 / 90 days after delivery
 * (each rounded to the nearest 5), then the code expires.
 * Messages queued: an initial message now, plus a reminder 3 days before each step-down/expiry.
 */
export async function runDeliveryTrigger(client: PoolClient, orderId: string): Promise<void> {
  // 1. Fetch Order and Customer Data
  const orderRes = await client.query(`SELECT * FROM orders WHERE id = $1`, [orderId]);
  if (orderRes.rows.length === 0) throw new Error("Order not found for delivery trigger");
  const order = orderRes.rows[0];

  const customerRes = await client.query(`SELECT name FROM customers WHERE phone = $1`, [order.customer_phone]);
  const customerName = customerRes.rows[0].name;

  const deliveredAt = new Date();

  // 2. Loyalty code (skip if this order already produced one, so re-running can't duplicate it)
  const alreadyIssued = await client.query(`SELECT 1 FROM loyalty_codes WHERE order_id = $1 LIMIT 1`, [orderId]);
  const [tier1, tier2, tier3] = computeTierAmounts(loyaltyBaseForOrder(order));

  if (alreadyIssued.rows.length === 0 && tier1 > 0) {
    let newCode = "";
    for (let i = 0; i < 5; i++) {
      newCode = generateLoyaltyCode();
      const exists = await client.query(`SELECT 1 FROM loyalty_codes WHERE code = $1`, [newCode]);
      if (exists.rows.length === 0) break;
    }
    if (!newCode) throw new Error("Failed to generate a unique loyalty code");

    const expiresAt = endOfColomboDay(addDays(deliveredAt, TIER_END_DAYS[2]));

    const insertRes = await client.query(
      `INSERT INTO loyalty_codes
         (order_id, customer_phone, code, discount_amount, expires_at,
          amount_tier_1, amount_tier_2, amount_tier_3, valid_from)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [orderId, order.customer_phone, newCode, tier1, expiresAt, tier1, tier2, tier3, deliveredAt]
    );
    const codeRow = insertRes.rows[0] as LoyaltyCodeRow;

    // 3. Initial message right away
    await client.query(
      `INSERT INTO message_queue (to_phone, to_name, message_text, type, reference_id, send_by)
       VALUES ($1, $2, $3, 'loyalty_initial', $4, $5)`,
      [
        order.customer_phone,
        customerName,
        buildInitialMessage(customerName, order.order_number, codeRow),
        orderId,
        deliveredAt,
      ]
    );

    // 4. Reminders 3 days before each value reduction / expiry (day 27, 57, 87)
    await queueReminders(client, codeRow, customerName, false);
  }

  // 5. Complete Pending Referral & Notify Referrer
  const referralCheck = await client.query(
    `UPDATE referrals
     SET status = 'completed', completed_at = now(), completed_order_id = $1
     WHERE referee_phone = $2 AND status = 'pending'
     RETURNING referrer_phone`,
    [orderId, order.customer_phone]
  );

  if (referralCheck.rows.length > 0) {
    const referrerPhone = referralCheck.rows[0].referrer_phone;

    // Fetch Referrer details to build personalized message
    const referrerRes = await client.query(`SELECT name FROM customers WHERE phone = $1`, [referrerPhone]);
    if (referrerRes.rows.length > 0) {
      const referrerName = referrerRes.rows[0].name;

      const notifyMsg = `Hi ${referrerName}! Your friend ${customerName} just completed their first order! We have credited Rs 150 to your account. This discount will apply automatically on your next order!`;

      await client.query(
        `INSERT INTO message_queue (to_phone, to_name, message_text, type, send_by)
         VALUES ($1, $2, $3, 'loyalty_initial', now())`,
        [referrerPhone, referrerName, notifyMsg]
      );
    }
  }

  // 6. Update Order Delivered Timestamp (same instant the loyalty windows start from)
  await client.query(`UPDATE orders SET delivered_at = $2 WHERE id = $1`, [orderId, deliveredAt]);
}
