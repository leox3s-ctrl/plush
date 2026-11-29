import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { authHeaders } from './auth';
import { call } from './api';
import { Icon } from './ui';
import { toast, typing } from './bus';
import { t, locale } from './i18n';

/* ---------------- Sprachnachrichten: aufnehmen im Composer, abspielen im Verlauf ---------------- */

/** Ab hier hört die Aufnahme von selbst auf (der Server nimmt höchstens 5 Minuten an). */
const LIMIT = 5 * 60_000;
export const canRecord = typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
const MIME = canRecord ? ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported?.(t)) : undefined;
export const mmss = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export type Spoken = { path?: string; ms: number; text: string };
type Rec = { mr: MediaRecorder; stream: MediaStream; ctx?: AudioContext; an?: AnalyserNode; buf: Uint8Array<ArrayBuffer>; chunks: Blob[]; started: number; raf: number };
/** idle → rec (nimmt auf) → sending (verschriftet/sendet) → idle; discard ist die kurze Abschiedsanimation nach dem Verwerfen. */
export type VoicePhase = 'idle' | 'rec' | 'sending' | 'discard';
export type Recorder = ReturnType<typeof useRecorder>;

/* Gedrückt halten (Touch): ab HOLD ms sendet Loslassen, SWIPE px nach links verwirft, LOCK px nach oben rastet ein. */
const HOLD = 280, SWIPE = 110, LOCK = 70;

const blobData = (b: Blob) => new Promise<string>((ok, fail) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(',')[1] ?? '');
  r.onerror = () => fail(new Error(t('Die Aufnahme ließ sich nicht lesen.')));
  r.readAsDataURL(b);
});

/**
 * Aufnahme mit Pegel. finish() hält an, lädt hoch und reicht den verschrifteten Text an after() weiter;
 * bis after() fertig ist, zeigt die Leiste „wird verschriftet/gesendet“. keep=false: nur der Text wird gebraucht.
 * onRelease: Finger nach dem Gedrückthalten losgelassen (auf Touch-Geräten), soll senden.
 */
