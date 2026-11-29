/**
 * Selbst gehostet: Gibt es auf ghcr.io ein neueres Image? (Hinweis „Neue Version verfügbar“ für Admins.)
 *
 * Das Image trägt seine Version als PLUSH_VERSION (Commit, gesetzt von .github/workflows/images.yml) und als
 * Label org.opencontainers.image.revision. Hier wird alle 6 Stunden das Label von :latest gelesen (ohne Anmeldung,
 * die Pakete sind öffentlich). Unterscheidet es sich, gibt es ein Update. Es geht nichts über den Kunden nach außen
 * außer dieser Abfrage bei ghcr.io. Ohne Image-Version (lokal, gemeinsamer Server) ist alles aus.
 */
import { SELFHOST } from './selfhost.ts';

const REPO = process.env.PLUSH_UPDATE_REPO || 'leox3s-ctrl/plush';
export const VERSION = (process.env.PLUSH_VERSION ?? '').trim();
const ON = SELFHOST && !!VERSION && VERSION !== 'dev' && process.env.PLUSH_UPDATE_CHECK !== '0';
const ARCH = process.arch === 'arm64' ? 'arm64' : 'amd64';
const ACCEPT = ['application/vnd.oci.image.index.v1+json', 'application/vnd.docker.distribution.manifest.list.v2+json', 'application/vnd.oci.image.manifest.v1+json', 'application/vnd.docker.distribution.manifest.v2+json'].join(', ');

export type UpdateInfo = { on: boolean; current: string; latest?: string; latestAt?: string; available: boolean; checkedAt?: number };
let info: UpdateInfo = { on: ON, current: VERSION, available: false };
export const updateInfo = () => info;

async function latestRevision(): Promise<{ revision?: string; created?: string }> {
  const get = (url: string, headers: Record<string, string> = {}) => fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  const tok = ((await (await get(`https://ghcr.io/token?scope=repository:${REPO}:pull`)).json()) as { token?: string }).token;
  if (!tok) throw new Error('kein Token');
  const auth = { authorization: `Bearer ${tok}`, accept: ACCEPT };
  let m = (await (await get(`https://ghcr.io/v2/${REPO}/manifests/latest`, auth)).json()) as { manifests?: { digest: string; platform?: { os?: string; architecture?: string } }[]; config?: { digest: string } };
  if (m.manifests) {
    const pick = m.manifests.find((x) => x.platform?.os === 'linux' && x.platform?.architecture === ARCH);
    if (!pick) throw new Error(`kein Image für ${ARCH}`);
    m = (await (await get(`https://ghcr.io/v2/${REPO}/manifests/${pick.digest}`, auth)).json()) as typeof m;
  }
  if (!m.config?.digest) throw new Error('kein Config-Blob');
  const cfg = (await (await get(`https://ghcr.io/v2/${REPO}/blobs/${m.config.digest}`, { authorization: `Bearer ${tok}` })).json()) as { created?: string; config?: { Labels?: Record<string, string>; Env?: string[] } };
  const revision = cfg.config?.Labels?.['org.opencontainers.image.revision'] ?? cfg.config?.Env?.find((e) => e.startsWith('PLUSH_VERSION='))?.slice(14);
  return { revision, created: cfg.created };
}

export async function checkUpdate() {
  if (!ON) return info;
  try {
    const { revision, created } = await latestRevision();
    info = { on: true, current: VERSION, latest: revision, latestAt: created, available: !!revision && revision !== 'dev' && revision !== VERSION, checkedAt: Date.now() };
    if (info.available) console.log(`Neue Plush-Version verfügbar (${revision?.slice(0, 7)}). Aktualisieren: plush update`);
  } catch (e) {
    console.warn('Update-Prüfung:', (e as Error).message);
  }
  return info;
}

export function startUpdateCheck() {
  if (!ON) return;
  setTimeout(() => void checkUpdate(), 30_000);
  setInterval(() => void checkUpdate(), 6 * 3600_000).unref();
}
