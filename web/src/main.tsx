import { startFreshCheck } from './fresh';
import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/schibsted-grotesk';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './styles.css';
import './analytics';
import { App } from './App';
import { initAuth } from './auth';
import { AuthGate } from './login';
import { TrayRoot } from './tray';
import { ClaudeConsent } from './claude';
import '@fontsource-variable/inter';
import './glut.css';
import './fields.css';
import './mobile.css';
import './aurora.css';
import './g2.css';
import './pluesch.css';
import './sparkle';
import { t } from './i18n';

/** Fängt Renderfehler ab, damit statt eines schwarzen Bildschirms wenigstens eine Meldung kommt. */
class Crash extends Component<{ children: ReactNode }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  componentDidCatch(err: Error) { console.error('Plush ist abgestürzt:', err); }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div className="boot">
        <p>{t('Hier ist etwas schiefgegangen. Läuft der Server mit dem neuesten Stand? Sonst neu starten.')}</p>
        <p className="faint small mono">{this.state.err.message}</p>
        <button className="btn small" onClick={() => location.reload()}>{t('Neu laden')}</button>
      </div>
    );
  }
}

void initAuth();
// Neuer Build auf dem Server: offene Fenster laden ihn selbst, sobald es nicht stört (fresh.ts).
startFreshCheck();
// /app/tray ist das Menüleisten-Fenster der Desktop-App (desktop/), alles andere die App.
const tray = location.pathname.startsWith('/app/tray');
if (tray) document.documentElement.classList.add('tw-tray');
// g2-Farben von Anfang an, auch für Anmeldung und Menüleisten-Fenster (App.tsx setzt schmal zusätzlich .g2m).
document.documentElement.classList.add('g2');
// /oauth/authorize: Claude will sich verbinden (server/mcp.ts). Erst anmelden, dann erlauben.
const consent = location.pathname === '/oauth/authorize';
// iOS zeigt :active (Rückmeldung beim Antippen) nur, wenn irgendwo ein touchstart-Lauscher hängt.
addEventListener('touchstart', () => {}, { passive: true });
createRoot(document.getElementById('root')!).render(<Crash>{tray ? <TrayRoot /> : consent ? <AuthGate><ClaudeConsent /></AuthGate> : <AuthGate><App /></AuthGate>}</Crash>);