export function useRecorder(agentId: string, onLimit: () => void, onRelease?: () => void) {
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [starting, setStarting] = useState(false);
  const [sec, setSec] = useState(0);
  const [hold, setHold] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const ph = useRef<VoicePhase>('idle');
  const go = (p: VoicePhase) => { ph.current = p; setPhase(p); };
  const rec = useRef<Rec | null>(null);
  const limit = useRef(onLimit); limit.current = onLimit;
  const release = useRef(onRelease); release.current = onRelease;
  /* Zwischen Klick und Mikrofonfreigabe vergeht Zeit: ein zweiter Klick oder ein Wechsel des Chats darf kein Mikrofon offen zurücklassen. */
  const pending = useRef(false);
  const alive = useRef(true);

  const close = () => {
    const r = rec.current; rec.current = null;
    if (!r) return;
    cancelAnimationFrame(r.raf);
    r.stream.getTracks().forEach((t) => t.stop());
    void r.ctx?.close().catch(() => {});
  };
  const fade = () => { go('discard'); setTimeout(() => { if (ph.current === 'discard') go('idle'); }, 220); };
  useEffect(() => { alive.current = true; return () => { alive.current = false; close(); }; }, []);

  const start = async (): Promise<boolean> => {
    if (rec.current || ph.current !== 'idle' || pending.current) return false;
    pending.current = true; setStarting(true);
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e: any) {
      toast(e?.name === 'NotFoundError' ? t('Kein Mikrofon gefunden.') : t('Kein Zugriff aufs Mikrofon. Erlaube es in den Einstellungen deines Browsers oder des Macs.'));
      return false;
    }
    finally { pending.current = false; setStarting(false); }
    const stop = () => stream.getTracks().forEach((t) => t.stop());
    if (!alive.current) { stop(); return false; }
    let mr: MediaRecorder;
    try { mr = new MediaRecorder(stream, MIME ? { mimeType: MIME } : undefined); }
    catch { stop(); toast(t('Aufnehmen klappt in diesem Browser nicht.')); return false; }
    const r: Rec = { mr, stream, chunks: [], started: Date.now(), raf: 0, buf: new Uint8Array(512) };
    mr.ondataavailable = (e) => { if (e.data.size) r.chunks.push(e.data); };
    mr.start(250);
    // Pegel für Wellenform und Lichtpunkt; ohne AudioContext läuft die Aufnahme trotzdem.
    try {
      r.ctx = new AudioContext();
      void r.ctx.resume().catch(() => {});
      r.an = r.ctx.createAnalyser(); r.an.fftSize = 512;
      r.ctx.createMediaStreamSource(stream).connect(r.an);
    } catch { r.an = undefined; }
    // Nur die volle Sekunde neu zeichnen, nicht den ganzen Composer 60-mal pro Sekunde.
    let shown = 0;
    const tick = () => {
      const t = Date.now() - r.started, s = Math.floor(t / 1000);
      if (s !== shown) { shown = s; setSec(s); }
      if (t >= LIMIT) { limit.current(); return; }
      r.raf = requestAnimationFrame(tick);
    };
    r.raf = requestAnimationFrame(tick);
    rec.current = r; setSec(0); go('rec');
    return true;
  };

  /** Aktueller Pegel 0…1 (für die Leiste, liest direkt vom Mikrofon). */
  const level = () => {
    const r = rec.current;
    if (!r?.an) return 0;
    r.an.getByteTimeDomainData(r.buf);
    let sum = 0; for (const v of r.buf) sum += ((v - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(sum / r.buf.length) * 4.5);
  };

  const cancel = () => {
    const r = rec.current; if (!r) return;
    r.mr.onstop = null; if (r.mr.state !== 'inactive') r.mr.stop();
    close(); setHold(null); fade();
  };

  const finish = async (keep: boolean, after?: (v: Spoken) => unknown): Promise<void> => {
    const r = rec.current;
    if (!r || ph.current !== 'rec') return;
    const dur = Date.now() - r.started;
    setHold(null);
    go('sending'); setNote(t('Wird verschriftet …'));
    const blob = await new Promise<Blob>((ok) => {
      r.mr.onstop = () => ok(new Blob(r.chunks, { type: r.mr.mimeType || MIME || 'audio/webm' }));
      if (r.mr.state !== 'inactive') r.mr.stop(); else ok(new Blob(r.chunks));
    });
    close();
    if (dur < 700) { toast(t('Zu kurz. Halte die Aufnahme etwas länger.')); fade(); return; }
    try {
      const res = await call<Spoken>('POST', `/agents/${agentId}/voice`, { data: await blobData(blob), ms: dur, keep });
      // „Als Text“: Feld gleich zurückgeben, damit der Text dort landet und der Cursor dahinter steht.
      if (!keep) go('idle'); else setNote(t('Wird gesendet …'));
      await after?.(res);
    } catch (e: any) { toast(e?.message ?? t('Die Sprachnachricht hat nicht geklappt.')); }
    finally { go('idle'); setNote(''); }
  };

  /** Mikrofonknopf auf Touch-Geräten: Tippen startet, Gedrückthalten nimmt auf, solange der Finger liegt. */
  const touch = (el: HTMLElement, e: TouchEvent) => {
    if (e.touches.length > 1 || ph.current !== 'idle') return;
    e.preventDefault(); // keine Lupe, kein Kontextmenü, kein Klick hinterher
    const t = e.changedTouches[0], id = t.identifier, x0 = t.clientX, y0 = t.clientY, t0 = Date.now();
    let dropped = false, down = true;
    // Der Knopf verschwindet, sobald die Leiste kommt. Touch-Ereignisse gehen aber weiter an ihn, deshalb hängen die Zuhörer an el.
    const find = (ev: TouchEvent) => Array.from(ev.changedTouches).find((x) => x.identifier === id);
    const held = setTimeout(() => { if (down) setHold(0); }, HOLD);
    const end = () => {
      down = false; clearTimeout(held); setHold(null);
      el.removeEventListener('touchmove', move); el.removeEventListener('touchend', up); el.removeEventListener('touchcancel', up);
    };
    const move = (ev: TouchEvent) => {
      const p = find(ev); if (!p) return;
      ev.preventDefault();
      const dx = Math.min(0, p.clientX - x0), dy = p.clientY - y0;
      if (dx < -SWIPE) { end(); dropped = true; cancel(); return; }
      if (dy < -LOCK && dx > -40) { end(); return; } // nach oben geschoben: bleibt an, wie nach Tippen
      if (Date.now() - t0 >= HOLD) setHold(dx);
    };
    const up = (ev: TouchEvent) => {
      if (!find(ev)) return;
      end();
      if (ev.type === 'touchend' && Date.now() - t0 >= HOLD && rec.current) release.current?.();
    };
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', up);
    el.addEventListener('touchcancel', up);
    void start().then((ok) => { if (!ok) end(); else if (dropped) cancel(); });
  };

  return {
    phase, on: phase === 'rec', busy: phase === 'sending', show: phase !== 'idle',
    starting, sec, hold, note, level, start, cancel, finish, touch,
  };
}

