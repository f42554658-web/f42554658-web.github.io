// Data clients for portal_data / portal_messages.
// Every request carries the x-portal-password header that the database
// policies check; without a valid header the server denies the request.
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { getActivePortal, getPortalPassword, getMasterPassword } from "./portals";

const URL = import.meta.env.VITE_SUPABASE_URL as string;
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

/** Password the user typed to unlock the current portal (cached locally on unlock). */
export function currentPortalPassword(): string | null {
  const p = getActivePortal();
  return p ? getPortalPassword(p) : null;
}

function makeClient(storageKey: string, password: () => string | null) {
  const fetchWithPassword: typeof fetch = (input, init) => {
    const headers = new Headers(init?.headers);
    if (!headers.has("x-portal-password")) {
      const pw = password();
      if (pw) headers.set("x-portal-password", pw);
    }
    // A request that never settles would leave the app stuck on "syncing"
    // forever with no way out. Every call gets a hard deadline instead.
    const signal = init?.signal ?? (typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
      ? AbortSignal.timeout(15000)
      : undefined);
    return fetch(input, { ...init, headers, ...(signal ? { signal } : {}) });
  };
  return createClient<Database>(URL, KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey },
    global: { fetch: fetchWithPassword },
  });
}

let _portal: ReturnType<typeof makeClient> | undefined;
let _master: ReturnType<typeof makeClient> | undefined;

/** Sends the active portal's password. */
export function portalDb() { return (_portal ??= makeClient("portal-db", currentPortalPassword)); }
/** Sends one named portal's own password, for syncing a portal that is not the open one. */
const _named = new Map<string, ReturnType<typeof makeClient>>();
export function portalDbWith(id: string, password: () => string | null) {
  let c = _named.get(id);
  if (!c) { c = makeClient(`portal-db-${id}`, password); _named.set(id, c); }
  return c;
}
/** Sends the master (admin) password — for admin screens that touch several portals. */
export function masterDb() { return (_master ??= makeClient("master-db", getMasterPassword)); }
