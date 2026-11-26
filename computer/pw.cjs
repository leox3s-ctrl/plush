// Browser über die Seitenstruktur: verbindet sich per CDP mit dem sichtbaren Chromium im Container.
// Ein Aufruf pro Aktion (docker exec), Auftrag als JSON auf stdin, Antwort als JSON auf stdout.
// CDP hört nur auf 127.0.0.1 im Container; es verlässt den Rechner des Agenten nie.
'use strict';
const { chromium } = require('playwright-core');
const { spawn } = require('node:child_process');

const CDP = 'http://127.0.0.1:9222';
const MAX_ITEMS = 250;

const out = (o) => { process.stdout.write(JSON.stringify(o)); process.exit(0); };
const fail = (t) => out({ ok: false, text: t });

async function cdpUp() {
  try { const r = await fetch(CDP + '/json/version', { signal: AbortSignal.timeout(800) }); return r.ok; } catch { return false; }
}

/** Startet den Browser, falls er noch nicht läuft (z. B. erster Aufruf nach dem Hochfahren). */
async function ensureBrowser() {
  if (await cdpUp()) return;
  spawn('setsid', ['browser', 'about:blank'], { detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 60; i++) { await new Promise((r) => setTimeout(r, 250)); if (await cdpUp()) return; }
  throw new Error('Der Browser ist nicht gestartet.');
}

/** Der Tab, den man auf dem Bildschirm sieht. */
async function currentPage(browser) {
  const pages = browser.contexts().flatMap((c) => c.pages()).filter((p) => !p.url().startsWith('devtools://'));
  if (!pages.length) return browser.contexts()[0].newPage();
  for (const p of pages.slice().reverse()) {
    try { if (await p.evaluate(() => document.visibilityState === 'visible')) return p; } catch {}
  }
  return pages[pages.length - 1];
}

// Läuft in der Seite: nummeriert sichtbare Bedienelemente (data-tw-ref) und beschreibt sie in einer Zeile.
function snapshot(max) {
  const SEL = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=option],[role=switch],[role=combobox],[role=textbox],[role=searchbox],[contenteditable=""],[contenteditable=true],[onclick]';
  document.querySelectorAll('[data-tw-ref]').forEach((e) => e.removeAttribute('data-tw-ref'));
  const clean = (s, n = 80) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const visible = (e) => {
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const st = getComputedStyle(e);
    return st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0.05;
  };
  const labelOf = (e) => {
    const aria = e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') || '').split(/\s+/).map((id) => document.getElementById(id)?.innerText || '').join(' ');
    const lab = e.labels && e.labels.length ? [...e.labels].map((l) => l.innerText).join(' ') : '';
    return clean(aria) || clean(lab) || clean(e.getAttribute('placeholder')) || (e.tagName === 'SELECT' ? '' : clean(e.innerText)) || clean(e.getAttribute('title')) || clean(e.getAttribute('alt')) || clean(e.querySelector && e.querySelector('img[alt]')?.getAttribute('alt')) || clean(e.getAttribute('name'));
  };
  const roleOf = (e) => {
    const r = e.getAttribute('role'); if (r) return r;
    const t = e.tagName.toLowerCase();
    if (t === 'a') return 'link';
    if (t === 'select') return 'auswahl';
    if (t === 'textarea') return 'textfeld';
    if (t === 'input') {
      const ty = (e.getAttribute('type') || 'text').toLowerCase();
      if (ty === 'checkbox' || ty === 'radio') return ty;
      if (['submit', 'button', 'reset', 'image'].includes(ty)) return 'button';
      return `textfeld (${ty})`;
    }
    if (e.isContentEditable) return 'textfeld';
    return t === 'button' || t === 'summary' ? 'button' : t;
  };
  const lines = []; let n = 0, hidden = 0;
  for (const e of document.querySelectorAll(SEL)) {
    if (!visible(e) || e.closest('[aria-hidden=true]')) continue;
    if (n >= max) { hidden++; continue; }
    n++; e.setAttribute('data-tw-ref', String(n));
    const role = roleOf(e);
    let line = `[${n}] ${role} "${labelOf(e)}"`;
    if (e.tagName === 'A') { const h = e.getAttribute('href') || ''; if (h && !h.startsWith('javascript:')) line += ` → ${clean(h, 60)}`; }
    if (e.tagName === 'SELECT') line += ` = "${clean(e.selectedOptions[0]?.text, 40)}" (Optionen: ${[...e.options].slice(0, 12).map((o) => clean(o.text, 25)).join(' | ')}${e.options.length > 12 ? ' …' : ''})`;
    else if (e.type === 'password') line += e.value ? ' = (ausgefüllt)' : '';
    else if (e.type === 'checkbox' || e.type === 'radio') line += e.checked ? ' ✓' : ' ☐';
    else if ('value' in e && typeof e.value === 'string' && e.value && e.tagName !== 'BUTTON' && e.tagName !== 'A') line += ` = "${clean(e.value, 60)}"`;
    if (e.disabled) line += ' (gesperrt)';
    const r = e.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) line += ' (außerhalb des Bildausschnitts)';
    lines.push(line);
  }
  if (hidden) lines.push(`… und ${hidden} weitere Elemente. Scroll oder nutz browser_text für den Inhalt.`);
  const frames = document.querySelectorAll('iframe').length;
  if (frames) lines.push(`(Die Seite enthält ${frames} eingebettete Rahmen (iframes); deren Inhalt fehlt hier. Dafür screenshot und click nehmen.)`);
  return lines.join('\n');
}

