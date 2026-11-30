import { useCallback, useRef, useState } from 'react';

interface State<T> {
  past: T[];
  present: T;
  future: T[];
}

const LIMIT = 100;
/** Edits to the same control within this window merge into one undo step (slider drags, typing). */
const COALESCE_MS = 700;

/**
 * Undo/redo for an editor draft. `set(next, key)` records a step; consecutive edits with the same `key` inside
 * COALESCE_MS become one step, so dragging a slider is a single undo.
 */
export function useHistory<T>(initial: T) {
  const [s, setS] = useState<State<T>>({ past: [], present: initial, future: [] });
  const last = useRef<{ key: string; at: number } | null>(null);

  const set = useCallback((next: T | ((prev: T) => T), key = '') => {
    setS((cur) => {
      const value = typeof next === 'function' ? (next as (p: T) => T)(cur.present) : next;
      if (Object.is(value, cur.present)) return cur;
      const now = Date.now();
      const merge = !!key && last.current?.key === key && now - last.current.at < COALESCE_MS && cur.past.length > 0;
      last.current = { key, at: now };
      return { past: merge ? cur.past : [...cur.past, cur.present].slice(-LIMIT), present: value, future: [] };
    });
  }, []);

  /** Replace the draft without recording history (initial load, after save). */
  const reset = useCallback((value: T) => {
    last.current = null;
    setS({ past: [], present: value, future: [] });
  }, []);

  const undo = useCallback(() => {
    last.current = null;
    setS((cur) => (cur.past.length ? { past: cur.past.slice(0, -1), present: cur.past[cur.past.length - 1]!, future: [cur.present, ...cur.future] } : cur));
  }, []);
  const redo = useCallback(() => {
    last.current = null;
    setS((cur) => (cur.future.length ? { past: [...cur.past, cur.present], present: cur.future[0]!, future: cur.future.slice(1) } : cur));
  }, []);

  return { value: s.present, set, reset, undo, redo, canUndo: s.past.length > 0, canRedo: s.future.length > 0 };
}
