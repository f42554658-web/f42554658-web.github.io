// Automatically dismisses the floating preview badge by clicking its close (X)
// button as soon as it appears, so the church UI stays clean on phones.

function findCloseButtons(root: ParentNode): HTMLElement[] {
  const out: HTMLElement[] = [];
  const containers = Array.from(
    root.querySelectorAll<HTMLElement>(
      '[id*="lovable" i], [class*="lovable" i], a[href*="lovable.dev"], a[href*="lovable.app"]',
    ),
  );
  for (const c of containers) {
    const host = c.closest("div") ?? c;
    const btns = Array.from(host.querySelectorAll<HTMLElement>("button, [role='button']"));
    for (const b of btns) {
      const label = (b.getAttribute("aria-label") ?? b.textContent ?? "").toLowerCase();
      if (label.includes("close") || label.includes("dismiss") || label.trim() === "x" || b.querySelector("svg")) {
        out.push(b);
      }
    }
  }
  // dig into shadow roots
  for (const el of Array.from(root.querySelectorAll<HTMLElement>("*"))) {
    if (el.shadowRoot) out.push(...findCloseButtons(el.shadowRoot));
  }
  return out;
}

export function autoDismissBadge() {
  if (typeof window === "undefined") return () => {};
  let done = false;

  const tick = () => {
    if (done) return;
    for (const b of findCloseButtons(document)) {
      try {
        b.click();
        done = true;
      } catch {
        /* ignore */
      }
    }
  };

  tick();
  const interval = window.setInterval(tick, 1200);
  const stop = window.setTimeout(() => window.clearInterval(interval), 20000);
  return () => {
    window.clearInterval(interval);
    window.clearTimeout(stop);
  };
}
