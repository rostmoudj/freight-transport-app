import { Icon } from "../lib/icons";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { DEPOTS, dmy, int, money, norm, num, phone, phoneField, phoneIn, today } from "../lib/fmt";
import { cachedList, dropList, fetchAll, must, sb } from "../lib/supabase";
import { Card, Empty, ErrorBox, Field, Loading, Modal, Page, Stat, toast, useAsync } from "../lib/ui";
import { FORMATS, printReceipts, printRoadSheet, type ReceiptFormat } from "../lib/print";
import { TripDetail, TripForm } from "./Trips";
import { ClientPicker } from "../lib/ClientPicker";
import { PriceBook, itemKey, type PriceRow } from "../lib/prices";
import { parcelMessage, waLink } from "../lib/wa";
import { Stamp, StampIcon } from "../lib/stamp";
import { tf, tt } from "../lib/i18n";

type Line = {
  id?: string; uid: string; line_no: number; client_id: string | null; client_name: string; phone: string;
  qty_text: string; details: string; amount: string; pay_mode: string; paid_amount: string;
  pay_note: string; delivered: boolean; code?: string | null;
  created_at?: string | null; created_by?: string | null; updated_at?: string | null; updated_by?: string | null;
  /** amount filled from the price memory (replaced again if the item changes) */
  sug?: "client" | "general" | null;
  loaded_at?: string | null; arrived_at?: string | null;
};
let uidSeq = 0;
const blank = (n: number, mode = "origin"): Line => ({
  uid: `n${Date.now().toString(36)}${uidSeq++}`, line_no: n, client_id: null, client_name: "", phone: "", qty_text: "", details: "", amount: "",
  pay_mode: mode, paid_amount: "", pay_note: "", delivered: false,
});
/** stored fraction (0.25) ↔ percent shown to the user (25) */
const pctOf = (r: any) => (r === null || r === undefined || r === "" ? "" : String(Math.round(Number(r) * 10000) / 100));
const rateOf = (p: string) => { if (p === "") return null; const n = num(p); return n > 1 ? n / 100 : n; };
const qtyOf = (t: string) => (t.match(/\d+(\.\d+)?/g) ?? []).reduce((s, x) => s + Number(x), 0) || null;

