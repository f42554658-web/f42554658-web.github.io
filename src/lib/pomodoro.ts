import { useEffect, useRef, useState } from "react";
import { KEYS, readLocal, useLocal } from "./store";

/**
 * Pomodoro state lives in localStorage and is driven by an absolute end time,
 * so the timer keeps running while the student moves between pages.
 */
export type PomoState = { mode: "focus" | "break"; running: boolean; endAt: number; remain: number };

export const POMO_KEY = "studley.pomo";
export const POMO_MS = { focus: 25 * 60 * 1000, break: 5 * 60 * 1000 } as const;

const initial: PomoState = { mode: "focus", running: false, endAt: 0, remain: POMO_MS.focus };

/** Shared across every mounted instance so a finished session is counted once. */
const handled = new Set<number>();

function beep() {
  try {
    const Ctx = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g);
    g.connect(ctx.destination);
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.9);
    o.start();
    o.stop(ctx.currentTime + 1);
    setTimeout(() => void ctx.close(), 1400);
  } catch {
    /* silent */
  }
}

export function usePomodoro() {
  const [st, setSt] = useLocal<PomoState>(POMO_KEY, initial);
  const [count, setCount] = useLocal<number>("studley.pomos", 0);
  const [, setFocus] = useLocal<Record<string, number>>(KEYS.focus, {});
  const [left, setLeft] = useState(POMO_MS.focus);
  const stRef = useRef(st);
  stRef.current = st;

  useEffect(() => {
    const read = () => (st.running ? Math.max(0, st.endAt - Date.now()) : st.remain);
    setLeft(read());
    if (!st.running) return;

    const finish = () => {
      const cur = stRef.current;
      if (handled.has(cur.endAt)) return;
      handled.add(cur.endAt);
      if (cur.mode === "focus") {
        setCount((c) => c + 1);
        const day = new Date().toISOString().slice(0, 10);
        setFocus((f) => ({ ...f, [day]: (f[day] ?? 0) + 25 }));
      }
      const next = cur.mode === "focus" ? "break" : "focus";
      beep();
      setSt({ mode: next, running: true, endAt: Date.now() + POMO_MS[next], remain: POMO_MS[next] });
    };

    const id = setInterval(() => {
      const l = Math.max(0, st.endAt - Date.now());
      setLeft(l);
      if (l <= 0) finish();
    }, 400);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.running, st.endAt, st.remain, st.mode]);

  const start = () => setSt((p) => ({ ...p, running: true, endAt: Date.now() + (p.remain || POMO_MS[p.mode]) }));
  const pause = () => setSt((p) => ({ ...p, running: false, remain: Math.max(0, p.endAt - Date.now()) }));
  const toggle = () => (readLocal<PomoState>(POMO_KEY, initial).running ? pause() : start());
  const reset = () => setSt((p) => ({ mode: p.mode, running: false, endAt: 0, remain: POMO_MS[p.mode] }));
  const switchMode = (mode: PomoState["mode"]) => setSt({ mode, running: false, endAt: 0, remain: POMO_MS[mode] });

  const total = POMO_MS[st.mode];
  return { mode: st.mode, running: st.running, left, total, count, start, pause, toggle, reset, switchMode };
}

export const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};
