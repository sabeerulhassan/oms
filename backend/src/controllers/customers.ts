import { Request, Response } from "express";
import { pool, query } from "../config/database";
import { getCurrentAmount, getTierSchedule } from "../utils/loyalty";
import { normalizePhone } from "../utils/phone";

// POST /customers
export const createCustomer = async (req: Request, res: Response) => {
  try {
    const { phone, name, address, city } = req.body; // <-- Added city

    if (!name || name.length > 100) {
      return res.status(400).json({ error: "Valid name is required (max 100 chars)" });
    }

    const normalizedPhone = normalizePhone(phone);

    const result = await query(
      `INSERT INTO customers (phone, name, address, city) VALUES ($1, $2, $3, $4) RETURNING *`,
      [normalizedPhone, name, address || null, city || null] // <-- Added city parameter
    );

    return res.status(201).json(result.rows[0]);
  } catch (error: any) {
    // Handle Postgres Unique Violation
    if (error.code === "23505") {
      return res.status(409).json({ error: "CUSTOMER_EXISTS" });
    }
    if (error.message.includes("Invalid phone number format")) {
      return res.status(400).json({ error: error.message });
    }
    console.error(error);
    return res.status(500).json({ error: "Internal Server Error" });
  }
};

// GET /customers
export const getCustomers = async (req: Request, res: Response) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 50;
    const search = req.query.search ? (req.query.search as string) : "";
    const offset = (page - 1) * limit;

    let dataQuery = `SELECT * FROM customers`;
    let countQuery = `SELECT count(*) FROM customers`;
    const queryParams: any[] = [];
    const countParams: any[] = [];

    // Apply search filter if provided
    if (search) {
      const searchStr = `%${search}%`;
      const searchClause = ` WHERE name ILIKE $1 OR phone ILIKE $1`;
      dataQuery += searchClause;
      countQuery += searchClause;
      queryParams.push(searchStr);
      countParams.push(searchStr);
    }

    // Add Ordering, Limit, and Offset
    dataQuery += ` ORDER BY created_at DESC LIMIT $${queryParams.length + 1} OFFSET $${queryParams.length + 2}`;
    queryParams.push(limit, offset);

    // Execute queries in parallel
    const [dataResult, countResult] = await Promise.all([
      query(dataQuery, queryParams),
      query(countQuery, countParams),
    ]);

    const total = parseInt(countResult.rows[0].count);

    return res.status(200).json({
      data: dataResult.rows,
      meta: {
        total,
        page,
        limit,
      },
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Internal Server Error" });
  }
};

// GET /customers/:phone
export const getCustomerByPhone = async (req: Request, res: Response) => {
  try {
    const normalizedPhone = normalizePhone(req.params.phone as string);

    // Fetch customer profile
    const customerResult = await query(`SELECT * FROM customers WHERE phone = $1`, [normalizedPhone]);
    
    if (customerResult.rows.length === 0) {
      return res.status(404).json({ error: "Customer not found" });
    }
    const customer = customerResult.rows[0];

    // Fetch nested relations in parallel
    const [ordersResult, loyaltyResult, referralsResult] = await Promise.all([
      query(
        `SELECT o.*,
           CASE WHEN o.status = 'cancelled' THEN NULL ELSE (
             SELECT count(*)::int FROM orders o2
             WHERE o2.customer_phone = o.customer_phone
               AND o2.status <> 'cancelled'
               AND (o2.created_at, o2.id) <= (o.created_at, o.id)
           ) END AS customer_order_seq
         FROM orders o WHERE o.customer_phone = $1 ORDER BY o.created_at DESC`,
        [normalizedPhone]
      ),
      query(`SELECT * FROM loyalty_codes WHERE customer_phone = $1 ORDER BY created_at DESC`, [normalizedPhone]),
      query(`SELECT * FROM referrals WHERE referrer_phone = $1 ORDER BY created_at DESC`, [normalizedPhone]),
    ]);

    // Attach nested data
    customer.orders = ordersResult.rows;
    const now = new Date();
    customer.loyalty_codes = loyaltyResult.rows.map((row: any) => ({
      ...row,
      current_amount: getCurrentAmount(row, now),
      tiers: getTierSchedule(row).map((s) => ({ amount: s.amount, until: s.until.toISOString() })),
    }));
    customer.referrals_given = referralsResult.rows;

    return res.status(200).json(customer);
  } catch (error: any) {
    if (error.message.includes("Invalid phone number format")) {
      return res.status(400).json({ error: error.message });
    }
    console.error(error);
    return res.status(500).json({ error: "Internal Server Error" });
  }
};

