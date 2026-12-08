import { setJob } from "@/lib/examstyle";

/**
 * Runs a long job from module scope instead of a page component.
 * A page unmount cannot stop it, and its progress is shown by the global job pill,
 * which lives in the app shell and is visible on every page.
 */
export async function runJob<T>(opts: {
  title: string;
  to: string;
  run: (progress: (prog: string) => void) => Promise<T>;
}): Promise<T> {
  const progress = (prog: string) => setJob({ title: opts.title, prog, to: opts.to });
  setJob({ title: opts.title, prog: "…", to: opts.to });
  try {
    const result = await opts.run(progress);
    setJob({ title: opts.title, prog: "", to: opts.to, done: true });
    return result;
  } catch (e) {
    setJob({ title: opts.title, prog: "", to: opts.to, error: (e as Error).message });
    throw e;
  }
}
