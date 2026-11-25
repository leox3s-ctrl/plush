import { createRoot } from 'react-dom/client';
import '@fontsource-variable/schibsted-grotesk';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './styles.css';
import { App } from './App';
import { initAuth } from './auth';
import { AuthGate } from './login';

void initAuth();
createRoot(document.getElementById('root')!).render(<AuthGate><App /></AuthGate>);
