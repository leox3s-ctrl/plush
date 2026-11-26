import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { authHeaders } from './auth';
import { call } from './api';
import { Icon } from './ui';
import { toast, typing } from './bus';

/* ---------------- Sprachnachrichten: aufnehmen im Composer, abspielen im Verlauf ---------------- */

/** Ab hier hört die Aufnahme von selbst auf (der Server nimmt höchstens 5 Minuten an). */
const LIMIT = 5 * 60_000;
export const canRecord = typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
const MIME = canRecord ? ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported?.(t)) : undefined;
export const mmss = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export type Spoken = { path?: string; ms: number; text: string };
type Rec = { mr: MediaRecorder; stream: MediaStream; ctx?: AudioContext; chunks: Blob[]; started: number; raf: number };

const blobData = (b: Blob) => new Promise<string>((ok, fail) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(',')[1] ?? '');
  r.onerror = () => fail(new Error('Die Aufnahme ließ sich nicht lesen.'));
  r.readAsDataURL(b);
});

/**
 * Aufnahme mit Pegel. finish() hält an, lädt hoch und gibt den verschrifteten Text zurück;
 * keep=false heißt: nur der Text wird gebraucht, die Audiodatei nicht.
 */
export function useRecorder(agentId: string, onLimit: () => void) {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ms, setMs] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const rec = useRef<Rec | null>(null);
  const limit = useRef(onLimit); limit.current = onLimit;
  /* Zwischen Klick und Mikrofonfreigabe vergeht Zeit: ein zweiter Klick oder ein Wechsel des Chats darf kein Mikrofon offen zurücklassen. */
  const starting = useRef(false);
  const alive = useRef(true);

  const release = () => {
    const r = rec.current; rec.current = null;
    if (!r) return;
    cancelAnimationFrame(r.raf);
    r.stream.getTracks().forEach((t) => t.stop());
    void r.ctx?.close().catch(() => {});
    setOn(false); setLevels([]); setMs(0);
  };
  useEffect(() => { alive.current = true; return () => { alive.current = false; release(); }; }, []);

  const start = async () => {
    if (rec.current || busy || starting.current) return;
    starting.current = true;
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e: any) {
      toast(e?.name === 'NotFoundError' ? 'Kein Mikrofon gefunden.' : 'Kein Zugriff aufs Mikrofon. Erlaube es in den Einstellungen deines Browsers oder des Macs.');
      return;
    }
    finally { starting.current = false; }
    const stop = () => stream.getTracks().forEach((t) => t.stop());
    if (!alive.current) { stop(); return; }
    let mr: MediaRecorder;
    try { mr = new MediaRecorder(stream, MIME ? { mimeType: MIME } : undefined); }
    catch { stop(); toast('Aufnehmen klappt in diesem Browser nicht.'); return; }
    const r: Rec = { mr, stream, chunks: [], started: Date.now(), raf: 0 };
    mr.ondataavailable = (e) => { if (e.data.size) r.chunks.push(e.data); };
    mr.start(250);
    // Pegel für die Balken; ohne AudioContext läuft die Aufnahme trotzdem.
    let an: AnalyserNode | null = null;
    try {
      r.ctx = new AudioContext();
      void r.ctx.resume().catch(() => {});
      an = r.ctx.createAnalyser(); an.fftSize = 512;
      r.ctx.createMediaStreamSource(stream).connect(an);
    } catch { an = null; }
    const buf = new Uint8Array(512);
    let last = 0;
    const tick = () => {
      const now = Date.now(), t = now - r.started;
      setMs(t);
      if (an && now - last > 90) {
        last = now;
        an.getByteTimeDomainData(buf);
        let sum = 0; for (const v of buf) sum += ((v - 128) / 128) ** 2;
        const lvl = Math.min(1, Math.sqrt(sum / buf.length) * 4.5);
        setLevels((l) => [...l.slice(-47), lvl]);
      }
      if (t >= LIMIT) { limit.current(); return; }
      r.raf = requestAnimationFrame(tick);
    };
    r.raf = requestAnimationFrame(tick);
    rec.current = r; setOn(true);
  };

  const cancel = () => { const r = rec.current; if (!r) return; r.mr.onstop = null; if (r.mr.state !== 'inactive') r.mr.stop(); release(); };

  const finish = async (keep: boolean): Promise<Spoken | null> => {
    const r = rec.current;
    if (!r) return null;
    const dur = Date.now() - r.started;
    const blob = await new Promise<Blob>((ok) => {
      r.mr.onstop = () => ok(new Blob(r.chunks, { type: r.mr.mimeType || MIME || 'audio/webm' }));
      if (r.mr.state !== 'inactive') r.mr.stop(); else ok(new Blob(r.chunks));
    });
    release();
    if (dur < 700) { toast('Zu kurz. Halte die Aufnahme etwas länger.'); return null; }
    setBusy(true);
    try {
      const res = await call<Spoken>('POST', `/agents/${agentId}/voice`, { data: await blobData(blob), ms: dur, keep });
      return res;
    } catch (e: any) { toast(e?.message ?? 'Die Sprachnachricht hat nicht geklappt.'); return null; }
    finally { setBusy(false); }
  };

  return { on, busy, ms, levels, start, cancel, finish };
}

