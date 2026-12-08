import { JOB_KEY, setJob } from "@/lib/examstyle";

/**
 * Runs a long job from module scope instead of a page component.
 * A page unmount cannot stop it, and its progress is shown by the global job pill,
 * which lives in the app shell and is visible on every page.
 */
const running = new Set<string>();

/** True when a job for the same page and title is already in flight. */
export function jobRunning(to: string, title: string) {
  return running.has(`${to}::${title}`);
}

export async function runJob<T>(opts: {
  title: string;
  to: string;
  run: (progress: (prog: string) => void) => Promise<T>;
}): Promise<T> {
  // A second tap on the same button must not start the same work twice.
  const key = `${opts.to}::${opts.title}`;
  if (running.has(key)) throw new Error("جاري تنفيذ نفس الشغل بالفعل — استنى لحد ما يخلص.");
  running.add(key);
  const remember = (on: boolean) => {
    try {
      if (on) localStorage.setItem(JOB_KEY, JSON.stringify({ title: opts.title, to: opts.to, at: Date.now() }));
      else localStorage.removeItem(JOB_KEY);
    } catch {
      /* storage full is reported by the job itself, not here */
    }
  };
  remember(true);
  const progress = (prog: string) => setJob({ title: opts.title, prog, to: opts.to });
  setJob({ title: opts.title, prog: "…", to: opts.to });
  try {
    const result = await opts.run(progress);
    setJob({ title: opts.title, prog: "", to: opts.to, done: true });
    return result;
  } catch (e) {
    setJob({ title: opts.title, prog: "", to: opts.to, error: (e as Error).message });
    throw e;
  } finally {
    running.delete(key);
    remember(false);
  }
}
