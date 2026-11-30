import type React from "react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./icons";
import { norm, phone } from "./fmt";
import { isFr, tf, tt } from "./i18n";

export type PickClient = { id: string; name: string; phone: string | null; norm_name: string | null; has_account: boolean };

/** highlight the part of `text` that matches the search */
function Mark({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  // match on the normalised form, then map back by length (Arabic normalisation keeps lengths, ـ removed rarely)
  const i = norm(text).toLowerCase().indexOf(q);
  if (i < 0) return <>{text}</>;
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length)}</>;
}

/**
 * Searchable client box: type a few letters (any spelling of أ/ا, ة/ه, ى/ي), pick with mouse,
 * finger or ↑ ↓ Enter. Unknown names stay as typed and become a new client on save.
 */
export function ClientPicker({ value, onChange, clients, disabled, placeholder, ariaLabel, big, sub, newText, className, keyOf, segmented }: {
  value: string; onChange: (name: string) => void; clients: PickClient[]; disabled?: boolean;
  placeholder?: string; ariaLabel?: string; big?: boolean;
  /** extra line under each name (default: the phone) */
  sub?: (c: PickClient) => React.ReactNode;
  /** text when nothing matches; null hides it */
  newText?: ((v: string) => string) | null;
  className?: string;
  /** how a typed text is matched (default: Arabic spelling normalisation) */
  keyOf?: (s: string) => string;
  /** «2 كرطونة + 1 مو…»: search and replace only the item being typed after the last «+» */
  segmented?: boolean;
}) {
  const seg = useMemo(() => {
    if (!segmented) return null;
    const at = value.lastIndexOf("+");
    const head = at >= 0 ? value.slice(0, at).trimEnd() + " + " : "";
    const m = value.slice(at + 1).trimStart().match(/^(\d+(?:[.,]\d+)?\s+)?([\s\S]*)$/)!;
    return { head, count: m[1] ?? "", text: m[2] };
  }, [segmented, value]);
  const typed = seg ? seg.text : value;
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; up: boolean } | null>(null);
  const inp = useRef<HTMLInputElement>(null);
  const q = keyOf ? keyOf(typed) : norm(typed).toLowerCase();

  const list = useMemo(() => {
    if (q.length < 1) return [];
    const starts: PickClient[] = [], has: PickClient[] = [];
    for (const c of clients) {
      const n = keyOf ? (c.norm_name ?? keyOf(c.name)) : (c.norm_name ?? norm(c.name)).toLowerCase();
      if (n.startsWith(q)) starts.push(c);
      else if (n.includes(q) || (c.phone ?? "").includes(value.replace(/\s/g, ""))) has.push(c);
      if (starts.length >= 8) break;
    }
    return [...starts, ...has].slice(0, 8);
  }, [q, clients, value]);
  const exact = list.some((c) => (keyOf ? c.norm_name ?? keyOf(c.name) : (c.norm_name ?? norm(c.name)).toLowerCase()) === q);

  const place = () => {
    const r = inp.current?.getBoundingClientRect();
    if (!r) return;
    const up = r.bottom + 320 > window.innerHeight && r.top > 320;
    const w = Math.min(Math.max(r.width, 300), window.innerWidth - 16);
    setPos({ top: up ? r.top - 6 : r.bottom + 6, left: Math.max(8, Math.min(isFr ? r.left : r.right - w, window.innerWidth - w - 8)), width: w, up });
  };
  useLayoutEffect(() => { if (open) place(); }, [open, value]);
  useEffect(() => {
    if (!open) return;
    const f = () => place();
    window.addEventListener("scroll", f, true); window.addEventListener("resize", f);
    return () => { window.removeEventListener("scroll", f, true); window.removeEventListener("resize", f); };
  }, [open]);
  useEffect(() => setHi(0), [q]);

  const pick = (c: PickClient) => { onChange(seg ? seg.head + seg.count + c.name : c.name); setOpen(false); };
  const show = open && !disabled && q.length > 0 && (list.length > 0 || (!exact && newText !== null));

  return (
    <>
      <input ref={inp} className={`client-input ${big ? "big" : ""} ${className ?? ""}`} value={value} disabled={disabled} placeholder={placeholder}
        aria-label={ariaLabel} role="combobox" aria-expanded={show} aria-autocomplete="list" autoComplete="off"
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!show) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(h + 1, list.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          else if (e.key === "Enter" && list[hi]) { e.preventDefault(); pick(list[hi]); }
          else if (e.key === "Escape") setOpen(false);
        }} />
      {show && pos && createPortal(
        <div className={`ac-list ${pos.up ? "up" : ""}`} role="listbox"
          style={{ top: pos.up ? undefined : pos.top, bottom: pos.up ? window.innerHeight - pos.top : undefined, left: pos.left, width: pos.width }}
          onMouseDown={(e) => e.preventDefault()}>
          {list.map((c, k) => (
            <button type="button" key={c.id} role="option" aria-selected={k === hi} className={`ac-item ${k === hi ? "hi" : ""}`}
              onMouseEnter={() => setHi(k)} onClick={() => pick(c)}>
              <span className="ac-av">{c.name.trim().slice(0, 1)}</span>
              <span className="ac-main">
                <b>{keyOf ? c.name : <Mark text={c.name} q={q} />}</b>
                {sub ? sub(c) : c.phone && <small className="ltr">{phone(c.phone)}</small>}
              </span>
              {c.has_account && <span className="ac-tag">{tt("بالحساب")}</span>}
            </button>
          ))}
          {!exact && newText !== null && (
            <div className="ac-new"><Icon name="userPlus" size="sm" /> {newText ? newText(value.trim()) : tf("زبون جديد: «{0}» — يُضاف عند الحفظ", value.trim())}</div>
          )}
        </div>, document.body)}
    </>
  );
}