/** Leiste im Composer, solange aufgenommen wird. */
export function RecordBar({ ms, levels, canSend, who, onCancel, onText, onSend }: { ms: number; levels: number[]; canSend: boolean; who: string; onCancel: () => void; onText: () => void; onSend: () => void }) {
  const bars = [...Array(Math.max(0, 48 - levels.length)).fill(0), ...levels];
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      // Tasten in Feldern, Menüs und auf Knöpfen gehören denen: Enter auf „Als Text“ soll nicht senden.
      if (e.defaultPrevented || e.isComposing || typing(e)) return;
      if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
      else if (e.key === 'Enter' && !e.shiftKey && canSend && !(e.target as HTMLElement | null)?.closest?.('button, a')) { e.preventDefault(); onSend(); }
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  });
  return (
    <div className="rec-bar" role="status" aria-label="Sprachnachricht wird aufgenommen">
      <button className="mini lg" title="Verwerfen (Esc)" aria-label="Aufnahme verwerfen" onClick={onCancel}><Icon n="trash" size={16} /></button>
      <span className="rec-dot" aria-hidden="true" />
      <time className="rec-time">{mmss(ms)}</time>
      <span className="rec-wave" aria-hidden="true">{bars.map((l, i) => <i key={i} style={{ height: `${Math.max(8, l * 100)}%` }} />)}</span>
      <button className="btn ghost small" title="Verschriften und ins Eingabefeld setzen, ohne zu senden" onClick={onText}>Als Text</button>
      <button className="round relief" aria-label="Sprachnachricht senden" title={canSend ? 'Senden (Enter)' : `Erst wenn ${who} fertig ist`} disabled={!canSend} onClick={onSend}><Icon n="send" size={17} /></button>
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

/** Abspieler für eine Sprachnachricht. Lädt das Audio erst beim ersten Abspielen (mit Anmeldung). */
export function VoiceNote({ agentId, path, ms }: { agentId: string; path: string; ms: number }) {
  const [state, setState] = useState<'idle' | 'loading' | 'playing' | 'paused'>('idle');
  const [pos, setPos] = useState(0);
  const [len, setLen] = useState(ms / 1000);
  const audio = useRef<HTMLAudioElement | null>(null);
  const url = useRef<string | null>(null);
  const bars = useRef(shape(path, 40)).current;
  useEffect(() => () => { audio.current?.pause(); if (url.current) URL.revokeObjectURL(url.current); }, []);

  const load = async () => {
    const r = await fetch(`/api/agents/${agentId}/raw?path=${encodeURIComponent(path)}`, { headers: await authHeaders() });
    if (!r.ok) throw new Error();
    url.current = URL.createObjectURL(await r.blob());
    const a = new Audio(url.current);
    a.ontimeupdate = () => setPos(a.currentTime);
    a.onloadedmetadata = () => { if (isFinite(a.duration) && a.duration > 0) setLen(a.duration); };
    a.onended = () => { setState('paused'); setPos(0); };
    a.onpause = () => setState((s) => (s === 'playing' ? 'paused' : s));
    a.onplay = () => setState('playing');
    audio.current = a;
    return a;
  };
  const toggle = async () => {
    try {
      if (state === 'loading') return;
      if (state === 'playing') { audio.current?.pause(); return; }
      let a = audio.current;
      if (!a) { setState('loading'); a = await load(); }
      if (VoiceNote.current !== a) VoiceNote.current?.pause();
      VoiceNote.current = a;
      await a.play();
    } catch { setState('idle'); toast('Die Sprachnachricht ließ sich nicht abspielen.'); }
  };
  const seek = (e: ReactMouseEvent<HTMLSpanElement>) => {
    const a = audio.current;
    if (!a || !len) return;
    const b = e.currentTarget.getBoundingClientRect();
    a.currentTime = Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)) * len;
    setPos(a.currentTime);
  };
  const done = len ? pos / len : 0;
  return (
    <div className="voice-note">
      <button className="vn-play" aria-label={state === 'playing' ? 'Pause' : 'Sprachnachricht abspielen'} onClick={toggle}>
        {state === 'loading' ? <i className="spin" /> : <Icon n={state === 'playing' ? 'pause' : 'play'} size={15} />}
      </button>
      <span className="vn-wave" onClick={seek} aria-hidden="true">
        {bars.map((h, i) => <i key={i} className={i / bars.length < done ? 'on' : ''} style={{ height: `${h * 100}%` }} />)}
      </span>
      <time className="vn-time">{mmss((state === 'idle' ? len : state === 'paused' && !pos ? len : pos) * 1000)}</time>
    </div>
  );
}
/** Es spielt immer nur eine Sprachnachricht. */
VoiceNote.current = null as HTMLAudioElement | null;