// PATCH /customers/:phone
// Any of name / phone / address / city / opted_in may be sent. A field that is omitted is left
// alone; address and city may be cleared by sending null or "". Changing the phone number moves
// the customer's orders, loyalty codes, referrals and unsent messages over to the new number.
export const updateCustomer = async (req: Request, res: Response) => {
  const client = await pool.connect();
  try {
    const oldPhone = normalizePhone(req.params.phone as string);
    const { name, opted_in, address, city, phone } = req.body;

    let nextName: string | undefined;
    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim() || name.trim().length > 100) {
        return res.status(400).json({ error: "Valid name is required (max 100 chars)" });
      }
      nextName = name.trim();
    }

    const cleanText = (v: any): string | null | undefined => {
      if (v === undefined) return undefined;
      if (v === null) return null;
      const t = String(v).trim();
      return t === "" ? null : t;
    };
    const nextAddress = cleanText(address);
    const nextCity = cleanText(city);
    const newPhone = phone !== undefined && phone !== null && phone !== "" ? normalizePhone(phone) : oldPhone;

    await client.query("BEGIN");

    const existingRes = await client.query(`SELECT * FROM customers WHERE phone = $1 FOR UPDATE`, [oldPhone]);
    if (existingRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Customer not found" });
    }
    const existing = existingRes.rows[0];

    const merged = {
      name: nextName !== undefined ? nextName : existing.name,
      address: nextAddress !== undefined ? nextAddress : existing.address,
      city: nextCity !== undefined ? nextCity : existing.city,
      opted_in: opted_in !== undefined && opted_in !== null ? Boolean(opted_in) : existing.opted_in,
    };

    let result;
    if (newPhone === oldPhone) {
      result = await client.query(
        `UPDATE customers SET name = $1, address = $2, city = $3, opted_in = $4 WHERE phone = $5 RETURNING *`,
        [merged.name, merged.address, merged.city, merged.opted_in, oldPhone]
      );
    } else {
      const clash = await client.query(`SELECT 1 FROM customers WHERE phone = $1`, [newPhone]);
      if (clash.rows.length > 0) {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: "Another customer already uses this phone number." });
      }

      // phone is the primary key other tables point at: create the new row, repoint, drop the old one.
      result = await client.query(
        `INSERT INTO customers (phone, name, address, city, opted_in, created_at)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [newPhone, merged.name, merged.address, merged.city, merged.opted_in, existing.created_at]
      );
      await client.query(`UPDATE orders SET customer_phone = $1 WHERE customer_phone = $2`, [newPhone, oldPhone]);
      await client.query(`UPDATE loyalty_codes SET customer_phone = $1 WHERE customer_phone = $2`, [newPhone, oldPhone]);
      await client.query(`UPDATE loyalty_codes SET used_by_phone = $1 WHERE used_by_phone = $2`, [newPhone, oldPhone]);
      await client.query(`UPDATE referrals SET referrer_phone = $1 WHERE referrer_phone = $2`, [newPhone, oldPhone]);
      await client.query(`UPDATE referrals SET referee_phone = $1 WHERE referee_phone = $2`, [newPhone, oldPhone]);
      // Only messages not yet sent follow the new number; sent history stays as it was.
      await client.query(
        `UPDATE message_queue
            SET to_phone = $1::text, message_text = REPLACE(message_text, $2::text, $1::text)
          WHERE to_phone = $2::text AND sent_at IS NULL`,
        [newPhone, oldPhone]
      );
      await client.query(`UPDATE message_queue SET to_name = $1 WHERE to_phone = $2 AND sent_at IS NULL`, [merged.name, newPhone]);
      await client.query(`DELETE FROM customers WHERE phone = $1`, [oldPhone]);
    }

    // A renamed customer: keep their still-unsent messages addressed to the right name.
    if (merged.name !== existing.name) {
      await client.query(`UPDATE message_queue SET to_name = $1 WHERE to_phone = $2 AND sent_at IS NULL`, [merged.name, newPhone]);
    }

    await client.query("COMMIT");
    return res.status(200).json(result.rows[0]);
  } catch (error: any) {
    await client.query("ROLLBACK").catch(() => {});
    if (error.message && error.message.includes("Invalid phone number format")) {
      return res.status(400).json({ error: error.message });
    }
    if (error.code === "23505") {
      return res.status(409).json({ error: "Another customer already uses this phone number." });
    }
    console.error(error);
    return res.status(500).json({ error: "Internal Server Error" });
  } finally {
    client.release();
  }
};
