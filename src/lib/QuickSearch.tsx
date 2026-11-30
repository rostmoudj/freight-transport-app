import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { DEPOTS, dmy, norm, phone } from "./fmt";
import { Icon, type IconName } from "./icons";
import { sb } from "./supabase";
import { tf, tt } from "./i18n";

type Hit = { key: string; ico: IconName; title: string; sub?: string; to: string; extra?: { label: string; to: string } };

/** one search box for everything: client name or phone, trip number, parcel code (Ctrl+K) */
export function QuickSearch({ open, onClose, canDeliver }: { open: boolean; onClose: () => void; canDeliver: boolean }) {
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [hi, setHi] = useState(0);
  const [busy, setBusy] = useState(false);
  const inp = useRef<HTMLInputElement>(null);
  const seq = useRef(0);
  useEffect(() => { if (open) { setQ(""); setHits([]); setTimeout(() => inp.current?.focus(), 30); } }, [open]);

  useEffect(() => {
    const v = q.trim();
    if (!v) { setHits([]); return; }
    const my = ++seq.current;
    const t = setTimeout(async () => {
      setBusy(true);
      const out: Hit[] = [];
      const code = v.toUpperCase().match(/^\d+-\d{2}-[A-Z0-9]{4}$/);
      const digits = v.replace(/\s/g, "");
      const jobs: Promise<void>[] = [];
      if (code) jobs.push((async () => {
        const r = await sb.from("manifest_items").select("manifest_id,client_name,details,manifests(number)").eq("code", v.toUpperCase()).maybeSingle();
        if (r.data) out.push({ key: "p", ico: "qr", title: tf("الطرد {0} — {1}", v.toUpperCase(), r.data.client_name), sub: tf("الرحلة {0} · {1}", (r.data as any).manifests?.number ?? "", r.data.details ?? ""), to: `/manifests/${r.data.manifest_id}` });
      })());
      if (/^\d{1,5}$/.test(digits)) jobs.push((async () => {
        const r = await sb.from("manifests").select("id,number,manifest_date,from_depot,to_depot").eq("number", Number(digits)).order("manifest_date", { ascending: false }).limit(4);
        (r.data ?? []).forEach((m: any) => out.push({ key: "m" + m.id, ico: "truck", title: tf("الرحلة {0}", m.number), sub: tf("{0} · من {1} إلى {2}", dmy(m.manifest_date), DEPOTS[m.from_depot], DEPOTS[m.to_depot]), to: `/manifests/${m.id}` }));
      })());
      if (!code) jobs.push((async () => {
        const isPhone = /^\d{4,}$/.test(digits);
        const r = isPhone
          ? await sb.from("clients").select("id,name,phone").ilike("phone", `%${digits}%`).limit(6)
          : await sb.from("clients").select("id,name,phone").ilike("norm_name", `%${norm(v)}%`).limit(8);
        (r.data ?? []).forEach((c: any) => out.push({ key: "c" + c.id, ico: "users", title: c.name, sub: c.phone ? phone(c.phone) : tt("زبون"), to: `/clients/${c.id}`,
          extra: canDeliver ? { label: tt("تسليم"), to: `/deliver?client=${c.id}` } : undefined }));
      })());
      await Promise.all(jobs);
      if (my !== seq.current) return;
      setHits(out); setHi(0); setBusy(false);
    }, 220);
    return () => clearTimeout(t);
  }, [q, canDeliver]);

  if (!open) return null;
  const go = (to: string) => { onClose(); nav(to); };
  return (
    <div className="modal-bg qs-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="qs" role="dialog" aria-label={tt("بحث شامل")}>
        <div className="qs-in">
          <Icon name="search" />
          <input ref={inp} value={q} onChange={(e) => setQ(e.target.value)} placeholder={tt("زبون، هاتف، رقم رحلة، أو رمز طرد…")}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              else if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(h + 1, hits.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
              else if (e.key === "Enter" && hits[hi]) go(hits[hi].to);
            }} />
          {busy && <span className="spinner sm" />}
          <kbd>Esc</kbd>
        </div>
        <div className="qs-list">
          {q.trim() && !busy && hits.length === 0 && <div className="qs-empty">{tt("لا توجد نتائج.")}</div>}
          {hits.map((h, k) => (
            <div key={h.key} className={`qs-item ${k === hi ? "hi" : ""}`} onMouseEnter={() => setHi(k)} onClick={() => go(h.to)}>
              <span className="qs-ico"><Icon name={h.ico} size="sm" /></span>
              <div><b>{h.title}</b>{h.sub && <small className={h.ico === "users" ? "ltr-num" : ""}>{h.sub}</small>}</div>
              {h.extra && <button className="btn sm ghost" onClick={(e) => { e.stopPropagation(); go(h.extra!.to); }}><Icon name="hand" size="sm" /> {h.extra.label}</button>}
            </div>))}
          {!q.trim() && <div className="qs-empty">{tt("اكتب اسم زبون، أو رقم هاتفه، أو رقم رحلة، أو رمز طرد مثل 793-05-K7Q4.")}</div>}
        </div>
      </div>
    </div>
  );
}
