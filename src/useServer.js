import { useCallback, useEffect, useRef, useState } from 'react';
import { getHealth } from './api.js';
import { createServerGate, markAiUnavailable } from './lib/serverWake.js';

/**
 * Is the API awake? Pings `/api/health` on load (the free host may be asleep), and again before a
 * request if the last answer is old enough that the host may have gone back to sleep.
 * `ready()` resolves with the health once the server answers — uploads and quizzes wait on it.
 * `state`: 'checking' | 'waking' (no answer within 3 s) | 'ready' | 'down' (gave up).
 */
export function useServer() {
  const [state, setState] = useState('checking');
  const [health, setHealth] = useState(null);
  const gate = useRef(null);
  const watched = useRef(null);

  // Only asynchronous state updates here: it also runs from the mount effect.
  const ready = useCallback(() => {
    gate.current ??= createServerGate(getHealth);
    const p = gate.current.ready(() => setState('waking'));
    if (p !== watched.current) {
      watched.current = p;
      p.then(
        (h) => {
          setHealth(h);
          setState('ready');
        },
        () => setState('down'),
      );
    }
    return p;
  }, []);

  useEffect(() => {
    ready().catch(() => {});
  }, [ready]);

  /** Re-read health (e.g. after a "quota used up" refusal) so the whole page reflects it. */
  const refresh = useCallback(() => {
    getHealth()
      .then(setHealth)
      .catch(() => {});
  }, []);

  // While the AI quota is used up, look again once it resets, so a tab left open unlocks itself.
  // If that check fails (server asleep), re-render anyway: the reset time alone unlocks the page.
  const resetsAt = health?.ai?.available === false ? health.ai.resetsAt : null;
  useEffect(() => {
    if (!resetsAt) return;
    const wait = Math.max(0, Date.parse(resetsAt) - Date.now()) + 2000;
    const timer = setTimeout(() => {
      getHealth()
        .then(setHealth)
        .catch(() => setHealth((h) => ({ ...h })));
    }, wait);
    return () => clearTimeout(timer);
  }, [resetsAt]);

  /** A request was refused because the shared quota is used up: show it everywhere at once. */
  const markUnavailable = useCallback((resetsAt) => {
    setHealth((h) => markAiUnavailable(h, resetsAt));
  }, []);

  return { state, health, ready, refresh, markUnavailable };
}
