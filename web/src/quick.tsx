import { useRef, useState } from 'react';
import { call, threadOf, mainThreadId, type State, type AgentT } from './api';
import { Bot, Icon } from './ui';
import { go, act } from './bus';
import './quick.css';

/** Ein Ziel für die Schnell-Eingabe: ein Gespräch mit einem Agenten oder ein Gruppenchat. */
type Target = { key: string; to: string; label: string; sub: string; agent?: AgentT; agentId?: string; threadId?: string; groupId?: string };

/** Die Chats, in die du zuletzt geschrieben hast, neueste zuerst. Ohne Verlauf: das Hauptgespräch der Koordination. */
export function recentChats(s: State, max = 5): Target[] {
  const out: Target[] = [];
  const seen = new Set<string>();
  const mine = (by?: string) => !by || !s.authOn || by === s.me?.name;
  const add = (t: Target | null) => { if (t && !seen.has(t.key) && out.length < max) { seen.add(t.key); out.push(t); } };
  const agentTarget = (agentId: string, threadId: string): Target | null => {
    const a = s.agents.find((x) => x.id === agentId);
    if (!a) return null;
    const main = threadId === mainThreadId(agentId);
    const t = (s.threads ?? []).find((x) => x.id === threadId);
    if (!main && (!t || t.groupId)) return null;
    return { key: 'a:' + threadId, to: `a/${a.id}${main || t?.main ? '' : '/' + threadId}`, label: a.name, sub: main || t?.main ? 'Hauptgespräch' : t!.title, agent: a, agentId: a.id, threadId };
  };
  for (let i = s.messages.length - 1; i >= 0 && out.length < max; i--) {
    const m = s.messages[i];
    if (m.from !== 'user' || !mine(m.by)) continue;
    if (m.groupId) {
      const g = (s.groups ?? []).find((x) => x.id === m.groupId);
      if (g) add({ key: 'g:' + g.id, to: 'g/' + g.id, label: g.title, sub: 'Gruppenchat', groupId: g.id });
    } else add(agentTarget(m.agentId, threadOf(m)));
  }
  const chief = s.agents.find((a) => a.isChief);
  if (chief) add(agentTarget(chief.id, mainThreadId(chief.id)));
  return out;
}

/** Schnell-Eingabe wie eine Befehlspalette: tippen, Enter, und der Text geht in den zuletzt benutzten Chat.
    Mit ↑ und ↓ wählst du einen anderen der letzten Chats. */
export function QuickSend({ s, close }: { s: State; close: () => void }) {
  const [text, setText] = useState('');
  const [i, setI] = useState(0);
  const [busy, setBusy] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const targets = recentChats(s);
  const to = targets[Math.min(i, targets.length - 1)];
  const send = () => {
    const t = text.trim();
    if (!t || !to || busy) return;
    setBusy(true);
    const req = to.groupId
      ? call('POST', `/groups/${to.groupId}/message`, { text: t })
      : call('POST', `/agents/${to.agentId}/message`, { text: t, ...((s.threads ?? []).some((x) => x.id === to.threadId) ? { threadId: to.threadId } : {}) });
    act(req).then((r) => { setBusy(false); if (r === undefined) return; close(); go(to.to); });
  };
  const fit = (el: HTMLTextAreaElement) => { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 180) + 'px'; };
  return (
    <div className="pal" onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="pal-box qs" role="dialog" aria-modal="true" aria-label="Schnell an dein Team schreiben">
        <div className="qs-in">
          <textarea ref={ta} autoFocus rows={1} value={text} placeholder={to ? `Nachricht an ${to.label} …` : 'Nachricht …'} aria-label={to ? `Nachricht an ${to.label}, ${to.sub}` : 'Nachricht'}
            onChange={(e) => { setText(e.target.value); fit(e.target); }}
            onKeyDown={(e) => {
              const n = targets.length;
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
              else if (e.key === 'ArrowDown' && n && !text.includes('\n')) { e.preventDefault(); setI((i + 1) % n); }
              else if (e.key === 'ArrowUp' && n && !text.includes('\n')) { e.preventDefault(); setI((i - 1 + n) % n); }
              else if (e.key === 'Escape') { e.stopPropagation(); close(); }
            }} />
          <button className="round relief" aria-label="Abschicken" title="Abschicken (Enter)" disabled={!text.trim() || busy || !to} onClick={send}><Icon n="send" size={16} /></button>
        </div>
        {targets.length > 0 && (
          <div className="pal-list qs-list" role="listbox" aria-label="Geht an">
            <div className="qs-head">Geht an</div>
            {targets.map((x, j) => (
              <button key={x.key} role="option" aria-selected={j === i} className={j === i ? 'on' : ''} onClick={() => { setI(j); ta.current?.focus(); }}>
                {x.agent ? <Bot color={x.agent.color} seed={x.agent.id} size={22} /> : <span className="pal-ic"><Icon n="chat" size={14} /></span>}
                <b>{x.label}</b><small>{x.sub}</small>
                {j === i ? <Icon n="check" size={14} /> : <span className="qs-gap" />}
              </button>
            ))}
          </div>
        )}
        <div className="qs-foot"><span><kbd>↵</kbd> senden</span><span><kbd>⇧↵</kbd> neue Zeile</span><span><kbd>↑↓</kbd> anderer Chat</span><span><kbd>esc</kbd> zu</span></div>
      </div>
    </div>
  );
}