/** Mikrofonknopf. Klick startet; auf Touch-Geräten zusätzlich gedrückt halten und loslassen = senden. */
export function MicButton({ vr, className, size = 17 }: { vr: Recorder; className: string; size?: number }) {
  const el = useRef<HTMLButtonElement>(null);
  const cur = useRef(vr); cur.current = vr;
  useEffect(() => {
    const b = el.current; if (!b) return;
    const f = (e: TouchEvent) => cur.current.touch(b, e);
    b.addEventListener('touchstart', f, { passive: false });
    return () => b.removeEventListener('touchstart', f);
  }, []);
  return (
    <button ref={el} className={`${className} mic-btn${vr.starting ? ' starting' : ''}`} title={t('Sprachnachricht aufnehmen')} aria-label={t('Sprachnachricht aufnehmen')}
      disabled={vr.busy} onClick={() => void vr.start()}><Icon n="mic" size={size} /></button>
  );
}

const BARS = 44;

/** Leiste im Composer: wächst aus dem Mikrofonknopf, zeigt den Pegel live und bleibt stehen, bis die Nachricht verschriftet und gesendet ist. */
export function RecordBar({ vr, canSend, who, onCancel, onText, onSend }: { vr: Recorder; canSend: boolean; who: string; onCancel: () => void; onText: () => void; onSend: () => void }) {
  const { phase, hold, sec } = vr;
  const root = useRef<HTMLDivElement>(null);
  const wave = useRef<HTMLSpanElement>(null);
  const samples = useRef<number[]>(Array(BARS).fill(0));
  const level = useRef(vr.level); level.current = vr.level;

  // Pegel direkt ins DOM, ohne React: Lichtpunkt bei jedem Bild, alle 70 ms ein neuer Balken.
  useEffect(() => {
    if (phase !== 'rec') return;
    const bars = Array.from(wave.current?.children ?? []) as HTMLElement[];
    let raf = 0, last = 0, smooth = 0;
    const tick = (now: number) => {
      const l = level.current();
      smooth += (l - smooth) * (l > smooth ? 0.55 : 0.14);
      root.current?.style.setProperty('--lvl', smooth.toFixed(3));
      if (now - last > 70) {
        last = now;
        const s = samples.current; s.shift(); s.push(smooth);
        for (let i = 0; i < bars.length; i++) bars[i].style.transform = `scaleY(${Math.max(0.1, s[i]).toFixed(3)})`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); root.current?.style.setProperty('--lvl', '0'); };
  }, [phase]);

  useEffect(() => {
    if (phase !== 'rec' || hold !== null) return;
    const f = (e: KeyboardEvent) => {
      // Tasten in Feldern, Menüs und auf Knöpfen gehören denen: Enter auf „Als Text“ soll nicht senden.
      if (e.defaultPrevented || e.isComposing || typing(e)) return;
      if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
      else if (e.key === 'Enter' && !e.shiftKey && canSend && !(e.target as HTMLElement | null)?.closest?.('button, a')) { e.preventDefault(); onSend(); }
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  });

  const left = Math.max(0, Math.round(LIMIT / 1000) - sec);
  const pull = hold === null ? 0 : Math.min(1, -hold / SWIPE);
  const style = { '--dx': `${hold ?? 0}px`, '--pull': pull.toFixed(2) } as CSSProperties;
  const label = phase === 'sending' ? vr.note : hold !== null ? t('Sprachnachricht · loslassen zum Senden, nach links wischen zum Verwerfen') : t('Sprachnachricht wird aufgenommen');
  return (
    <div ref={root} className={`rec-bar ${phase}${hold !== null ? ' hold' : ''}`} style={style} role="status" aria-label={label}>
      <button className="mini lg rec-trash" title={t('Verwerfen (Esc)')} aria-label={t('Aufnahme verwerfen')} disabled={phase !== 'rec'} onClick={onCancel}><Icon n="trash" size={16} /></button>
      <span className="rec-led" aria-hidden="true">{phase === 'sending' ? <i className="spin" /> : <i />}</span>
      <time className={'rec-time' + (left <= 30 && phase === 'rec' ? ' warn' : '')} title={left <= 30 ? t('Nach 5 Minuten hört die Aufnahme von selbst auf') : undefined}>
        {left <= 30 && phase === 'rec' ? t('noch {time}', { time: mmss(left * 1000) }) : mmss(sec * 1000)}
      </time>
      <span className="rec-wave" ref={wave} aria-hidden="true">{samples.current.map((_, i) => <i key={i} />)}</span>
      {phase === 'sending' ? <span className="rec-note">{vr.note}</span>
        : hold !== null ? <>
          <span className="rec-hint"><Icon n="chevl" size={14} />{t('Wischen zum Verwerfen')}</span>
          <span className="rec-holdmic" aria-hidden="true"><Icon n="mic" size={20} /></span>
        </> : <>
          <button className="btn ghost small" title={t('Verschriften und ins Eingabefeld setzen, ohne zu senden')} disabled={phase !== 'rec'} onClick={onText}>{t('Als Text')}</button>
          <button className="round relief rec-send" aria-label={t('Sprachnachricht senden')} title={canSend ? t('Senden (Enter)') : t('Erst wenn {name} fertig ist', { name: who })} disabled={!canSend || phase !== 'rec'} onClick={onSend}><Icon n="send" size={17} /></button>
        </>}
    </div>
  );
}

/** Feste Pseudo-Wellenform je Datei, damit jede Nachricht ihr eigenes Bild hat. */
function shape(seed: string, n: number) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return Array.from({ length: n }, (_, i) => {
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    const r = ((h >>> 0) % 1000) / 1000;
    return 0.25 + 0.75 * (0.55 * r + 0.45 * Math.abs(Math.sin(i / 2.3 + r)));
  });
}

