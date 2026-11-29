/**
 * Sprachnachrichten: Audio aus dem Browser (webm/opus oder mp4/aac) wird mit ffmpeg zu mp3 (zum Abspielen überall)
 * und 16-kHz-WAV (für Whisper) umgewandelt und lokal mit whisper.cpp verschriftet. Das Audio verlässt den Server nicht.
 *
 * Eingerichtet von deploy/setup.sh unter /opt/whisper. Für andere Orte:
 * TEAMWERK_WHISPER_BIN    whisper-cli (Standard: /opt/whisper/bin/whisper-cli, sonst aus dem PATH)
 * TEAMWERK_WHISPER_MODEL  ggml-Modell (Standard: /opt/whisper/models/current.bin)
 * TEAMWERK_WHISPER_LANG   Sprache, z. B. de, en oder auto (Standard: Sprache der Anfrage bzw. des Teams)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { t, currentLang } from './i18n/index.ts';

const OPT = '/opt/whisper';
const BIN = process.env.TEAMWERK_WHISPER_BIN || (fs.existsSync(`${OPT}/bin/whisper-cli`) ? `${OPT}/bin/whisper-cli` : 'whisper-cli');
const MODEL = process.env.TEAMWERK_WHISPER_MODEL || `${OPT}/models/current.bin`;
/** Ohne TEAMWERK_WHISPER_LANG die Sprache der Anfrage bzw. des Teams. */
const whisperLang = () => process.env.TEAMWERK_WHISPER_LANG?.trim() || currentLang();
const THREADS = String(Math.max(1, Math.min(8, os.cpus().length)));
/** Längste Aufnahme, die angenommen wird. Die Oberfläche hört vorher auf. */
export const MAX_VOICE_MS = 5 * 60_000;

const run = (cmd: string, args: string[], timeout: number) => new Promise<string>((ok, fail) => {
  execFile(cmd, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
    if (err) {
      const e: any = err;
      fail(new Error(e.code === 'ENOENT' ? `ENOENT:${cmd}` : e.killed ? 'timeout' : (String(stderr).trim().split('\n').slice(-3).join(' ') || e.message)));
    } else ok(String(stdout));
  });
});

/** Was fehlt, damit Sprachnachrichten gehen. null = alles da. */
export function voiceMissing(): string | null {
  if (!fs.existsSync(MODEL)) return t('Das Whisper-Modell fehlt ({model}).', { model: MODEL });
  return null;
}

/* Whisper belegt alle Kerne. Mehrere Nachrichten gleichzeitig werden nacheinander verschriftet. */
let chain: Promise<unknown> = Promise.resolve();
const queued = <T>(f: () => Promise<T>): Promise<T> => { const p = chain.then(f, f); chain = p.catch(() => {}); return p; };

/**
 * Tempo: Greedy statt Beam-Suche (-bs 1 -bo 1) und bei kurzen Aufnahmen ein kleineres Audiofenster (-ac).
 * Whisper rechnet sonst immer ein volles 30-s-Fenster (1500 Schritte), auch für 5 s Sprache.
 * Gemessen auf dem VPS (4 vCPU): 5-s-Nachricht 6,4 s → 1,8 s, 20 s → 10,7 s → 5 s, Text gleich.
 * Über 28 s bleibt das Fenster voll, weil -ac für jedes 30-s-Stück gilt.
 */
function speedArgs(wav: string): string[] {
  const args = ['-bs', '1', '-bo', '1'];
  let sec = Infinity;
  try { sec = (fs.statSync(wav).size - 44) / 32_000; } catch { /* volles Fenster */ } // 16 kHz, 16 bit, mono
  if (sec + 2 < 30) args.push('-ac', String(Math.max(256, Math.ceil(((sec + 2) / 30) * 1500 / 64) * 64)));
  return args;
}

/** Wandelt input in out (mp3) um und gibt den Text zurück. Wirft mit einer Meldung für die Oberfläche. */
export async function transcribe(input: string, out: string): Promise<string> {
  const missing = voiceMissing();
  if (missing) throw new Error(t('Sprachnachrichten sind auf diesem Server noch nicht eingerichtet. {missing} Einrichten mit deploy/setup.sh.', { missing }));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-voice-'));
  const wav = path.join(tmp, randomBytes(6).toString('hex') + '.wav');
  try {
    try {
      await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-i', input,
        '-map', '0:a:0', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '64k', out,
        '-map', '0:a:0', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav], 60_000);
    } catch (e: any) {
      throw new Error(String(e.message).startsWith('ENOENT') ? t('ffmpeg fehlt auf dem Server. Einrichten mit deploy/setup.sh.') : t('Die Aufnahme ließ sich nicht lesen.'));
    }
    let txt: string;
    try {
      txt = await queued(() => run(BIN, ['-m', MODEL, '-f', wav, '-l', whisperLang(), '-t', THREADS, '-nt', '-np', ...speedArgs(wav)], 5 * 60_000));
    } catch (e: any) {
      const m = String(e.message);
      throw new Error(m.startsWith('ENOENT') ? t('whisper.cpp fehlt auf dem Server. Einrichten mit deploy/setup.sh.') : m === 'timeout' ? t('Das Verschriften hat zu lange gedauert.') : t('Das Verschriften hat nicht geklappt.'));
    }
    // Whisper markiert Stille und Geräusche mit [BLANK_AUDIO], (Musik) usw.
    const text = txt.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text) throw new Error(t('In der Aufnahme war nichts zu verstehen.'));
    return text;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * Legt die Aufnahme als uploads/sprachnachricht-….mp3 im Arbeitsordner ab und verschriftet sie.
 * keep=false: nur der Text wird gebraucht, die mp3 wird gleich wieder gelöscht. Wirft mit einer Meldung für Menschen.
 */
export async function saveVoice(workspace: string, buf: Buffer, keep = true): Promise<{ path?: string; name?: string; text: string }> {
  let dir: string, name: string;
  try {
    fs.mkdirSync(path.join(workspace, 'uploads'), { recursive: true });
    const root = fs.realpathSync(workspace);
    dir = path.join(root, 'uploads');
    if (path.relative(root, fs.realpathSync(dir)) !== 'uploads') throw 0;
    const d = new Date(), p2 = (n: number) => String(n).padStart(2, '0');
    const stem = `sprachnachricht-${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
    name = stem + '.mp3';
    for (let i = 1; fs.existsSync(path.join(dir, name)); i++) name = `${stem}-${i}.mp3`;
    fs.writeFileSync(path.join(dir, `.${name}.in`), buf);
  } catch (e) {
    console.error('[voice] Aufnahme nicht gespeichert:', e);
    throw new Error(t('Die Sprachnachricht konnte nicht gespeichert werden.'));
  }
  const out = path.join(dir, name), raw = path.join(dir, `.${name}.in`);
  try {
    const text = await transcribe(raw, out);
    if (!keep) { fs.rmSync(out, { force: true }); return { text }; }
    return { path: `uploads/${name}`, name, text };
  } catch (e) {
    fs.rmSync(out, { force: true });
    throw e;
  } finally { fs.rmSync(raw, { force: true }); }
}
