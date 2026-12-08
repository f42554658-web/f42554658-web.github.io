// Push reminders. The phone asks for permission, subscribes, and the subscription
// plus the plan's task times go into Supabase, so a scheduled function can push at
// the task's start time even when the app is closed.
const BASE = ((import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ?? "").replace(/\/+$/, "");
const ANON = (import.meta.env["VITE_SUPABASE_ANON_KEY"] as string | undefined) ?? "";

/** True only when the Supabase project is wired up; without it the card stays hidden. */
export const pushConfigured = Boolean(BASE && ANON);

const DEVICE_KEY = "studley.device";
const SECRET_KEY = "studley.deviceSecret";

/** This device's own random secret. The sender only acts on rows carrying it. */
function deviceSecret(): string {
  let secret = "";
  try {
    secret = localStorage.getItem(SECRET_KEY) ?? "";
  } catch {
    /* private mode */
  }
  if (!secret) {
    secret = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
    try {
      localStorage.setItem(SECRET_KEY, secret);
    } catch {
      /* ignore */
    }
  }
  return secret;
}

function deviceId(): string {
  let id = "";
  try {
    id = localStorage.getItem(DEVICE_KEY) ?? "";
  } catch {
    /* private mode */
  }
  if (!id) {
    id = crypto.randomUUID();
    try {
      localStorage.setItem(DEVICE_KEY, id);
    } catch {
      /* ignore */
    }
  }
  return id;
}

function headers(extra: Record<string, string> = {}): Record<string, string> {
  return { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json", ...extra };
}

function tz(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Cairo";
}

/** "ok" when this browser can show reminders, otherwise the reason it cannot. */
export function pushSupport(): "ok" | "no-push" | "ios-install" {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "no-push";
  // On iPhone and iPad a web push only arrives for a site added to the Home Screen.
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
  return ios && !standalone ? "ios-install" : "ok";
}

function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** The public half of the push key pair. The function makes it; the phone only reads it. */
async function vapidPublicKey(): Promise<string> {
  const fromEnv = (import.meta.env["VITE_VAPID_PUBLIC_KEY"] as string | undefined) ?? "";
  if (fromEnv) return fromEnv;
  const r = await fetch(`${BASE}/rest/v1/push_public?id=eq.1&select=public_key`, { headers: headers() });
  if (!r.ok) return "";
  const rows = (await r.json()) as { public_key?: string }[];
  return rows[0]?.public_key ?? "";
}

export async function remindersOn(): Promise<boolean> {
  if (!pushConfigured || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return false;
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  return Boolean(sub) && Notification.permission === "granted";
}

/** Turns reminders on for this device and returns what happened. */
export async function enableReminders(): Promise<string> {
  if (!pushConfigured) return "no-config";
  const support = pushSupport();
  if (support !== "ok") return support;
  const key = await vapidPublicKey();
  if (!key) return "no-key";
  if ((await Notification.requestPermission()) !== "granted") return "denied";
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
  const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  // Plain insert, never an upsert: an upsert makes PostgREST ask for SELECT on the
  // table, and this table must never be readable by the app. A repeat tap answers
  // 409, which simply means this device is already registered.
  const r = await fetch(`${BASE}/rest/v1/push_subscriptions`, {
    method: "POST",
    headers: headers({ Prefer: "return=minimal" }),
    body: JSON.stringify([
      { device_id: deviceId(), secret: deviceSecret(), endpoint: json.endpoint, p256dh: json.keys?.p256dh, auth: json.keys?.auth, tz: tz(), ua: navigator.userAgent.slice(0, 200), enabled: true },
    ]),
  });
  if (r.ok || r.status === 409) {
    // A device that has just turned reminders on gets one greeting, right away.
    void sendWelcome();
    return "on";
  }
  // Say exactly what the server said, so a failure is readable on the phone.
  const why = await r.text().catch(() => "");
  return `save-${r.status}${why ? `: ${why.slice(0, 120)}` : ""}`;
}

/** Asks the sender for the welcome push for this device. A failure here is never shown. */
export async function sendWelcome(): Promise<void> {
  try {
    await fetch(`${BASE}/functions/v1/send-reminders`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ welcome: true, device_id: deviceId(), secret: deviceSecret() }),
    });
  } catch {
    /* the greeting is a nicety, not a requirement */
  }
}

export async function disableReminders(): Promise<void> {
  if (!pushConfigured) return;
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (sub) await sub.unsubscribe().catch(() => undefined);
  await fetch(`${BASE}/rest/v1/push_subscriptions?device_id=eq.${encodeURIComponent(deviceId())}`, {
    method: "DELETE",
    headers: headers({ Prefer: "return=minimal" }),
  }).catch(() => undefined);
}

type Task = { text: string; minutes: number; start?: string; done?: boolean };

/** Copies the plan's upcoming task times up, so a reminder can arrive with the app closed. */
export async function syncReminders(plan: { date: string; tasks: Task[] }[]): Promise<void> {
  if (!pushConfigured) return;
  if (!(await remindersOn())) return;
  const id = deviceId();
  const secret = deviceSecret();
  const batch = crypto.randomUUID();
  const rows: Record<string, unknown>[] = [];
  for (const d of plan) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) continue;
    for (const t of Array.isArray(d.tasks) ? d.tasks : []) {
      if (t.done || !/^\d{1,2}:\d{2}$/.test(t.start ?? "")) continue;
      const [h, m] = String(t.start).split(":").map(Number);
      rows.push({
        device_id: id,
        secret,
        batch,
        day: d.date,
        at: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`,
        text: t.text.slice(0, 300),
        minutes: t.minutes || 30,
        tz: tz(),
      });
    }
  }
  // A new batch replaces the old one: the sender only reads the newest, so an edit
  // never leaves a stale push behind. The app cannot delete rows, by design.
  if (!rows.length) return;
  await fetch(`${BASE}/rest/v1/push_reminders`, {
    method: "POST",
    headers: headers({ Prefer: "return=minimal" }),
    body: JSON.stringify(rows),
  }).catch(() => undefined);
}
