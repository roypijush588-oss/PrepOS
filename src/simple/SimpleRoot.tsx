import { useState } from 'react';
import App from '../App';
import SimpleApp from './SimpleApp';

const MODE_KEY = 'prepos-ui-mode';
type Mode = 'simple' | 'classic';

function readMode(): Mode {
  try { return localStorage.getItem(MODE_KEY) === 'classic' ? 'classic' : 'simple'; } catch { return 'simple'; }
}

export default function SimpleRoot() {
  const [mode, setMode] = useState<Mode>(readMode);
  const changeMode = (next: Mode) => {
    try { localStorage.setItem(MODE_KEY, next); } catch { /* private mode — still switch for this session */ }
    setMode(next);
  };
  return mode === 'simple' ? <SimpleApp onOpenClassic={() => changeMode('classic')} /> : <App onOpenSimple={() => changeMode('simple')} />;
}