export default function ManifestEdit() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can, profile, settings } = useAuth();
  /** id of a new trip once it has been saved (the page keeps working without reloading) */
  const [savedId, setSavedId] = useState<string | null>(null);
  const isNew = id === "new" && !savedId;
  const tripId = savedId ?? (id === "new" ? null : id!);
  const tripRef = useRef<string | null>(tripId);
  if (tripId) tripRef.current = tripId;
  const canWrite = id === "new" ? can("manifests.create") || can("manifests.edit") : can("manifests.edit");
  const defMode = settings.manifest_default_pay_mode || "origin";
  const [head, setHeadRaw] = useState<any>({
    number: "", manifest_date: today(), from_depot: profile?.depot_id ?? 1, to_depot: profile?.depot_id === 2 ? 1 : 2,
    vehicle_id: "", driver_id: "", kind: "regular", status: "open", notes: "", carrier_name: "",
    commission_rate: pctOf(settings.manifest_default_commission),
  });
  const [lines, setLinesRaw] = useState<Line[]>([blank(1, defMode)]);
  const [removed, setRemovedRaw] = useState<string[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [clients, setClients] = useState<{ id: string; name: string; phone: string | null; norm_name: string | null; has_account: boolean }[]>([]);
  const [loading, setLoading] = useState(true);
  const book = useRef(new PriceBook());
  const [bookVer, setBookVer] = useState(0);
  // ---- what we know about a client as soon as he is picked: old debt, account, last shipments
  type Brief = { debt: number; debt_lines: number; balance: number | null; last: any[] };
  const [briefs, setBriefs] = useState<Record<string, Brief | "loading">>({});
  const [openBrief, setOpenBrief] = useState<string | null>(null);
  const items = useMemo(() => book.current.items().map((r) => ({ id: r.item_key, name: r.item_label, phone: null, norm_name: r.item_key, has_account: false, price: Number(r.unit_price) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bookVer]);
  const priceOf = useMemo(() => new Map(items.map((x) => [x.id, x.price])), [items]);
  const [err, setErr] = useState<string | null>(null);
  const [printing, setPrinting] = useState<{ kind: "receipts" | "road"; lines?: Line[] } | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "pending" | "saving" | "saved" | "error">("idle");
  /** lines as stored in the database, and which of them carry an app-created account charge */
  const orig = useRef(new Map<string, any>());
  const linked = useRef(new Set<string>());

  // ---- live state for the autosave (always the latest values, whatever render we are in)
  const live = useRef({ head, lines, removed });
  live.current = { head, lines, removed };
  const version = useRef(0);          // bumps on every edit
  const savedVersion = useRef(0);     // version that is in the database
  const saving = useRef(false);
  // ---- undo history
  const history = useRef<{ head: any; lines: Line[]; removed: string[] }[]>([]);
  const lastPush = useRef(0);
  const [undoCount, setUndoCount] = useState(0);
  function remember() {
    const now = Date.now();
    if (now - lastPush.current > 800) {     // a burst of typing is one undo step
      history.current.push({ head: live.current.head, lines: live.current.lines, removed: live.current.removed });
      if (history.current.length > 100) history.current.shift();
      setUndoCount(history.current.length);
    }
    lastPush.current = now;
    version.current++;
    setSaveState("pending");
  }
  const setHead = (h: any) => { remember(); setHeadRaw(h); };
  const setRemoved = (f: (r: string[]) => string[]) => { setRemovedRaw(f); };
  function undo() {
    const snap = history.current.pop();
    setUndoCount(history.current.length);
    if (!snap) return;
    // lines already deleted from the database come back as new lines
    const lines2 = snap.lines.map((l) => (l.id && !orig.current.has(l.id) ? { ...l, id: undefined } : l));
    setHeadRaw(snap.head); setLinesRaw(lines2);
    setRemovedRaw(snap.removed.filter((x) => orig.current.has(x)));
    lastPush.current = 0;
    version.current++;
    setSaveState("pending");
    toast(tt("تم التراجع عن آخر تعديل"));
  }

  async function loadManifest(mid: string) {
    // the trip, its lines and their account links — asked for together
    const [mr, it, lk] = await Promise.all([
      sb.from("manifests").select("*").eq("id", mid).single(),
      fetchAll(() => sb.from("manifest_items").select("*").eq("manifest_id", mid).order("line_no").order("id")),
      fetchAll(() => sb.from("client_ledger").select("manifest_item_id,manifest_items!inner(manifest_id)").eq("manifest_items.manifest_id", mid).order("id")),
    ]);
    const m = must(mr);
    setHeadRaw({ ...m, vehicle_id: m.vehicle_id ?? "", driver_id: m.driver_id ?? "", notes: m.notes ?? "",
      carrier_name: m.carrier_name ?? "", commission_rate: pctOf(m.commission_rate) });
    orig.current = new Map(it.map((x: any) => [x.id, x]));
    linked.current = new Set(lk.map((x: any) => x.manifest_item_id));
    setLinesRaw(it.length ? it.map((x: any) => ({
      ...x, uid: x.id, phone: x.phone ?? "", qty_text: x.qty_text ?? "", details: x.details ?? "",
      amount: String(x.amount ?? ""), paid_amount: String(x.paid_amount ?? ""), pay_note: x.pay_note ?? "",
    })).concat(canWrite ? [blank(it.length + 1, defMode)] : []) : [blank(1, defMode)]);
    setRemovedRaw([]);
  }

  useEffect(() => {
    (async () => {
      try {
        // price memory (kept in this device, refreshed quietly; a failure never blocks the trip)
        const putBook = (rows: any[]) => { book.current = new PriceBook(rows as PriceRow[]); setBookVer((v) => v + 1); };
        cachedList("price_book", putBook).then(putBook).catch(() => {});
        // everything else at the same time
        const [v, d, c] = await Promise.all([
          sb.from("vehicles").select("*").eq("is_active", true).order("code"),
          sb.rpc("staff_list"),
          cachedList("clients", (rows) => setClients(rows as any)),
          id !== "new" ? loadManifest(id!) : Promise.resolve(setHeadRaw((h: any) => ({ ...h, number: "" }))),
        ]);
        setVehicles(must(v)); setDrivers((must(d) as any[]).filter((e) => e.job === "driver" && e.is_active)); setClients(c as any);
      } catch (e) { setErr((e as Error).message); }
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    const want = [...new Set(lines.filter((l) => l.client_id && (!l.id || orig.current.get(l.id)?.client_id !== l.client_id))
      .map((l) => l.client_id!))].filter((c) => !(c in briefs));
    if (!want.length) return;
    setBriefs((b) => ({ ...b, ...Object.fromEntries(want.map((c) => [c, "loading" as const])) }));
    want.forEach((c) => sb.rpc("client_brief", { p_client: c, p_exclude: tripRef.current }).then((r) => {
      if (!r.error) setBriefs((b) => ({ ...b, [c]: r.data as Brief }));
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines]);

  async function nextNumber(from: number) {
    const r = await sb.from("manifests").select("number").eq("from_depot", from).order("number", { ascending: false }).limit(1);
    if (r.error) throw new Error(r.error.message);
    return r.data?.[0] ? r.data[0].number + 1 : 1;
  }
  // new trip: next free number for the chosen direction
  useEffect(() => {
    if (!isNew) return;
    nextNumber(Number(head.from_depot)).then((n) => setHeadRaw((h: any) => ({ ...h, number: n }))).catch(() => {});
    // same truck and driver as the last trip in this direction
    sb.from("manifests").select("vehicle_id,driver_id,kind").eq("from_depot", Number(head.from_depot)).not("created_by", "is", null)
      .order("manifest_date", { ascending: false }).order("created_at", { ascending: false }).limit(1).then((r) => {
        const m = r.data?.[0];
        if (m) setHeadRaw((h: any) => (h.vehicle_id || h.driver_id ? h : { ...h, vehicle_id: m.vehicle_id ?? "", driver_id: m.driver_id ?? "" }));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew, head.from_depot]);

  const byNorm = useMemo(() => {
    const m = new Map<string, (typeof clients)[number]>();
    clients.forEach((c) => m.set(c.norm_name ?? norm(c.name), c));
    return m;
  }, [clients]);

  const [tab, setTab] = useState<"lines" | "driver">("lines");
  const set = (i: number, patch: Partial<Line>) => {
    remember();
    setLinesRaw((ls) => {
      const prev = ls[i];
      // a line already marked paid at the receiving depot keeps being fully paid when its price changes
      if (patch.amount !== undefined && prev.pay_mode === "destination" && num(prev.paid_amount) > 0 && num(prev.paid_amount) >= num(prev.amount))
        patch = { ...patch, paid_amount: patch.amount };
      const next = ls.map((l, k) => (k === i ? { ...l, ...patch } : l));
      if (patch.client_name !== undefined) {
        const c = byNorm.get(norm(patch.client_name));
        next[i].client_id = c?.id ?? null;
        if (c?.phone && !next[i].phone) next[i].phone = c.phone;
        if (c?.has_account && next[i].pay_mode === defMode && !next[i].amount) next[i].pay_mode = "account";
      }
      // price memory: the amount follows the item (and the client) until the user types a price himself
      if (patch.amount !== undefined) next[i].sug = null;
      else if (patch.details !== undefined || patch.qty_text !== undefined || patch.client_name !== undefined) {
        const l = next[i];
        if (!l.amount || l.sug) {
          const f = book.current.suggest(l.details, l.qty_text, l.client_id);
          const amt = f ? String(f.amount) : "";
          if (f || l.sug) {
            const fullyPaidTo = l.pay_mode === "destination" && num(l.paid_amount) > 0 && num(l.paid_amount) >= num(l.amount);
            next[i] = { ...l, amount: amt, sug: f ? f.from : null, ...(fullyPaidTo ? { paid_amount: amt } : {}) };
          }
        }
      }
      if (i === next.length - 1 && (next[i].client_name || next[i].amount)) next.push(blank(next.length + 1, defMode));
      return next;
    });
  };

  const isFilled = (l: Line) => !!(l.client_name.trim() || num(l.amount));
  const filled = lines.filter(isFilled);
  const total = filled.reduce((s, l) => s + num(l.amount), 0);
  const rate = rateOf(String(head.commission_rate ?? ""));
  const commission = head.kind === "public" && rate ? Math.round(total * rate * 100) / 100 : null;
  const lockDays = Number(settings.manifest_lock_days) || 0;
  const locked = !isNew && lockDays > 0 && !can("manifests.edit_locked") &&
    head.manifest_date < new Date(Date.now() - lockDays * 86400000).toISOString().slice(0, 10);

  /** writes the current state to the database; called automatically a moment after the last edit */
  async function save() {
    if (saving.current) return;
    const startVersion = version.current;
    const { head, lines, removed } = live.current;
    const filled = lines.filter(isFilled);
    const rate = rateOf(String(head.commission_rate ?? ""));
    const total = filled.reduce((s, l) => s + num(l.amount), 0);
    const commission = head.kind === "public" && rate ? Math.round(total * rate * 100) / 100 : null;
    // a brand-new trip is created only once it has a number and at least one client
    if (!tripRef.current && (!head.number || !filled.some((l) => l.client_name.trim()))) { setSaveState("pending"); return; }
    saving.current = true;
    setSaveState("saving"); setErr(null);
    try {
      if (!head.number) throw new Error(tt("رقم الرحلة مطلوب"));
      for (const l of filled) {
        if (num(l.amount) < 0) throw new Error(tf("السطر {0}: المبلغ لا يمكن أن يكون سالبًا", l.client_name || ""));
        if (num(l.paid_amount) > num(l.amount) && l.pay_mode !== "origin") throw new Error(tf("السطر {0}: المدفوع أكبر من المبلغ", l.client_name));
        if (settings.client_phone_required && !l.phone.trim() && !l.client_id) throw new Error(tf("رقم هاتف الزبون الجديد «{0}» مطلوب", l.client_name));
      }
      if (rate !== null && (rate < 0 || rate > 1)) throw new Error(tt("نسبة العمولة غير صحيحة"));
      const payload = {
        number: Number(head.number), manifest_date: head.manifest_date, from_depot: Number(head.from_depot), to_depot: Number(head.to_depot),
        vehicle_id: head.vehicle_id || null, driver_id: head.driver_id || null, kind: head.kind, status: head.status,
        notes: head.notes || null, carrier_name: head.carrier_name || null, commission_rate: rate, commission,
      };
      let mid = tripRef.current;
      if (!mid) {
        let r = await sb.from("manifests").insert({ ...payload, created_by: profile?.user_id }).select("id").single();
        if (r.error && /duplicate key|unique/i.test(r.error.message)) {      // someone took this number meanwhile
          payload.number = await nextNumber(payload.from_depot);
          setHeadRaw((h: any) => ({ ...h, number: payload.number }));
          toast(tf("الرقم كان مستعملًا، فأُعطيت الرحلة الرقم {0}", payload.number));
          r = await sb.from("manifests").insert({ ...payload, created_by: profile?.user_id }).select("id").single();
        }
        mid = must(r).id as string;
        tripRef.current = mid;
        setSavedId(mid);
        window.history.replaceState(window.history.state, "", `/manifests/${mid}`);
      } else must(await sb.from("manifests").update(payload).eq("id", mid));

      // create unknown clients (remembered by line so the page learns their id)
      const newClient = new Map<string, string>();
      for (const l of filled.filter((x) => !x.client_id && x.client_name.trim())) {
        const key = norm(l.client_name);
        let c = byNorm.get(key);
        if (!c) {
          c = must(await sb.from("clients").insert({ name: l.client_name.trim(), phone: l.phone || null, norm_name: key }).select("id,name,phone,norm_name,has_account").single()) as any;
          byNorm.set(key, c!);
          setClients((cs) => [...cs, c as any]);
        }
        newClient.set(l.uid, c!.id);
      }
      const cid = (l: Line) => l.client_id ?? newClient.get(l.uid) ?? null;
      if (removed.length) {
        must(await sb.from("manifest_items").delete().in("id", removed));
        removed.forEach((x) => { orig.current.delete(x); linked.current.delete(x); });
      }

      const rows = filled.map((l, k) => {
        const o = l.id ? orig.current.get(l.id) : null;
        const row: any = {
          manifest_id: mid, line_no: k + 1, client_id: cid(l), client_name: l.client_name.trim() || "—",
          phone: l.phone || null, qty_text: l.qty_text || null, qty: qtyOf(l.qty_text), details: l.details || null,
          amount: num(l.amount), pay_mode: l.pay_mode, pay_note: l.pay_note || null, delivered: l.delivered,
          delivered_at: l.delivered ? (o?.delivered_at ?? (l as any).delivered_at ?? new Date().toISOString()) : null,
        };
        // paid_amount is only written when this page changed it — a collection made meanwhile in «الديون» must not be undone
        const paidNew = l.pay_mode === "origin" ? num(l.amount) : num(l.paid_amount);
        if (!o || o.pay_mode !== l.pay_mode || Number(o.paid_amount) !== num(l.paid_amount) || (l.pay_mode === "origin" && Number(o.amount) !== num(l.amount)))
          row.paid_amount = paidNew;
        return { id: l.id, uid: l.uid, row, o };
      });
      const changed = (x: { row: any; o: any }) => !x.o || Object.keys(x.row).some((k) =>
        k !== "manifest_id" && k !== "qty" && String(x.row[k] ?? "") !== String(x.o[k] ?? "") &&
        !(k === "amount" || k === "paid_amount" ? Number(x.row[k]) === Number(x.o[k]) : false) &&
        !(k === "delivered_at" && x.row.delivered && x.o.delivered));
      const existing = rows.filter((x) => x.id && changed(x));
      // move renumbered lines out of the way first, so unique(manifest_id, line_no) never clashes
      const moved = existing.filter((x) => x.o && x.o.line_no !== x.row.line_no);
      for (const [k, x] of moved.entries()) must(await sb.from("manifest_items").update({ line_no: 100000 + k }).eq("id", x.id!));
      for (const x of existing) must(await sb.from("manifest_items").update(x.row).eq("id", x.id!));
      const freshRows = rows.filter((x) => !x.id);
      const fresh = freshRows.map((x) => ({ ...x.row, paid_amount: x.row.paid_amount ?? 0 }));
      let inserted: any[] = [];
      if (fresh.length) inserted = must(await sb.from("manifest_items").insert(fresh).select("*"));
      const idOf = new Map<string, string>(), codeOf = new Map<string, string>();
      inserted.forEach((r: any) => { const f = freshRows.find((x) => x.row.line_no === r.line_no); if (f) { idOf.set(f.uid, r.id); codeOf.set(f.uid, r.code); } });

      // «على الحساب» → client ledger. Imported lines keep their imported account entries untouched.
      const ledgerFix: { id: string; r: any }[] = [];
      for (const x of existing) {
        const o = x.o;
        const relevant = o.pay_mode !== x.row.pay_mode || Number(o.amount) !== x.row.amount || o.client_id !== x.row.client_id ||
          o.line_no !== x.row.line_no || o.details !== x.row.details || o.qty_text !== x.row.qty_text;
        if (!relevant) continue;
        const hasLink = linked.current.has(x.id!);
        if (!hasLink && o.pay_mode === "account") continue;   // imported account line: its entry lives in the imported account sheet
        if (hasLink) { must(await sb.from("client_ledger").delete().eq("manifest_item_id", x.id!)); linked.current.delete(x.id!); }
        ledgerFix.push({ id: x.id!, r: x.row });
      }
      for (const r of inserted) ledgerFix.push({ id: r.id, r });
      const ledger = ledgerFix.filter((x) => x.r && x.r.pay_mode === "account" && x.r.client_id && Number(x.r.amount)).map((x) => ({
        client_id: x.r.client_id, entry_date: payload.manifest_date, kind: "charge", description: x.r.details,
        qty_text: x.r.qty_text, ref: `${payload.number}/${x.r.line_no}`, amount: x.r.amount, manifest_item_id: x.id, depot_id: payload.from_depot,
      }));
      if (ledger.length) { must(await sb.from("client_ledger").insert(ledger)); ledger.forEach((l) => linked.current.add(l.manifest_item_id)); }
      // payments marked «خالص» reach the box of the depot where they were paid
      must(await sb.rpc("sync_manifest_cash", { p_manifest: mid }));

      if (newClient.size) dropList("clients");
      dropList("price_book");
      // the prices just saved are the ones suggested next time
      filled.forEach((l) => { if (num(l.amount) > 0 && l.details.trim() && !l.details.includes("+") && l.pay_mode !== "free") book.current.learn(l.details, cid(l), num(l.amount) / Math.max(qtyOf(l.qty_text) || 1, 1)); });
      setBookVer((v) => v + 1);
      // what is now in the database
      existing.forEach((x) => orig.current.set(x.id!, { ...x.o, ...x.row, id: x.id }));
      inserted.forEach((r: any) => orig.current.set(r.id, r));
      // give the page the new ids without touching anything typed meanwhile
      const byId = new Map(inserted.map((r: any) => [r.id, r]));
      const touched = new Set(existing.map((x) => x.id));
      const nowIso = new Date().toISOString();
      setLinesRaw((ls) => ls.map((l) => {
        const nid = !l.id ? idOf.get(l.uid) : undefined;
        const ncid = !l.client_id ? newClient.get(l.uid) : undefined;
        // who/when: from the server for new lines, «me, now» for the lines just changed
        const ins = nid ? byId.get(nid) : undefined;
        const st = ins ? { created_at: ins.created_at, created_by: ins.created_by }
          : l.id && touched.has(l.id) ? { updated_at: nowIso, updated_by: profile?.user_id ?? null } : null;
        return nid || ncid || st ? { ...l, ...(nid ? { id: nid, code: codeOf.get(l.uid) } : {}), ...(ncid ? { client_id: ncid } : {}), ...(st ?? {}) } : l;
      }));
      setRemovedRaw((r) => r.filter((x) => !removed.includes(x)));
      savedVersion.current = startVersion;
      setSaveState(version.current === startVersion ? "saved" : "pending");
    } catch (e) { setErr((e as Error).message); setSaveState("error"); saving.current = false; return; }
    saving.current = false;
    // edits made while this save was running are saved right after
    if (version.current !== startVersion) window.setTimeout(() => { save(); }, 400);
  }

  // unsaved edits survive a lost connection or a closed page: kept in this device until they reach the server
  const draftKey = () => `ts-draft-${tripRef.current ?? "new"}`;
  const [draft, setDraft] = useState<{ at: number; head: any; lines: Line[]; removed: string[] } | null>(null);
  useEffect(() => {
    try {
      if (saveState === "error" || (saveState === "pending" && !navigator.onLine)) localStorage.setItem(draftKey(), JSON.stringify({ at: Date.now(), ...live.current }));
      else if (saveState === "saved") { localStorage.removeItem(draftKey()); localStorage.removeItem("ts-draft-new"); }
    } catch { /* storage full or blocked */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveState, lines, head]);
  useEffect(() => {
    if (loading) return;
    try { const d = localStorage.getItem(draftKey()); if (d) setDraft(JSON.parse(d)); } catch { /* */ }
    const back = () => { if (version.current !== savedVersion.current) save(); };
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);
  function restoreDraft() {
    if (!draft) return;
    remember();
    setHeadRaw(draft.head);
    setLinesRaw(draft.lines);
    setRemovedRaw((draft.removed ?? []).filter((x) => orig.current.has(x)));
    setDraft(null);
    toast(tt("استُرجعت التعديلات وستُحفظ الآن"));
  }
  function dropDraft() { try { localStorage.removeItem(draftKey()); } catch { /* */ } setDraft(null); }

  // autosave: a moment after the last edit
  useEffect(() => {
    if (loading || saveState !== "pending" || !canWrite || locked) return;
    const t = window.setTimeout(() => { save(); }, 1200);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, head, removed, saveState, loading]);
  // warn before leaving with unsaved edits; Ctrl+Z outside a text box = undo
  useEffect(() => {
    const leave = (e: BeforeUnloadEvent) => { if (version.current !== savedVersion.current) { e.preventDefault(); e.returnValue = ""; } };
    const key = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && tag !== "INPUT" && tag !== "TEXTAREA") { e.preventDefault(); undo(); }
    };
    window.addEventListener("beforeunload", leave); window.addEventListener("keydown", key);
    return () => { window.removeEventListener("beforeunload", leave); window.removeEventListener("keydown", key); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function remove() {
    if (!confirm(tt("حذف الرحلة وجميع طرودها؟ تُحذف معها القيود التي أنشأها التطبيق على حسابات الزبائن."))) return;
    if (!tripId) { nav("/manifests"); return; }
    try { must(await sb.from("manifests").delete().eq("id", tripId)); version.current = savedVersion.current; toast(tt("تم الحذف")); nav("/manifests"); }
    catch (e) { setErr((e as Error).message); }
  }

  if (loading) return <Loading />;
  const ro = !canWrite || locked;
  const fromName = DEPOTS[Number(head.from_depot)] ?? "", toName = DEPOTS[Number(head.to_depot)] ?? "";
  const paidFrom = (l: Line) => l.pay_mode === "origin";
  const paidTo = (l: Line) => l.pay_mode === "destination" && num(l.amount) > 0 && num(l.paid_amount) >= num(l.amount);
  const partTo = (l: Line) => l.pay_mode === "destination" && num(l.paid_amount) > 0 && !paidTo(l);
  const toggleFrom = (i: number) => set(i, paidFrom(lines[i]) ? { pay_mode: "destination", paid_amount: "" } : { pay_mode: "origin", paid_amount: lines[i].amount });
  const toggleTo = (i: number) => set(i, paidTo(lines[i]) ? { pay_mode: "destination", paid_amount: "" } : { pay_mode: "destination", paid_amount: lines[i].amount });
  // the paper sheet always shows Guerrara then Algiers (blue / orange), whatever the direction
  const F = Number(head.from_depot), T = Number(head.to_depot);
  const paidAt = (l: Line, d: number) => (d === F ? paidFrom(l) : paidTo(l));
  const partAt = (l: Line, d: number) => (d === T && partTo(l));
  const toggleAt = (i: number, d: number) => (d === F ? toggleFrom(i) : toggleTo(i));
  const other = (l: Line) => (["unpaid", "unknown", "account", "free"].includes(l.pay_mode) ? (l.pay_mode === "unknown" ? "unpaid" : l.pay_mode) : "");
  const OtherSelect = ({ l, i }: { l: Line; i: number }) => (
    <select className={`pay-other ${other(l) ? "on" : ""}`} aria-label={tt("حالة أخرى للدفع")} value={other(l)} disabled={ro}
      onChange={(e) => set(i, e.target.value ? { pay_mode: e.target.value, paid_amount: "" } : { pay_mode: "destination", paid_amount: "" })}>
      <option value="">{tt("حالة أخرى…")}</option><option value="unpaid">{tt("دين")}</option><option value="account">{tt("على الحساب")}</option><option value="free">{tt("دون مبلغ")}</option>
    </select>);
  const st = {
    clients: filled.length,
    delivered: filled.filter((l) => l.delivered).length,
    inFrom: filled.filter(paidFrom).reduce((a, l) => a + num(l.amount), 0),
    inTo: filled.filter((l) => l.pay_mode === "destination").reduce((a, l) => a + num(l.paid_amount), 0),
    debt: filled.filter((l) => ["unpaid", "unknown", "destination"].includes(l.pay_mode)).reduce((a, l) => a + Math.max(num(l.amount) - num(l.paid_amount), 0), 0),
    account: filled.filter((l) => l.pay_mode === "account").reduce((a, l) => a + num(l.amount), 0),
  };
  const stAt = (d: number) => (d === F ? st.inFrom : st.inTo);
  const truck = vehicles.find((v) => v.id === head.vehicle_id)?.code;
  function openPrint(kind: "receipts" | "road", only?: Line[]) {
    const list = only ?? filled;
    if (list.some((l) => !l.code)) {   // a line typed just now gets its code when it is saved
      toast(tt("لحظة… يجري حفظ الأسطر الجديدة لتحصل على رموزها، ثم أعد الطباعة."));
      save();
      return;
    }
    setPrinting({ kind, lines: only });
  }
  async function doPrint(fmt: ReceiptFormat | "road", list: Line[]) {
    const company = settings.company;
    const deps = [1, 2].map((d) => ({ id: d, name_ar: DEPOTS[d], phone: d === 1 ? company.phone1 || null : company.phone2 || null }));
    const ph = must(await sb.from("depots").select("id,name_ar,phone"));
    const depots = (ph as any[]).length ? (ph as any[]) : deps;
    const driver = drivers.find((d) => d.id === head.driver_id)?.full_name;
    const h = { ...head, truck: head.kind === "public" ? head.carrier_name : truck, driver };
    if (fmt === "road")
      await printRoadSheet(list, h, company, depots, `${window.location.origin}/manifests/${tripId}`, {
        total, inGrr: stAt(1), inAlg: stAt(2), debt: st.debt, account: st.account, delivered: list.filter((l) => l.delivered).length,
      });
    else await printReceipts(list, h, company, depots, fmt);
    setPrinting(null);
  }
  function allDelivered() {
    remember();
    setLinesRaw((ls) => ls.map((l) => (l.client_name.trim() || num(l.amount) ? { ...l, delivered: true } : l)));
    toast(tt("عُلِّمت كل السلع موزَّعة، ويمكنك التراجع"));
  }
  /** usual price shown when the typed one is far from it */
  const usual = (l: Line) => {
    if (l.sug || !num(l.amount)) return null;
    const f = book.current.suggest(l.details, l.qty_text, l.client_id);
    if (!f) return null;
    const exp = f.amount, a = num(l.amount);
    return a > exp * 3 || a < exp / 3 ? exp : null;
  };
  /** everything that is not a box of the line, shown on one tidy row under it (computer and tablet) */
  const Extras = (l: Line, i: number) => {
    const u = usual(l), brief = BriefRow({ l, i }), wa = WaBtn(l);
    const isNew = !!(l.client_name && !l.client_id);
    if (!isNew && !l.code && !l.id && !wa && !l.sug && u === null && !brief) return null;
    return (<>
      {l.id && <StampIcon table="manifest_items" id={l.id} row={l} title={tf("طرد {0}", l.client_name)} />}
      {isNew && <small className="new-client">{tt("زبون جديد")}</small>}
      {l.code && <button type="button" className="parcel-code" title={tt("طباعة وصل هذا الزبون")} onClick={() => openPrint("receipts", [l])}><Icon name="qr" size="sm" /><span className="ltr">{l.code}</span>{Marks(l)}</button>}
      {wa}
      {l.sug && <span className="bchip info"><Icon name="info" size="sm" /> {tt("المبلغ مقترح:")} {l.sug === "client" ? tt("سعر هذا الزبون") : tt("السعر المعتاد")}</span>}
      {u !== null && <span className="bchip warn"><Icon name="alert" size="sm" /> {tt("المبلغ بعيد عن المعتاد")} <span className="ltr">{money(u)}</span></span>}
      {brief}
    </>);
  };
  const AmountBox = ({ l, i, w, bare }: { l: Line; i: number; w?: number; bare?: boolean }) => {
    const u = usual(l);
    return (<>
      <input className={`num amount ${l.sug ? "sug" : ""}`} inputMode="decimal" aria-label={tt("المبلغ")} placeholder={tt("عند التوزيع")} value={l.amount} disabled={ro}
        title={l.sug ? tt("سعر مقترح من ذاكرة الأسعار — يمكنك تغييره") : undefined}
        onChange={(e) => set(i, { amount: e.target.value })} style={w ? { width: w } : undefined} />
      {!bare && l.sug && <small className="sug-hint"><Icon name="info" size="sm" /> {l.sug === "client" ? tt("سعر هذا الزبون") : tt("السعر المعتاد")}</small>}
      {!bare && u !== null && <small className="price-warn"><Icon name="alert" size="sm" /> {tt("المعتاد")} <span className="ltr">{money(u)}</span></small>}
    </>);
  };
  /** chips under the client name: old debt, account balance, his last shipments («عاود») */
  const BriefRow = ({ l, i }: { l: Line; i: number }) => {
    const b = l.client_id ? briefs[l.client_id] : undefined;
    if (!b || b === "loading") return null;
    const last = b.last ?? [];
    const again = (x: any) => { set(i, { details: x.details ?? "", qty_text: x.qty_text ?? "", amount: Number(x.amount) > 0 ? String(Number(x.amount)) : "" }); setOpenBrief(null); };
    if (!b.debt && b.balance === null && !last.length) return null;
    return (
      <div className="brief no-print">
        {b.debt > 0 && <span className="bchip bad" title={tf("{0} سلعة غير مدفوعة في رحلات أخرى", b.debt_lines)}><Icon name="clock" size="sm" /> {tt("دين سابق")} <span className="ltr">{money(b.debt)}</span></span>}
        {b.balance !== null && <span className={`bchip ${Number(b.balance) > 0 ? "warn" : "ok"}`}><Icon name="wallet" size="sm" /> {tt("الحساب")} <span className="ltr">{money(b.balance)}</span></span>}
        {!ro && !l.details && last[0]?.details && <button type="button" className="bchip again" onClick={() => again(last[0])}><Icon name="undo" size="sm" /> {tf("إعادة: {0}", last[0].details)}{Number(last[0].amount) ? <> · <span className="ltr">{money(last[0].amount)}</span></> : null}</button>}
        {last.length > 0 && <button type="button" className="bchip" onClick={() => setOpenBrief(openBrief === l.uid ? null : l.uid)}><Icon name="list" size="sm" /> {tt("آخر الإرساليات")}</button>}
        {openBrief === l.uid && <div className="brief-pop">
          {last.map((x, k) => (
            <div key={k} className="brief-line">
              <div><b>{x.details || "—"}</b>{x.qty_text ? <> · {x.qty_text}</> : null}
                <small>{tt("الرحلة")} <span className="ltr">{x.number}</span> · <span className="ltr">{dmy(x.manifest_date)}</span></small></div>
              <span className="ltr">{Number(x.amount) ? money(x.amount) : "—"}</span>
              {!ro && <button type="button" className="btn sm ghost" onClick={() => again(x)}><Icon name="undo" size="sm" /> {tt("إعادة")}</button>}
            </div>))}
        </div>}
      </div>);
  };
  /** scan marks on the parcel chip */
  const Marks = (l: Line) => (<>
    {l.loaded_at && <span className="mark-ok" title={tf("حُمِّل {0}", dmy(l.loaded_at.slice(0, 10)))}><Icon name="truck" size="sm" /></span>}
    {l.arrived_at && <span className="mark-ok" title={tf("وصل {0}", dmy(l.arrived_at.slice(0, 10)))}><Icon name="pin" size="sm" /></span>}
  </>);
  /** Enter goes to the next box (name → count → item → amount → phone → next line) */
  const enterNext = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Enter" || e.defaultPrevented || e.shiftKey || (e.target as HTMLElement).tagName !== "INPUT") return;
    const root = e.currentTarget, el = e.target as HTMLInputElement;
    const boxes = () => Array.from(root.querySelectorAll<HTMLInputElement>("input:not([disabled]):not([type=checkbox])")).filter((x) => x.offsetParent !== null);
    const k = boxes().indexOf(el);
    if (k < 0) return;
    e.preventDefault();
    requestAnimationFrame(() => { const n = boxes()[k + 1]; if (n) { n.focus(); n.select(); } });
  };
  /** WhatsApp message to the client about this parcel */
  const waOf = (l: Line) => waLink(l.phone, parcelMessage(
    { client: l.client_name, qty: l.qty_text, details: l.details, code: l.code, due: ["destination", "unpaid", "unknown"].includes(l.pay_mode) ? Math.max(num(l.amount) - num(l.paid_amount), 0) : 0 },
    { number: head.number, from: Number(head.from_depot), to: Number(head.to_depot) }, settings.company.name_ar));
  const WaBtn = (l: Line) => { const u = l.client_name && l.phone ? waOf(l) : null; return u ? <a className="parcel-code wa" href={u} target="_blank" rel="noreferrer" title={tt("إرسال رسالة واتساب للزبون")}><Icon name="chat" size="sm" /> {tt("واتساب")}</a> : null; };
  const ItemBox = ({ l, i, big }: { l: Line; i: number; big?: boolean }) => (
    <ClientPicker clients={items} value={l.details} disabled={ro} big={big} ariaLabel={tt("التفاصيل")} placeholder={tt("السلعة")} className="item-input" keyOf={itemKey} segmented
      onChange={(v) => set(i, { details: v })} newText={null}
      sub={(c) => priceOf.get(c.id) ? <small>{tt("آخر سعر للوحدة:")} <span className="ltr">{money(priceOf.get(c.id)!)}</span></small> : null} />);
  const delLine = (i: number, l: Line) => { remember(); if (l.id) setRemoved((r) => [...r, l.id!]); setLinesRaw((ls) => ls.filter((_, k) => k !== i)); };

  return (
    <Page
      title={!tripId ? tt("رحلة جديدة") : tf("الرحلة رقم {0}", head.number)}
      actions={<>
        {tripId && <button className="btn ghost" onClick={() => openPrint("receipts")}><Icon name="print" size="sm" /> {tt("طباعة")}</button>}
        {!isNew && can("manifests.delete") && <button className="btn ghost" onClick={remove}>{tt("حذف")}</button>}
        {!ro && <button className="btn ghost" onClick={undo} disabled={undoCount === 0} title={tt("تراجع (Ctrl+Z)")}><Icon name="undo" size="sm" /> {tt("تراجع")}</button>}
        {!ro && <SaveChip state={saveState} isNew={!tripId} onRetry={save} />}
      </>}
    >
      <div className="trip-head">
        <span className="trip-no ltr">{head.number || "—"}</span>
        <div>
          <b>{tf("من {0} إلى {1}", fromName, toName)}</b>
          <small>{truck ? <>{tt("الشاحنة")} <span className="ltr">{truck}</span> · </> : null}<span className="ltr">{dmy(head.manifest_date)}</span>
            {head.kind === "public" && head.carrier_name ? tf(" · ناقل: {0}", head.carrier_name) : ""}</small>
        </div>
      </div>
      <div className="print-only">
        <h2 style={{ margin: 0 }}>{tt("Trans Speed · نقل البضائع حلوى")}</h2>
        <p>{tt("الرحلة رقم")} <b className="ltr">{head.number}</b> {tf("— {0} — من {1} إلى {2}", dmy(head.manifest_date), fromName, toName)}
          {truck && <> — <span className="ltr">{truck}</span></>}</p>
      </div>
      <ErrorBox msg={err} />
      {draft && !ro && <div className="alert warn no-print draft-bar">
        <span>{tf("توجد تعديلات على هذه الرحلة لم تصل إلى الخادم ({0}).", new Date(draft.at).toLocaleString("fr-DZ", { hour12: false }))}</span>
        <span className="row"><button className="btn sm" onClick={restoreDraft}>{tt("استرجاعها")}</button><button className="btn sm ghost" onClick={dropDraft}>{tt("تجاهلها")}</button></span>
      </div>}
      {locked && <div className="alert warn no-print">{tf("هذه الرحلة مقفلة لأنها أقدم من {0} يومًا. يمكن تعديلها لمن يملك صلاحية «تعديل الرحلات المقفلة».", lockDays)}</div>}

      <div className="trip-stats no-print">
        <Stat label={tt("الزبائن")} value={st.clients} icon="users" tone="violet" />
        <Stat icon="check" label={tt("وُزِّعت")} value={<>{st.delivered} <small className="muted">{tf("من {0}", st.clients)}</small></>} tone={st.delivered === st.clients && st.clients ? "ok" : "warn"} />
        <Stat label={tt("المجموع")} value={money(total)} icon="banknote" />
        <Stat label={tt("مدفوع في القرارة")} value={money(stAt(1))} tone="info" icon="coins" />
        <Stat label={tt("مدفوع في الجزائر")} value={money(stAt(2))} tone="orange" icon="coins" />
        <Stat icon="clock" label={tt("ديون الرحلة")} value={money(st.debt)} tone={st.debt > 0 ? "bad" : "ok"} sub={st.account ? tf("على الحساب: {0}", money(st.account)) : undefined} />
      </div>

      {!isNew && <div className="toolbar no-print"><div className="seg">
        <button className={tab === "lines" ? "on" : ""} onClick={() => setTab("lines")}>{tt("الزبائن والسلع")}</button>
        <button className={tab === "driver" ? "on" : ""} onClick={() => setTab("driver")}>{tt("حساب السائق")}</button>
      </div></div>}

      {tab === "driver" && !isNew ? <DriverTab manifestId={tripId!} head={head} drivers={drivers} /> : (<>
      {!isNew && <div className="trip-stamp no-print"><Stamp row={head} />{tripId && <StampIcon table="manifests" id={tripId} row={head} title={tf("الرحلة {0}", head.number)} />}</div>}
      <details className="card no-print trip-info" open={isNew}>
        <summary>{tt("معلومات الرحلة (الرقم، التاريخ، الاتجاه، الشاحنة، السائق)")}</summary>
        <fieldset disabled={ro} style={{ border: 0, padding: 0, margin: "10px 0 0" }}>
          <div className="form" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
            <Field label={tt("رقم الرحلة")}><input className="num" inputMode="numeric" value={head.number} onChange={(e) => { setHead({ ...head, number: e.target.value.replace(/\D/g, "") }); }} /></Field>
            <Field label={tt("التاريخ")}><input type="date" value={head.manifest_date} onChange={(e) => { setHead({ ...head, manifest_date: e.target.value }); }} /></Field>
            <Field label={tt("الاتجاه")}>
              <select value={`${head.from_depot}-${head.to_depot}`} onChange={(e) => { const [f, t] = e.target.value.split("-"); setHead({ ...head, from_depot: Number(f), to_depot: Number(t) }); }}>
                <option value="1-2">{tt("من القرارة إلى الجزائر")}</option><option value="2-1">{tt("من الجزائر إلى القرارة")}</option>
              </select>
            </Field>
            <Field label={tt("النوع")}>
              <select value={head.kind} onChange={(e) => { setHead({ ...head, kind: e.target.value }); }}>
                <option value="regular">{tt("شاحنة الشركة")}</option><option value="public">{tt("نقل عمومي (ناقل خارجي)")}</option><option value="course">{tt("رحلة خاصة")}</option>
              </select>
            </Field>
            {head.kind === "public" ? (<>
              <Field label={tt("اسم الناقل")}><input value={head.carrier_name} onChange={(e) => { setHead({ ...head, carrier_name: e.target.value }); }} /></Field>
              <Field label={tt("نسبة العمولة بالمئة")} hint={tt("مثال: 25")}><input className="num" inputMode="decimal" value={head.commission_rate} onChange={(e) => { setHead({ ...head, commission_rate: e.target.value }); }} /></Field>
            </>) : (<>
              <Field label={tt("الشاحنة")}>
                <select value={head.vehicle_id} onChange={(e) => { setHead({ ...head, vehicle_id: e.target.value }); }}>
                  <option value="">—</option>{vehicles.map((v) => <option key={v.id} value={v.id}>{v.code}</option>)}
                </select>
              </Field>
              <Field label={tt("السائق")}>
                <select value={head.driver_id} onChange={(e) => { setHead({ ...head, driver_id: e.target.value }); }}>
                  <option value="">—</option>{drivers.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
                </select>
              </Field>
            </>)}
            <Field label={tt("حالة الرحلة")}>
              <select value={head.status} onChange={(e) => { setHead({ ...head, status: e.target.value }); }}>
                <option value="open">{tt("قيد التحضير")}</option><option value="loaded">{tt("محمَّلة")}</option><option value="arrived">{tt("وصلت")}</option><option value="closed">{tt("مغلقة")}</option>
              </select>
            </Field>
            <Field label={tt("ملاحظات")}><input value={head.notes} onChange={(e) => { setHead({ ...head, notes: e.target.value }); }} /></Field>
          </div>
        </fieldset>
      </details>

      {filled.length > 0 && <div className="toolbar no-print sheet-tools">
        <button className="btn ghost sm" onClick={() => openPrint("receipts")}><Icon name="print" size="sm" /> {tt("إيصالات الزبائن")}</button>
        <button className="btn ghost sm" onClick={() => openPrint("road")}><Icon name="route" size="sm" /> {tt("ورقة الطريق")}</button>
        {!ro && st.delivered < st.clients && <button className="btn ghost sm" onClick={allDelivered}><Icon name="check" size="sm" /> {tt("تعليم الكل موزَّعًا")}</button>}
      </div>}

      {/* computer & tablet: the same columns as the paper sheet */}
      <div className="table-wrap lines-table keep sheet" onKeyDown={enterNext}>
        <table>
          <thead>
            <tr><th>{tt("الرقم")}</th><th style={{ minWidth: 180 }}>{tt("الإسم")}</th><th>{tt("العدد")}</th><th style={{ minWidth: 150 }}>{tt("التفاصيل")}</th>
              <th className="c">{tt("الدفع في القرارة")}</th><th className="c">{tt("الدفع في الجزائر")}</th><th className="c">{tt("التوزيع")}</th>
              <th className="num">{tt("المبلغ")}</th><th>{tt("الهاتف")}</th><th className="no-print" /></tr>
          </thead>
          <tbody>
            {lines.map((l, i) => { const extra = Extras(l, i); return (<Fragment key={l.uid}>
              <tr className={extra ? "has-extra" : ""}>
                <td className="num muted">{i + 1}</td>
                <td>
                  <ClientPicker clients={clients} ariaLabel={tf("اسم الزبون، السطر {0}", i + 1)} placeholder={tt("اسم الزبون")} value={l.client_name} disabled={ro} onChange={(v) => set(i, { client_name: v })} />
                </td>
                <td><input aria-label={tt("العدد")} value={l.qty_text} disabled={ro} onChange={(e) => set(i, { qty_text: e.target.value })} style={{ width: 70 }} /></td>
                <td>{ItemBox({ l, i })}</td>
                {[1, 2].map((d) => (
                  <td key={d} className="c">
                    {d === T && other(l) ? <OtherSelect l={l} i={i} /> : <>
                      <button type="button" className={`pay-chip d${d} ${paidAt(l, d) ? "on" : partAt(l, d) ? "part" : ""}`} disabled={ro} onClick={() => toggleAt(i, d)}
                        aria-pressed={paidAt(l, d)} aria-label={tf("مدفوع في {0}", DEPOTS[d])}>{paidAt(l, d) ? tt("مدفوع") : partAt(l, d) ? <span className="ltr">{money(l.paid_amount)}</span> : "—"}</button>
                      {d === T && !paidFrom(l) && !paidTo(l) && !ro && <OtherSelect l={l} i={i} />}
                    </>}
                  </td>))}
                <td className="c"><button type="button" className={`dlv-chip ${l.delivered ? "on" : ""}`} disabled={ro} onClick={() => set(i, { delivered: !l.delivered })}
                  aria-pressed={l.delivered}>{l.delivered ? tt("وُزِّعت") : tt("لم تُوزَّع")}</button></td>
                <td className="amt-cell">{AmountBox({ l, i, w: 110, bare: true })}</td>
                <td><input className="num" inputMode="tel" aria-label={tt("الهاتف")} value={phoneField(l.phone)} disabled={ro} onChange={(e) => set(i, { phone: phoneIn(e.target.value) })} style={{ width: 120 }} /></td>
                <td className="no-print">
                  {!ro && (l.client_name || l.amount) && (
                    <button className="icon-btn" title={tt("حذف السطر")} aria-label={tt("حذف السطر")} onClick={() => delLine(i, l)}><Icon name="x" size="sm" /></button>
                  )}
                </td>
              </tr>
              {extra && <tr className="line-extra"><td /><td colSpan={9}><div className="extra-row">{extra}</div></td></tr>}
            </Fragment>); })}
          </tbody>
          <tfoot>
            <tr><td colSpan={4}>{tf("عدد الزبائن: {0}", filled.length)}</td>
              <td className="c"><span className="ltr">{money(stAt(1))}</span></td><td className="c"><span className="ltr">{money(stAt(2))}</span></td>
              <td className="c">{st.delivered}/{st.clients}</td><td className="num">{money(total)}</td>
              <td colSpan={2}>{commission !== null && <>{tt("العمولة:")} <span className="ltr">{money(commission)}</span></>}</td></tr>
          </tfoot>
        </table>
      </div>

      {/* phone: one card per client */}
      <div className="line-cards" onKeyDown={enterNext}>
        {lines.map((l, i) => (
          <div key={l.uid} className={`line-card ${l.delivered ? "dlv" : ""}`}>
            <div className="lc-top">
              <span className="lc-no">{i + 1}</span>
              <ClientPicker big clients={clients} ariaLabel={tt("اسم الزبون")} placeholder={tt("اسم الزبون")} value={l.client_name} disabled={ro} onChange={(v) => set(i, { client_name: v })} />
              {!ro && (l.client_name || l.amount) && <button className="icon-btn" aria-label={tt("حذف السطر")} onClick={() => delLine(i, l)}><Icon name="x" size="sm" /></button>}
            </div>
            {l.client_name && !l.client_id && <small className="new-client">{tt("زبون جديد")}</small>}
            {l.code && <button type="button" className="parcel-code" onClick={() => openPrint("receipts", [l])}><Icon name="qr" size="sm" /><span className="ltr">{l.code}</span>{tf("{0} · طباعة الوصل", Marks(l))}</button>}
            {WaBtn(l)}
            {l.id && <StampIcon table="manifest_items" id={l.id} row={l} title={tf("طرد {0}", l.client_name)} />}
            {BriefRow({ l, i })}
            <div className="lc-grid">
              <label>{tt("العدد")}<input value={l.qty_text} disabled={ro} onChange={(e) => set(i, { qty_text: e.target.value })} /></label>
              <label className="amt-cell">{tf("المبلغ{0}", AmountBox({ l, i }))}</label>
              <label className="wide">{tf("التفاصيل{0}", ItemBox({ l, i }))}</label>
              <label className="wide">{tt("الهاتف")}<input className="num" inputMode="tel" value={phoneField(l.phone)} disabled={ro} onChange={(e) => set(i, { phone: phoneIn(e.target.value) })} /></label>
            </div>
            <div className="lc-actions">
              {[1, 2].map((d) => <button key={d} type="button" className={`pay-chip d${d} ${paidAt(l, d) ? "on" : partAt(l, d) ? "part" : ""}`} disabled={ro} onClick={() => toggleAt(i, d)}>{tf("مدفوع في {0}", DEPOTS[d])}</button>)}
              <OtherSelect l={l} i={i} />
              <button type="button" className={`dlv-chip ${l.delivered ? "on" : ""}`} disabled={ro} onClick={() => set(i, { delivered: !l.delivered })}>{l.delivered ? tt("وُزِّعت ✓") : tt("لم تُوزَّع")}</button>
            </div>
          </div>
        ))}
      </div>
      </>)}

      {printing && <PrintDialog kind={printing.kind} lines={printing.lines ?? filled} allCount={filled.length}
        onClose={() => setPrinting(null)} onPrint={doPrint} />}
    </Page>
  );
}

/** driver account of this trip (km, road advance, expenses, net) */
function DriverTab({ manifestId, head, drivers }: { manifestId: string; head: any; drivers: any[] }) {
  const { can } = useAuth();
  const [open, setOpen] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const { data, loading, error, reload } = useAsync(async () => must(await sb.from("v_trips").select("*").eq("manifest_id", manifestId)), [manifestId]);
  if (loading) return <Loading />;
  const rows = (data ?? []) as any[];
  return (
    <Card title={tt("حساب السائق في هذه الرحلة")} extra={can("trips.create") && rows.length === 0 && <button className="btn sm" onClick={() => setAdding(true)}><Icon name="plus" size="sm" /> {tt("فتح حساب السائق")}</button>}>
      <ErrorBox msg={error} />
      {rows.length === 0 ? <Empty>{tt("لم يُفتح حساب للسائق في هذه الرحلة بعد.")}</Empty> : rows.map((t) => (
        <div key={t.id} className="grid c4 click" onClick={() => setOpen(t)} style={{ marginBottom: 8 }}>
          <Stat label={tt("السائق")} value={<span style={{ fontSize: 16 }}>{t.driver_name}</span>} sub={t.status === "done" ? tt("منتهية") : tt("جارية")} />
          <Stat label={tt("المسافة (كلم)")} value={int(t.km)} />
          <Stat label={tt("المتبقي من سلفة الطريق")} value={money(t.road_left)} tone={t.road_left < 0 ? "bad" : "ok"} />
          <Stat label={tt("الصافي للسائق")} value={money(t.net_due)} tone="ok" sub={tt("اضغط للتفاصيل")} />
        </div>))}
      {open && <TripDetail trip={open} onClose={() => setOpen(null)} onChanged={reload} />}
      {adding && <TripForm drivers={drivers} manifestId={manifestId}
        preset={{ start_date: head.manifest_date, driver_id: head.driver_id, vehicle_id: head.vehicle_id,
          route: tf("من {0} إلى {1}", DEPOTS[Number(head.from_depot)], DEPOTS[Number(head.to_depot)]) }}
        onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />}
    </Card>
  );
}

/** autosave status shown where the «save» button used to be */
function SaveChip({ state, isNew, onRetry }: { state: string; isNew: boolean; onRetry: () => void }) {
  if (state === "saving") return <span className="save-chip saving"><span className="spinner sm" /> {tt("جارٍ الحفظ…")}</span>;
  if (state === "error") return <button className="save-chip error" onClick={onRetry}><Icon name="alert" size="sm" /> {tt("لم يُحفظ — إعادة المحاولة")}</button>;
  if (state === "pending") return <span className="save-chip pending"><Icon name="cloud" size="sm" /> {isNew ? tt("يُحفظ بعد كتابة أول زبون") : tt("سيُحفظ تلقائيًا…")}</span>;
  if (state === "saved") return <span className="save-chip saved"><Icon name="saved" size="sm" /> {tt("محفوظ")}</span>;
  return <span className="save-chip saved"><Icon name="saved" size="sm" /> {tt("الحفظ تلقائي")}</span>;
}

/** choose what to print: receipts (A5 / ticket / sticker) or the road sheet */
function PrintDialog({ kind, lines, allCount, onClose, onPrint }: {
  kind: "receipts" | "road"; lines: Line[]; allCount: number; onClose: () => void; onPrint: (f: ReceiptFormat | "road", l: Line[]) => Promise<void>;
}) {
  const [what, setWhat] = useState<ReceiptFormat | "road">(kind === "road" ? "road" : "a5");
  const [scope, setScope] = useState<"all" | "waiting">("all");
  const [busy, setBusy] = useState(false);
  const one = lines.length === 1 && allCount > 1;
  const list = scope === "waiting" ? lines.filter((l) => !l.delivered) : lines;
  const opts: { v: ReceiptFormat | "road"; t: string; d: string; ico: any }[] = [
    { v: "a5", t: tt("وصل الزبون A5"), d: FORMATS.a5 + tt(" · عربي وفرنسي مع رمز QR"), ico: "receipt" },
    { v: "t80", t: tt("وصل حراري 80 مم"), d: tt("للطابعة الحرارية الصغيرة"), ico: "receipt" },
    { v: "label", t: tt("ملصق على الطرد"), d: tt("100×70 مم — الاسم والوجهة ورمز QR بخط كبير"), ico: "qr" },
    ...(one ? [] : [{ v: "road" as const, t: tt("ورقة الطريق"), d: tt("A4 أفقية: كل الزبائن والمجاميع والتوقيعات"), ico: "route" }]),
  ];
  return (
    <Modal title={one ? tf("طباعة وصل {0}", lines[0].client_name) : tt("الطباعة")} onClose={onClose}>
      <div className="print-opts">
        {opts.map((o) => (
          <button key={o.v} type="button" className={`print-opt ${what === o.v ? "on" : ""}`} onClick={() => setWhat(o.v)}>
            <span className="po-ico"><Icon name={o.ico} /></span><span><b>{o.t}</b><small>{o.d}</small></span>
          </button>))}
      </div>
      {!one && what !== "road" && <div className="seg" style={{ margin: "12px 0" }}>
        <button className={scope === "all" ? "on" : ""} onClick={() => setScope("all")}>{tf("كل الزبائن ({0})", lines.length)}</button>
        <button className={scope === "waiting" ? "on" : ""} onClick={() => setScope("waiting")}>{tf("التي لم تُوزَّع ({0})", lines.filter((l) => !l.delivered).length)}</button>
      </div>}
      <p className="muted small">{tt("لا توجد طابعة بعد؟ اختر في نافذة الطباعة «حفظ بصيغة PDF» وأرسل الملف أو اطبعه لاحقًا.")}</p>
      <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
        <button className="btn ghost" onClick={onClose}>{tt("إلغاء")}</button>
        <button className="btn" disabled={busy || !list.length} onClick={async () => { setBusy(true); try { await onPrint(what, what === "road" ? lines : list); } catch (e) { toast((e as Error).message); } setBusy(false); }}>
          {busy ? <span className="spinner sm" /> : <Icon name="print" size="sm" />} {tf("طباعة {0}", what === "road" ? "" : `(${list.length})`)}
        </button>
      </div>
    </Modal>
  );
}
