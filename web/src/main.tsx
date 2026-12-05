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
import './slim.css';
import './slim-chat.css';
import './pluesch.css';
import './calm.css';
import './sparkle';
import { t } from './i18n';

/** Catches render errors so that at least a message shows instead of a black screen. */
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
// New build on the server: open windows load it themselves as soon as it doesn't get in the way (fresh.ts).
startFreshCheck();
// /app/tray is the menu bar window of the desktop app (desktop/), everything else is the app.
const tray = location.pathname.startsWith('/app/tray');
if (tray) document.documentElement.classList.add('tw-tray');
// g2 colours from the start, also for sign-in and the menu bar window (App.tsx additionally sets .g2m when narrow).
document.documentElement.classList.add('g2');
// /oauth/authorize: Claude wants to connect (server/mcp.ts). Sign in first, then allow.
const consent = location.pathname === '/oauth/authorize';
// iOS only shows :active (feedback on tap) if a touchstart listener is attached somewhere.
addEventListener('touchstart', () => {}, { passive: true });
createRoot(document.getElementById('root')!).render(<Crash>{tray ? <TrayRoot /> : consent ? <AuthGate><ClaudeConsent /></AuthGate> : <AuthGate><App /></AuthGate>}</Crash>);
