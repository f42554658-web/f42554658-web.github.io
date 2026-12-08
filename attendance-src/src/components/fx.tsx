import { useEffect, useRef, useState } from "react";

export function Tilt({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (x: number, y: number) => {
    const el = ref.current; if (!el) return;
    const r = el.getBoundingClientRect();
    const rx = ((y - r.top) / r.height - 0.5) * -16, ry = ((x - r.left) / r.width - 0.5) * 16;
    el.style.transform = `perspective(800px) rotateX(${rx}deg) rotateY(${ry}deg)`;
  };
  const reset = () => { if (ref.current) ref.current.style.transform = ""; };
  return (
    <div ref={ref} className={`transition-transform duration-200 will-change-transform ${className}`}
      onMouseMove={(e) => move(e.clientX, e.clientY)} onMouseLeave={reset}
      onTouchMove={(e) => move(e.touches[0].clientX, e.touches[0].clientY)} onTouchEnd={reset}>
      {children}
    </div>
  );
}

export function RollingNumber({ value }: { value: number }) {
  const [v, setV] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = performance.now(), a = from.current, d = 900;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / d), e = 1 - Math.pow(1 - k, 3);
      setV(Math.round(a + (value - a) * e));
      if (k < 1) raf = requestAnimationFrame(step); else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className="tabular-nums">{v}</span>;
}

export function starShower(n = 28) {
  if (typeof document === "undefined") return;
  const wrap = document.createElement("div");
  wrap.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:9999;overflow:hidden";
  for (let i = 0; i < n; i++) {
    const s = document.createElement("span");
    s.textContent = ["✦", "★", "✨", "⭐"][i % 4];
    s.style.cssText = `position:absolute;top:-30px;left:${Math.random() * 100}%;font-size:${14 + Math.random() * 18}px;color:hsl(45 95% 60%);animation:star-fall ${1.4 + Math.random() * 1.4}s ease-in ${Math.random() * 0.5}s forwards`;
    wrap.appendChild(s);
  }
  document.body.appendChild(wrap);
  setTimeout(() => wrap.remove(), 3500);
  try { navigator.vibrate?.(30); } catch { /* noop */ }
}
