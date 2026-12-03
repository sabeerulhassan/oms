/** 1 -> "1st", 2 -> "2nd", 3 -> "3rd", 4 -> "4th", 11 -> "11th", 21 -> "21st" ... */
export function ordinal(n: number): string {
    const mod100 = n % 100;
    if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
    switch (n % 10) {
      case 1: return `${n}st`;
      case 2: return `${n}nd`;
      case 3: return `${n}rd`;
      default: return `${n}th`;
    }
  }
  
  export const ORDER_SEQ_SQL = `
    CASE WHEN o.status = 'cancelled' THEN NULL ELSE (
      SELECT count(*)::int FROM orders o2
      WHERE o2.customer_phone = o.customer_phone
        AND o2.status <> 'cancelled'
        AND (o2.created_at, o2.id) <= (o.created_at, o.id)
    ) END AS customer_order_seq
  `;
  
  export function formatOrderWithSeq<
    T extends { summary?: string | null; customer_order_seq?: number | null }
  >(order: T): T {
    const seq = order.customer_order_seq;
    if (!seq) return order;
    const suffix = `${ordinal(seq)} order`;
    const base = (order.summary || "").trim();
    return {
      ...order,
      summary: base ? `${base} - ${suffix}` : suffix,
    };
  }