import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import jsQR from "jsqr";
import { DEPOTS, dmy, money } from "../lib/fmt";
import { Icon, type IconName } from "../lib/icons";
import { sb } from "../lib/supabase";
import { Page } from "../lib/ui";
import { tf, tt } from "../lib/i18n";

type Action = "load" | "arrive" | "deliver" | "look";
const ACTIONS: { v: Action; t: string; ico: IconName; hint: string }[] = [
  { v: "load", t: tt("تحميل"), ico: "truck", hint: tt("امسح كل طرد عند وضعه في الشاحنة") },
  { v: "arrive", t: tt("وصول"), ico: "pin", hint: tt("امسح كل طرد عند إنزاله في مخزن الوصول") },
  { v: "deliver", t: tt("تسليم"), ico: "check", hint: tt("امسح الطرد عند تسليمه للزبون — يُعلَّم «وُزِّعت»") },
  { v: "look", t: tt("بحث"), ico: "search", hint: tt("اعرف معلومات الطرد دون تغيير أي شيء") },
];
const DONE: Record<Action, string> = { load: tt("حُمِّل"), arrive: tt("وصل"), deliver: tt("سُلِّم للزبون"), look: "" };

/** a short sound: ok = high beep, again = double beep, bad = low buzz */
function beep(kind: "ok" | "again" | "bad") {
  try {
    const A = (window as any).AudioContext || (window as any).webkitAudioContext;
    const ctx: AudioContext = (beep as any).ctx ?? ((beep as any).ctx = new A());
    const tone = (f: number, at: number, d: number) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f; o.type = kind === "bad" ? "square" : "sine"; g.gain.value = 0.12;
      o.connect(g); g.connect(ctx.destination); o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + d);
    };
    if (kind === "ok") tone(1250, 0, 0.12);
    else if (kind === "again") { tone(900, 0, 0.08); tone(900, 0.13, 0.08); }
    else tone(220, 0, 0.3);
    navigator.vibrate?.(kind === "ok" ? 60 : kind === "again" ? [40, 60, 40] : 300);
  } catch { /* no sound on this device */ }
}