/** Wartet, bis das Dokument geparst ist. Anders als waitForLoadState klappt das auch nach „Zurück“ aus dem Cache. */
async function ready(page) {
  await page.waitForFunction(() => document.readyState !== 'loading', null, { timeout: 6000 }).catch(() => {});
}

async function describe(page) {
  await ready(page);
  const list = await page.evaluate(snapshot, MAX_ITEMS);
  return `Seite: ${await page.title().catch(() => '')}\nAdresse: ${page.url()}\n\n${list || '(keine Bedienelemente gefunden)'}`;
}

async function settle(page) {
  await page.waitForTimeout(400);
  await ready(page);
  await page.waitForTimeout(300);
}

async function main() {
  let job;
  try { job = JSON.parse(require('node:fs').readFileSync(0, 'utf8') || '{}'); } catch { return fail('Ungültiger Auftrag.'); }
  await ensureBrowser();
  const browser = await chromium.connectOverCDP(CDP, { timeout: 10000 });
  let page = await currentPage(browser);
  const el = () => {
    if (!Number.isInteger(job.ref) || job.ref < 1) throw new Error('ref fehlt.');
    return page.locator(`[data-tw-ref="${job.ref}"]`).first();
  };
  const exists = async () => {
    if (!(await el().count())) throw new Error(`Element [${job.ref}] gibt es nicht (mehr). Ruf browser_read erneut auf, die Nummern ändern sich, wenn sich die Seite ändert.`);
  };
  switch (job.action) {
    case 'read':
      return out({ ok: true, text: await describe(page) });
    case 'text': {
      await ready(page);
      const t = await page.evaluate(() => document.body ? document.body.innerText : '');
      const clipped = t.length > 30000 ? t.slice(0, 30000) + `\n… (${t.length - 30000} Zeichen ausgelassen)` : t;
      return out({ ok: true, text: `Seite: ${await page.title().catch(() => '')}\nAdresse: ${page.url()}\n\n${clipped.trim() || '(kein Text)'}` });
    }
    case 'click': {
      await exists();
      const ctx = page.context();
      const popup = ctx.waitForEvent('page', { timeout: 1500 }).catch(() => null);
      await el().click({ timeout: 8000 });
      const fresh = await popup;
      if (fresh) { page = fresh; await page.bringToFront().catch(() => {}); }
      await settle(page);
      return out({ ok: true, text: `Geklickt auf [${job.ref}].${fresh ? ' Ein neuer Tab ist aufgegangen.' : ''}\n\n${await describe(page)}` });
    }
    case 'fill': {
      await exists();
      const target = el();
      const tag = await target.evaluate((e) => e.tagName);
      if (tag === 'SELECT') {
        const want = String(job.text ?? '');
        const options = await target.evaluate((e) => [...e.options].map((o) => ({ label: o.text.trim(), value: o.value })));
        const hit = options.find((o) => o.label === want) || options.find((o) => o.value === want) || options.find((o) => o.label.toLowerCase().includes(want.toLowerCase()));
        if (!hit) return fail(`Option „${want}“ gibt es in [${job.ref}] nicht. Vorhanden: ${options.slice(0, 30).map((o) => o.label).join(' | ')}`);
        await target.selectOption({ value: hit.value }, { timeout: 5000 });
      }
      else await target.fill(String(job.text ?? ''), { timeout: 8000 });
      if (job.submit) { await target.press('Enter'); await settle(page); return out({ ok: true, text: `Ausgefüllt und abgeschickt.\n\n${await describe(page)}` }); }
      return out({ ok: true, text: `[${job.ref}] ausgefüllt.` });
    }
    case 'check': {
      await exists();
      await el().setChecked(job.checked !== false, { timeout: 8000 });
      return out({ ok: true, text: `[${job.ref}] ${job.checked !== false ? 'angehakt' : 'abgehakt'}.` });
    }
    case 'back':
      await page.goBack({ waitUntil: 'commit', timeout: 8000 }).catch(() => {});
      await settle(page);
      return out({ ok: true, text: await describe(page) });
    case 'goto': {
      if (!/^https?:\/\//i.test(String(job.url))) return fail('Nur http(s)-Adressen.');
      await page.goto(String(job.url), { timeout: 30000, waitUntil: 'domcontentloaded' });
      await page.bringToFront().catch(() => {});
      await settle(page);
      if (job.brief) return out({ ok: true, text: `Geöffnet: ${await page.title().catch(() => '')}\nAdresse: ${page.url()}` });
      return out({ ok: true, text: await describe(page) });
    }
    default:
      return fail('Unbekannte Aktion.');
  }
}

main().catch((e) => fail(String(e && e.message || e).split('\n')[0].slice(0, 500)));
