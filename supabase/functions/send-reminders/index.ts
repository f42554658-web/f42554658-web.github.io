// Sends the reminders whose time has come. Called every minute by pg_cron.
// The push key pair lives in push_config and is created here on the first run, so
// no key is ever copied by hand. Supabase injects the service role key.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");

type Config = { public_key: string; private_key: string; cron_secret: string };

// The app calls the welcome branch straight from the browser, so the response has to be
// readable cross-origin and the preflight has to be answered.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...CORS } });
}

async function config(): Promise<Config> {
  const got = await db.from("push_config").select("public_key, private_key, cron_secret").eq("id", 1).maybeSingle();
  if (got.data) return got.data as Config;
  const keys = webpush.generateVAPIDKeys();
  const row = { id: 1, public_key: keys.publicKey, private_key: keys.privateKey, cron_secret: crypto.randomUUID().replace(/-/g, "") };
  const made = await db.from("push_config").insert(row).select("public_key, private_key, cron_secret").single();
  if (made.error || !made.data) throw new Error(`push_config: ${made.error?.message ?? "insert failed"}`);
  return made.data as Config;
}

/** Today's date and time on the phone's own clock, as zero-padded strings. */
function nowIn(tz: string): { day: string; hhmm: string } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return { day: `${get("year")}-${get("month")}-${get("day")}`, hhmm: `${get("hour") === "24" ? "00" : get("hour")}:${get("minute")}` };
}

function minutesAgo(hhmm: string, minutes: number): string {
  const [h, m] = hhmm.split(":").map(Number);
  const total = (h * 60 + m - minutes + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** The greeting a device gets the moment notifications are turned on. */
const WELCOME = {
  title: "\u0623\u0647\u0644\u0627\u064b \u0628\u064a\u0643 \ud83d\udc4b",
  body: "\u0627\u0644\u0625\u0634\u0639\u0627\u0631\u0627\u062a \u0627\u062a\u0641\u0639\u0644\u062a. \u0647\u0641\u0643\u0651\u0631\u0643 \u0628\u0645\u0647\u0627\u0645\u0643 \u0648\u0628\u062e\u0637\u0629 \u0627\u0644\u0645\u0630\u0627\u0643\u0631\u0629\u060c \u0648\u0647\u0628\u0639\u062a\u0644\u0643 \u062a\u0646\u0628\u064a\u0647 \u0644\u0648 \u0641\u064a\u0647 \u062d\u0627\u062c\u0629 \u0645\u0633\u062a\u0646\u064a\u0627\u0643.",
  url: "/plan",
  tag: "welcome",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const cfg = await config();
  webpush.setVapidDetails("mailto:studley@example.com", cfg.public_key, cfg.private_key);

  // The app asks for its own greeting right after the toggle is turned on. It proves it owns
  // the device row with the device's own secret, so no key ever leaves the server.
  const asked = await req.json().catch(() => null);
  if (asked && (asked as { welcome?: boolean }).welcome) {
    const { device_id, secret } = asked as { device_id?: string; secret?: string };
    if (!device_id || !secret) return json({ ok: false, error: "missing device" }, 400);
    const got = await db
      .from("push_subscriptions")
      .select("endpoint, p256dh, auth")
      .eq("device_id", device_id)
      .eq("secret", secret)
      .eq("enabled", true)
      .maybeSingle();
    if (got.error) return json({ ok: false, error: got.error.message }, 500);
    if (!got.data) return json({ ok: false, error: "no device" }, 404);
    try {
      await webpush.sendNotification(
        { endpoint: got.data.endpoint, keys: { p256dh: got.data.p256dh, auth: got.data.auth } },
        JSON.stringify(WELCOME),
      );
      return json({ ok: true, sent: 1, sample: WELCOME });
    } catch (e) {
      return json({ ok: false, error: String(e) }, 502);
    }
  }

  if (req.headers.get("x-cron-secret") !== cfg.cron_secret) return json({ error: "forbidden" }, 403);

  const subs = await db.from("push_subscriptions").select("device_id, secret, endpoint, p256dh, auth, tz").eq("enabled", true);
  if (subs.error) return json({ error: subs.error.message }, 500);

  let sent = 0;
  let skipped = 0;
  let last: { title: string; body: string } | null = null;
  for (const sub of subs.data ?? []) {
    const tz = sub.tz || "Africa/Cairo";
    const now = nowIn(tz);
    const due = await db
      .from("push_reminders")
      .select("id, at, text, minutes, secret, batch, created_at")
      .eq("device_id", sub.device_id)
      .eq("day", now.day)
      .eq("sent", false)
      .lte("at", now.hhmm)
      .gte("at", minutesAgo(now.hhmm, 20))
      .order("created_at", { ascending: false });
    if (due.error) {
      skipped += 1;
      continue;
    }
    const rows = due.data ?? [];
    // Only the newest plan the phone sent, and only rows carrying this device's own secret.
    const newest = rows.length ? rows[0].batch : "";
    for (const r of rows) {
      if (r.batch !== newest || r.secret !== sub.secret) {
        skipped += 1;
        continue;
      }
      // Arabic as escapes: the dashboard editor has mangled non-ASCII source
      // before, and the title comes from the database anyway.
      const body = r.minutes
        ? "\u0648\u0642\u062a \u0627\u0644\u0645\u0647\u0645\u0629 \u0627\u0644\u0622\u0646 - " + r.minutes + " \u062f\u0642\u064a\u0642\u0629"
        : "\u0648\u0642\u062a \u0627\u0644\u0645\u0647\u0645\u0629 \u0627\u0644\u0622\u0646";
      const payload = { title: r.text, body, url: "/plan", tag: `reminder-${r.id}` };
      last = payload;
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify(payload),
        );
        await db.from("push_reminders").update({ sent: true, sent_at: new Date().toISOString() }).eq("id", r.id);
        sent += 1;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode ?? 0;
        if (code === 404 || code === 410) await db.from("push_subscriptions").update({ enabled: false }).eq("device_id", sub.device_id);
        else skipped += 1;
      }
    }
  }
  // The payload comes back so the Arabic can be checked exactly as it was sent.
  return json({ ok: true, sent, skipped, sample: last });
});
