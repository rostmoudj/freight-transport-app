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
  /**
   * amount for a whole line: «كليماتيزور 12» × the count, or several items
   * «2 كرطونة + 1 موطو» (a leading number is the count of that item; the count column can also be «4+9»)
   */
  suggest(details: string, qtyText: string, clientId: string | null): { amount: number; from: "client" | "general" } | null {
    const segs = splitItems(details);
    if (!segs.length) return null;
    const counts = (qtyText ?? "").split("+").map((x) => countOf(x));
    let sum = 0, allClient = true;
    for (const [k, sg] of segs.entries()) {
      const f = this.find(sg.name, clientId);
      if (!f) return null;
      const n = sg.count ?? (segs.length === 1 ? counts.reduce<number>((a, b) => a + (b ?? 0), 0) || 1 : counts.length === segs.length ? counts[k] ?? 1 : 1);
      sum += f.unit * n;
      if (f.from !== "client") allClient = false;
    }
    return { amount: Math.round(sum * 100) / 100, from: allClient ? "client" : "general" };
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

const countOf = (t: string) => { const m = (t ?? "").replace(",", ".").match(/\d+(\.\d+)?/); return m ? Number(m[0]) : null; };
/** «2 كرطونة + 1 موطو» → [{count 2, كرطونة}, {count 1, موطو}] ; the number after a name («كليماتيزور 12») belongs to the name */
export function splitItems(details: string): { count: number | null; name: string }[] {
  return (details ?? "").split("+").map((x) => x.trim()).filter(Boolean).map((x) => {
    const m = x.match(/^(\d+(?:[.,]\d+)?)\s+(.+)$/);
    return m ? { count: Number(m[1].replace(",", ".")), name: m[2] } : { count: null, name: x };
  });
}