export default function Scan() {
  const [action, setAction] = useState<Action>(() => (localStorage.getItem("ts-scan-action") as Action) || "load");
  const [camOn, setCamOn] = useState(false);
  const [camErr, setCamErr] = useState<string | null>(null);
  const [manual, setManual] = useState("");
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [log, setLog] = useState<{ code: string; client: string; ok: boolean; already?: boolean; t: string; msg?: string }[]>([]);
  const [showMissing, setShowMissing] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const last = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const busy = useRef(false);
  const actionRef = useRef(action);
  actionRef.current = action;
  useEffect(() => { localStorage.setItem("ts-scan-action", action); }, [action]);

  async function scan(raw: string) {
    const m = raw.toUpperCase().match(/(\d+-\d{2}-[A-Z0-9]{4})/);
    const code = m ? m[1] : raw.trim().toUpperCase();
    if (!code) return;
    const now = Date.now();
    if (busy.current || (code === last.current.code && now - last.current.at < 3000)) return;
    last.current = { code, at: now };
    busy.current = true;
    const r = await sb.rpc("scan_parcel", { p_code: code, p_action: actionRef.current });
    busy.current = false;
    const t = new Date().toLocaleTimeString("fr-DZ", { hour: "2-digit", minute: "2-digit", hour12: false });
    if (r.error) {
      const msg = r.error.message.replace("الكود", "الرمز"); beep("bad"); setErr(msg); setRes(null);
      setLog((l) => [{ code, client: "", ok: false, t, msg }, ...l].slice(0, 50));
      return;
    }
    const d = r.data as any;
    beep(d.already ? "again" : "ok"); setErr(null); setRes(d); setShowMissing(false);
    setLog((l) => [{ code: d.code, client: d.client, ok: true, already: d.already, t }, ...l].slice(0, 50));
  }

  async function startCam() {
    setCamErr(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } }, audio: false });
      stream.current = s;
      setCamOn(true);
    } catch {
      setCamErr(tt("تعذّر فتح الكاميرا. اسمح للموقع باستعمال الكاميرا من إعدادات المتصفح، أو اكتب الرمز يدويًا."));
    }
  }
  function stopCam() { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setCamOn(false); }
  useEffect(() => () => stopCam(), []);

  // read the camera picture a few times a second
  useEffect(() => {
    if (!camOn || !video.current || !stream.current) return;
    const v = video.current;
    v.srcObject = stream.current;
    v.play().catch(() => {});
    const canvas = document.createElement("canvas");
    const g = canvas.getContext("2d", { willReadFrequently: true })!;
    const Detector = (window as any).BarcodeDetector;
    const det = Detector ? new Detector({ formats: ["qr_code"] }) : null;
    let stop = false, timer = 0;
    const tick = async () => {
      if (stop) return;
      if (v.readyState >= 2 && !busy.current) {
        try {
          if (det) {
            const out = await det.detect(v);
            if (out[0]?.rawValue) await scan(out[0].rawValue);
          } else {
            const w = 640, h = Math.round((v.videoHeight / v.videoWidth) * w) || 480;
            canvas.width = w; canvas.height = h;
            g.drawImage(v, 0, 0, w, h);
            const q = jsQR(g.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
            if (q?.data) await scan(q.data);
          }
        } catch { /* keep trying */ }
      }
      timer = window.setTimeout(tick, 180);
    };
    tick();
    return () => { stop = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camOn]);

  const cur = ACTIONS.find((a) => a.v === action)!;
  const count = res ? (action === "arrive" ? res.arrived : action === "deliver" ? res.delivered_n : res.loaded) : 0;
  return (
    <Page title={tt("مسح الطرود")}><div className="scan-page">
      <div className="seg scan-modes">
        {ACTIONS.map((a) => <button key={a.v} className={action === a.v ? "on" : ""} onClick={() => { setAction(a.v); setRes(null); setErr(null); }}>
          <Icon name={a.ico} size="sm" /> {a.t}</button>)}
      </div>
      <p className="muted small">{cur.hint}</p>

      <div className={`scan-cam ${camOn ? "on" : ""}`}>
        {camOn ? <>
          <video ref={video} playsInline muted />
          <div className="scan-frame" />
          <button className="btn ghost sm scan-stop" onClick={stopCam}><Icon name="x" size="sm" /> {tt("إيقاف الكاميرا")}</button>
        </> : <button className="btn scan-start" onClick={startCam}><Icon name="qr" /> {tt("تشغيل الكاميرا والمسح")}</button>}
      </div>
      {camErr && <div className="alert warn">{camErr}</div>}

      <small className="muted">{tt("أو اكتب رمز الطرد المكتوب على الوصل:")}</small>
      <form className="scan-manual" onSubmit={(e) => { e.preventDefault(); last.current = { code: "", at: 0 }; scan(manual); setManual(""); }}>
        <input className="ltr" value={manual} onChange={(e) => setManual(e.target.value.toUpperCase())} placeholder="793-05-K7Q4" aria-label={tt("رمز الطرد")} />
        <button className="btn"><Icon name="check" size="sm" /> {cur.t}</button>
      </form>

      {err && <div className="scan-res bad"><span className="sr-ico"><Icon name="alert" /></span><div><b>{err}</b></div></div>}
      {res && (
        <div className={`scan-res ${res.already ? "again" : "ok"}`}>
          <span className="sr-ico"><Icon name={res.already ? "info" : action === "look" ? "search" : "check"} /></span>
          <div className="sr-main">
            <b>{action === "look" ? tt("معلومات الطرد") : res.already ? tf("سبق مسحه — {0} من قبل", DONE[action]) : `✓ ${DONE[action]}`}</b>
            <div className="sr-client">{res.client}</div>
            <div className="muted">{[res.qty, res.details].filter(Boolean).join(" · ") || "—"} · <span className="ltr">{res.code}</span></div>
            <div className="small">{tt("الرحلة")} <Link to={`/manifests/${res.manifest_id}`} className="ltr">{res.trip}</Link> · <span className="ltr">{dmy(res.date)}</span> {tf("· من {0} إلى {1}", DEPOTS[res.from], DEPOTS[res.to])}</div>
            {Number(res.remaining) > 0 && <div className="sr-due">{tt("يدفع الزبون:")} <b className="ltr">{money(res.remaining)}</b></div>}
          </div>
        </div>)}
      {res && action !== "look" && (
        <div className="card scan-progress">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <b>{tt("الرحلة")} <span className="ltr">{res.trip}</span>: {DONE[action]} <span className="ltr">{count}</span> {tt("من")} <span className="ltr">{res.total}</span></b>
            {res.missing?.length > 0 && <button className="btn sm ghost" onClick={() => setShowMissing(!showMissing)}>{tf("الباقي ({0})", res.missing.length)}</button>}
          </div>
          <div className="bar"><span style={{ width: `${res.total ? (count / res.total) * 100 : 0}%` }} /></div>
          {res.missing?.length === 0 && <div className="ok-text"><Icon name="check" size="sm" /> {tt("كل طرود الرحلة تمّت")}</div>}
          {showMissing && <ul className="missing">{res.missing.map((x: any) => <li key={x.code}><b>{x.client}</b> <small>{[x.qty, x.details].filter(Boolean).join(" · ")}</small> <span className="ltr muted">{x.code}</span></li>)}</ul>}
        </div>)}

      {log.length > 0 && <div className="card">
        <b>{tf("المسوحات في هذه الجلسة ({0})", log.length)}</b>
        <ul className="scan-log">{log.map((x, k) => <li key={k} className={x.ok ? (x.already ? "again" : "ok") : "bad"}>
          <span className="ltr">{x.t}</span> <span className="ltr">{x.code}</span> {x.client || x.msg}{x.already ? tt(" — سبق مسحه") : ""}</li>)}</ul>
      </div>}
    </div></Page>
  );
}
