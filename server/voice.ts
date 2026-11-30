/**
 * Voice messages: audio from the browser (webm/opus or mp4/aac) is converted with ffmpeg to mp3 (for playback everywhere)
 * and 16 kHz WAV (for Whisper) and transcribed locally with whisper.cpp. The audio doesn't leave the server.
 *
 * Set up by deploy/setup.sh under /opt/whisper. For other locations:
 * TEAMWERK_WHISPER_BIN    whisper-cli (default: /opt/whisper/bin/whisper-cli, otherwise from the PATH)
 * TEAMWERK_WHISPER_MODEL  ggml model (default: /opt/whisper/models/current.bin)
 * TEAMWERK_WHISPER_LANG   language, e.g. de, en or auto (default: language of the request or the team)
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
/** Without TEAMWERK_WHISPER_LANG, the language of the request or the team. */
const whisperLang = () => process.env.TEAMWERK_WHISPER_LANG?.trim() || currentLang();
const THREADS = String(Math.max(1, Math.min(8, os.cpus().length)));
/** Longest recording that is accepted. The UI stops before that. */
export const MAX_VOICE_MS = 5 * 60_000;

const run = (cmd: string, args: string[], timeout: number) => new Promise<string>((ok, fail) => {
  execFile(cmd, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
    if (err) {
      const e: any = err;
      fail(new Error(e.code === 'ENOENT' ? `ENOENT:${cmd}` : e.killed ? 'timeout' : (String(stderr).trim().split('\n').slice(-3).join(' ') || e.message)));
    } else ok(String(stdout));
  });
});

/** What is missing for voice messages to work. null = everything there. */
export function voiceMissing(): string | null {
  if (!fs.existsSync(MODEL)) return t('Das Whisper-Modell fehlt ({model}).', { model: MODEL });
  return null;
}

/* Whisper uses all cores. Several messages at the same time are transcribed one after another. */
let chain: Promise<unknown> = Promise.resolve();
const queued = <T>(f: () => Promise<T>): Promise<T> => { const p = chain.then(f, f); chain = p.catch(() => {}); return p; };

/**
 * Speed: greedy instead of beam search (-bs 1 -bo 1) and a smaller audio window (-ac) for short recordings.
 * Otherwise Whisper always computes a full 30 s window (1500 steps), even for 5 s of speech.
 * Measured on the VPS (4 vCPU): 5 s message 6.4 s → 1.8 s, 20 s → 10.7 s → 5 s, same text.
 * Above 28 s the window stays full, because -ac applies to every 30 s chunk.
 */
function speedArgs(wav: string): string[] {
  const args = ['-bs', '1', '-bo', '1'];
  let sec = Infinity;
  try { sec = (fs.statSync(wav).size - 44) / 32_000; } catch { /* full window */ } // 16 kHz, 16 bit, mono
  if (sec + 2 < 30) args.push('-ac', String(Math.max(256, Math.ceil(((sec + 2) / 30) * 1500 / 64) * 64)));
  return args;
}

/** Real length of a 16 kHz, 16 bit mono WAV in ms (from its size, not from what the browser claims). */
export const wavMs = (bytes: number) => Math.max(0, Math.round(((bytes - 44) / 32_000) * 1000));

/** Converts input into out (mp3) and returns the text and the real length. Throws with a message for the UI. */
export async function transcribe(input: string, out: string): Promise<{ text: string; ms: number }> {
  const missing = voiceMissing();
  if (missing) throw new Error(t('Sprachnachrichten sind auf diesem Server noch nicht eingerichtet. {missing} Einrichten mit deploy/setup.sh.', { missing }));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-voice-'));
  const wav = path.join(tmp, randomBytes(6).toString('hex') + '.wav');
  try {
    try {
      // -t: ffmpeg reads at most a little more than the limit, however long the file claims to be.
      await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-t', String(MAX_VOICE_MS / 1000 + 2), '-i', input,
        '-map', '0:a:0', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '64k', out,
        '-map', '0:a:0', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav], 60_000);
    } catch (e: any) {
      throw new Error(String(e.message).startsWith('ENOENT') ? t('ffmpeg fehlt auf dem Server. Einrichten mit deploy/setup.sh.') : t('Die Aufnahme ließ sich nicht lesen.'));
    }
    let ms = 0;
    try { ms = wavMs(fs.statSync(wav).size); } catch { /* checked below */ }
    if (ms > MAX_VOICE_MS + 1000) throw new Error(t('Höchstens {n} Minuten pro Sprachnachricht.', { n: MAX_VOICE_MS / 60_000 }));
    let txt: string;
    try {
      txt = await queued(() => run(BIN, ['-m', MODEL, '-f', wav, '-l', whisperLang(), '-t', THREADS, '-nt', '-np', ...speedArgs(wav)], 5 * 60_000));
    } catch (e: any) {
      const m = String(e.message);
      throw new Error(m.startsWith('ENOENT') ? t('whisper.cpp fehlt auf dem Server. Einrichten mit deploy/setup.sh.') : m === 'timeout' ? t('Das Verschriften hat zu lange gedauert.') : t('Das Verschriften hat nicht geklappt.'));
    }
    // Whisper marks silence and noises with [BLANK_AUDIO], (Musik) etc.
    const text = txt.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text) throw new Error(t('In der Aufnahme war nichts zu verstehen.'));
    return { text, ms };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * Stores the recording as uploads/sprachnachricht-….mp3 in the working folder and transcribes it.
 * keep=false: only the text is needed, the mp3 gets deleted right away. Throws with a message for humans.
 */
export async function saveVoice(workspace: string, buf: Buffer, keep = true): Promise<{ path?: string; name?: string; text: string; ms: number }> {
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
    const { text, ms } = await transcribe(raw, out);
    if (!keep) { fs.rmSync(out, { force: true }); return { text, ms }; }
    return { path: `uploads/${name}`, name, text, ms };
  } catch (e) {
    fs.rmSync(out, { force: true });
    throw e;
  } finally { fs.rmSync(raw, { force: true }); }
}
