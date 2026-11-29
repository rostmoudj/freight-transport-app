import { norm } from "./fmt";

/** same spelling rules as item_key() in the database (migration 0013) */
const ALIAS: Record<string, string> = { "كرطن": "كرطونه", "كرتونه": "كرطونه", "سشيت": "سشي", "شكير": "شكره", "شولت": "شوله" };
export function itemKey(s: string | null | undefined): string {
  let k = norm(s ?? "").toLowerCase();
  k = k.replace(/([^ ])ا/g, "$1").replace(/([^ ])ا/g, "$1");
  return ALIAS[k] ?? k;
}

export type PriceRow = { id: number; item_key: string; item_label: string; client_id: string | null; unit_price: number; uses: number; updated_at: string };

/** price memory: per client first, then the general price of the item */
export class PriceBook {
  general = new Map<string, PriceRow>();
  byClient = new Map<string, PriceRow>();
  constructor(rows: PriceRow[] = []) { rows.forEach((r) => this.put(r)); }
  put(r: PriceRow) {
    if (r.client_id) this.byClient.set(`${r.client_id}|${r.item_key}`, r);
    else this.general.set(r.item_key, r);
  }
  /** suggested unit price and where it comes from */
  find(details: string, clientId: string | null): { unit: number; from: "client" | "general" } | null {
    const k = itemKey(details);
    if (!k) return null;
    const c = clientId ? this.byClient.get(`${clientId}|${k}`) : undefined;
    if (c) return { unit: Number(c.unit_price), from: "client" };
    const g = this.general.get(k);
    return g ? { unit: Number(g.unit_price), from: "general" } : null;
  }
  /** what the app just saved becomes the price for next time */
  learn(details: string, clientId: string | null, unit: number) {
    const k = itemKey(details);
    if (!k || !(unit > 0)) return;
    const base = { id: 0, item_key: k, item_label: details.trim(), unit_price: unit, uses: 1, updated_at: new Date().toISOString() };
    if (clientId) this.put({ ...base, client_id: clientId });
    this.put({ ...base, client_id: null });
  }
  /** item names for the «التفاصيل» list, most used first */
  items() {
    return [...this.general.values()].sort((a, b) => b.uses - a.uses);
  }
}