const RATES = [1, 1.5, 2];
const rateKey = 'tw-voice-rate';
const savedRate = () => { const r = Number(localStorage.getItem(rateKey)); return RATES.includes(r) ? r : 1; };
const rateLabel = (r: number) => `${r.toLocaleString(locale)}×`;

/**
 * Abspieler für eine Sprachnachricht. Lädt das Audio erst beim ersten Abspielen (mit Anmeldung).
 * Der Fortschritt läuft flüssig über die Wellenform; ziehen oder tippen springt an die Stelle, auch vor dem ersten Abspielen.
 */
export function VoiceNote({ agentId, path, ms }: { agentId: string; path: string; ms: number }) {
  const [state, setState] = useState<'idle' | 'loading' | 'playing' | 'paused'>('idle');
  const [pos, setPos] = useState(0);
  const [len, setLen] = useState(ms / 1000);
  const [rate, setRate] = useState(savedRate);
  const [drag, setDrag] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const url = useRef<string | null>(null);
  const wave = useRef<HTMLSpanElement>(null);
  const dragging = useRef(false);
  const bars = useRef(shape(path, 40)).current;
  useEffect(() => () => { audio.current?.pause(); if (url.current) URL.revokeObjectURL(url.current); }, []);

  // Während des Abspielens jedes Bild nachziehen, nicht nur bei timeupdate (das kommt nur alle ~250 ms).
  useEffect(() => {
    if (state !== 'playing') return;
    let raf = 0;
    const f = () => { const a = audio.current; if (a && !dragging.current) setPos(a.currentTime); raf = requestAnimationFrame(f); };
    raf = requestAnimationFrame(f);
    return () => cancelAnimationFrame(raf);
  }, [state]);

  const load = async () => {
    const r = await fetch(`/api/agents/${agentId}/raw?path=${encodeURIComponent(path)}`, { headers: await authHeaders() });
    if (!r.ok) throw new Error();
    url.current = URL.createObjectURL(await r.blob());
    const a = new Audio(url.current);
    a.playbackRate = rate;
    a.onloadedmetadata = () => { if (isFinite(a.duration) && a.duration > 0) setLen(a.duration); };
    a.onended = () => { setState('paused'); setPos(0); };
    a.onpause = () => setState((s) => (s === 'playing' ? 'paused' : s));
    a.onplay = () => setState('playing');
    audio.current = a;
    return a;
  };
  const play = async (at?: number) => {
    try {
      let a = audio.current;
      if (!a) { setState('loading'); a = await load(); }
      if (at !== undefined) a.currentTime = at;
      if (VoiceNote.current !== a) VoiceNote.current?.pause();
      VoiceNote.current = a;
      await a.play();
    } catch { setState('idle'); toast(t('Die Sprachnachricht ließ sich nicht abspielen.')); }
  };
  const toggle = () => {
    if (state === 'loading') return;
    if (state === 'playing') { audio.current?.pause(); return; }
    void play();
  };
  const seekTo = (at: number) => {
    at = Math.max(0, Math.min(len, at));
    setPos(at);
    const a = audio.current;
    if (a) a.currentTime = at;
    else if (state !== 'loading') void play(at);
  };
  const frac = (x: number) => { const b = wave.current?.getBoundingClientRect(); return b && b.width ? Math.max(0, Math.min(1, (x - b.left) / b.width)) : 0; };
  const down = (e: ReactPointerEvent<HTMLSpanElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragging.current = true; setDrag(true);
    setPos(frac(e.clientX) * len);
  };
  const move = (e: ReactPointerEvent<HTMLSpanElement>) => { if (dragging.current) setPos(frac(e.clientX) * len); };
  const up = (e: ReactPointerEvent<HTMLSpanElement>) => {
    if (!dragging.current) return;
    dragging.current = false; setDrag(false);
    seekTo(frac(e.clientX) * len);
  };
  const key = (e: ReactKeyboardEvent<HTMLSpanElement>) => {
    const d = e.key === 'ArrowRight' ? 5 : e.key === 'ArrowLeft' ? -5 : 0;
    if (d) { e.preventDefault(); seekTo(pos + d); }
    else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); }
  };
  const cycle = () => {
    const r = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
    setRate(r); localStorage.setItem(rateKey, String(r));
    if (audio.current) audio.current.playbackRate = r;
  };
  const done = len ? Math.min(1, pos / len) : 0;
  const started = state !== 'idle' || pos > 0;
  const shown = (state === 'idle' && !drag) || (state === 'paused' && !pos && !drag) ? len : pos;
  const row = bars.map((h, i) => <i key={i} style={{ height: `${h * 100}%` }} />);
  return (
    <div className={`voice-note ${state}${drag ? ' drag' : ''}${started ? ' started' : ''}`}>
      <button className="vn-play" aria-label={state === 'playing' ? t('Pause') : t('Sprachnachricht abspielen')} onClick={toggle}>
        {state === 'loading' ? <i className="spin" /> : <span className="vn-ic" key={state === 'playing' ? 'p' : 'r'}><Icon n={state === 'playing' ? 'pause' : 'play'} size={15} /></span>}
      </button>
      <span className="vn-wave" ref={wave} style={{ '--p': `${(done * 100).toFixed(2)}%` } as CSSProperties}
        role="slider" tabIndex={0} aria-label={t('Stelle in der Sprachnachricht')} aria-valuemin={0} aria-valuemax={Math.round(len)} aria-valuenow={Math.round(pos)}
        aria-valuetext={t('{pos} von {len}', { pos: mmss(pos * 1000), len: mmss(len * 1000) })}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { dragging.current = false; setDrag(false); }} onKeyDown={key}>
        <span className="vn-bars">{row}</span>
        <span className="vn-bars vn-fill" aria-hidden="true">{row}</span>
        <span className="vn-head" aria-hidden="true" />
      </span>
      <time className="vn-time">{mmss(shown * 1000)}</time>
      {started && <button className="vn-rate" title={t('Abspielgeschwindigkeit')} aria-label={t('Geschwindigkeit {rate}, ändern', { rate: rateLabel(rate) })} onClick={cycle}>{rateLabel(rate)}</button>}
    </div>
  );
}
/** Es spielt immer nur eine Sprachnachricht. */
VoiceNote.current = null as HTMLAudioElement | null;
