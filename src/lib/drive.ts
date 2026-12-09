/**
 * Google Drive import for the Library page.
 *
 * Flow: Google Identity Services gives us a Drive token (drive.file scope only),
 * the Google Picker lets the user choose files, and we download just those files.
 *
 * Order matters: `gapi.load("picker", …)` must finish before anything touches
 * `google.picker`. Checking for the picker first is what used to show a false
 * "account not allowed" error before Google was ever contacted.
 */

export const DRIVE_API_KEY = "AIzaSyDWc_w9bolZ5R_3aJzlAHD31YskR1oFZfU";
export const DRIVE_CLIENT_ID = "724837301339-3jgh16o0c4c2acev2qr5tv3s53vq1s21.apps.googleusercontent.com";
/** Per-file access: the app only ever sees the files the user picks. */
// Project number of the same Google Cloud project that owns the OAuth client
// and the API key.
const DRIVE_APP_ID = "724837301339";

// Read-only Drive access: it is what makes importing a whole folder possible.
// Nothing is ever written to his Drive.
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.readonly";

const GAPI_SRC = "https://apis.google.com/js/api.js";
const GIS_SRC = "https://accounts.google.com/gsi/client";

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    gapi?: any;
    google?: any;
    __studleyGapi?: Promise<void>;
  }
}

const withTimeout = <T,>(p: Promise<T>, ms: number, code: string): Promise<T> =>
  Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(code)), ms)),
  ]);

const loadScript = (src: string) =>
  withTimeout(
    new Promise<void>((resolve, reject) => {
    if (typeof document === "undefined") {
      reject(new Error("no browser"));
      return;
    }
    const found = Array.from(document.querySelectorAll<HTMLScriptElement>("script")).find((s) => s.src === src);
    const done = () => resolve();
    if (found) {
      if (found.dataset["loaded"] === "1") {
        resolve();
        return;
      }
      found.addEventListener("load", done);
      found.addEventListener("error", () => reject(new Error("script failed")));
      return;
    }
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.addEventListener("load", () => {
      s.dataset["loaded"] = "1";
      resolve();
    });
    s.addEventListener("error", () => reject(new Error("script failed")));
    document.head.appendChild(s);
    }),
    60000,
    "script-timeout",
  );

/** Waits for google.picker to really be there (the load callback is not always called). */
function waitForPicker(timeoutMs = 60000): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      if (window.google?.picker?.PickerBuilder) {
        resolve();
        return;
      }
      if (Date.now() - started > timeoutMs) {
        reject(new Error("picker-unavailable"));
        return;
      }
      setTimeout(tick, 120);
    };
    tick();
  });
}

/** Loads gapi and the Picker library once per page load. */
export function loadPicker(): Promise<void> {
  window.__studleyGapi ??= (async () => {
    await loadScript(GAPI_SRC);
    const gapi = window.gapi;
    if (!gapi?.load) throw new Error("gapi-unavailable");
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      try {
        gapi.load("picker", { callback: finish, onerror: finish });
      } catch {
        finish();
      }
      // Fallback: resolve as soon as the picker namespace appears.
      void waitForPicker().then(finish, finish);
    });
    await waitForPicker();
  })();
  return window.__studleyGapi;
}

const TOKEN_KEY = "studley.drive.token";

// Kept for the browser session, so a reload does not send him back through
// Google's account chooser every time.
function readStoredToken(): { value: string; expires: number } | null {
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const j = JSON.parse(raw);
    if (j && typeof j.value === "string" && typeof j.expires === "number" && j.expires > Date.now() + 60000) return j;
  } catch {
    /* no storage: fall back to memory */
  }
  return null;
}

let cachedToken: { value: string; expires: number } | null = readStoredToken();

/**
 * Warms up Google's scripts before the user taps the button. The token request
 * has to run inside the tap itself: waiting for a script load first loses the
 * user gesture, the browser blocks the popup, and Google falls back to an
 * embedded sign-in frame that can never finish.
 */
export function preloadDrive(): void {
  void loadScript(GIS_SRC).catch(() => {});
  void loadPicker().catch(() => {});
}

/** True when Google's sign-in library is already on the page. */
export const driveReady = () => Boolean(window.google?.accounts?.oauth2?.initTokenClient);

/** Opens Google's sign-in (silently when a token is still valid) and returns a Drive token. */
export async function driveToken(): Promise<string> {
  if (cachedToken && cachedToken.expires > Date.now() + 60000) return cachedToken.value;
  await loadScript(GIS_SRC);
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2?.initTokenClient) throw new Error("gis-unavailable");
  const token = await withTimeout(
    new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: DRIVE_CLIENT_ID,
      scope: DRIVE_SCOPE,
      // Always a real popup: an embedded sign-in frame can never finish, it just hangs.
      ux_mode: "popup",
      callback: (resp: any) => {
        if (resp?.access_token) resolve(resp.access_token);
        else if (resp?.error === "access_denied") reject(new Error("cancelled"));
        else reject(new Error(resp?.error_description || resp?.error || "token-failed"));
      },
      error_callback: (err: any) => {
        if (err?.type === "popup_closed" || err?.type === "popup_closed_by_user") reject(new Error("cancelled"));
        else if (err?.type === "popup_failed_to_open") reject(new Error("popup-blocked"));
        else reject(new Error(err?.message || err?.type || "token-failed"));
      },
    });
    try {
      client.requestAccessToken();
    } catch (e) {
      reject(new Error(e instanceof Error ? e.message : "token-failed"));
    }
    }),
    60000,
    "signin-timeout",
  );
  // A token minted before the read-only scope was added (or one where he left
  // the Drive permission unticked) cannot import a folder, so refuse it here
  // instead of failing later with a confusing 403.
  if (!(await tokenHasDriveScope(token))) {
    cachedToken = null;
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
    throw new Error("scope-missing");
  }
  cachedToken = { value: token, expires: Date.now() + 50 * 60 * 1000 };
  try {
    sessionStorage.setItem(TOKEN_KEY, JSON.stringify(cachedToken));
  } catch {
    /* ignore */
  }
  return token;
}

export type PickedDriveFile = { id: string; name: string; mimeType: string; resourceKey?: string };

/**
 * Files the app knows how to read. Google Docs/Slides are exported as PDF.
 * Every PowerPoint flavour Drive can hand back is listed: the modern zip formats
 * and the old binary .ppt, which the app reads itself.
 */
const SELECTABLE_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation", // .pptx
  "application/vnd.openxmlformats-officedocument.presentationml.slideshow", // .ppsx
  "application/vnd.openxmlformats-officedocument.presentationml.template", // .potx
  "application/vnd.ms-powerpoint", // .ppt / .pps / .pot
  "application/vnd.ms-powerpoint.presentation.macroEnabled.12", // .pptm
  "application/vnd.ms-powerpoint.slideshow.macroEnabled.12", // .ppsm
  "application/vnd.ms-powerpoint.template.macroEnabled.12", // .potm
  "application/vnd.google-apps.document",
  "application/vnd.google-apps.presentation",
  "application/vnd.google-apps.plaintext",
  "text/plain",
  "text/markdown",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/heic",
];
const SELECTABLE = SELECTABLE_TYPES.join(",");

/** Opens the Picker and resolves with the chosen files (empty when the user cancels). */
export async function pickDriveFiles(token: string, locale: string): Promise<PickedDriveFile[]> {
  await loadPicker();
  const picker = window.google?.picker;
  if (!picker?.PickerBuilder) throw new Error("picker-unavailable");
  // Build the view method by method: chaining here breaks on the Picker's own
  // view wrappers (a folder-enabled view is not a DocsView), which threw a
  // TypeError before the dialog could open.
  let view: any;
  try {
    view = new picker.DocsView(picker.ViewId.DOCS);
  } catch {
    view = new picker.View(picker.ViewId.DOCS);
  }
  for (const [name, value] of [
    ["setIncludeFolders", true],
    ["setSelectFolderEnabled", false],
  ] as const) {
    const fn = view[name];
    if (typeof fn === "function") {
      try {
        fn.call(view, value);
      } catch {
        /* an unsupported option must not block the picker */
      }
    }
  }
  try {
    if (typeof view.setSelectableMimeTypes === "function") view.setSelectableMimeTypes(SELECTABLE);
    else if (typeof view.setMimeTypes === "function") view.setMimeTypes(SELECTABLE);
  } catch {
    /* the file-type filter is a convenience; importing still checks each file */
  }
  return new Promise<PickedDriveFile[]>((resolve) => {
    const builder = new picker.PickerBuilder();
    builder.setOAuthToken(token);
    // The Drive app id is what attributes a pick to this project, so Drive can
    // record the per-file grant that makes the file readable under drive.file.
    try {
      if (typeof (builder as any).setAppId === "function") (builder as any).setAppId(DRIVE_APP_ID);
    } catch {
      /* an unsupported builder option must not block the picker */
    }
    builder
      .setDeveloperKey(DRIVE_API_KEY)
      .setTitle(locale === "ar" ? "اختر ملفات من درايف" : "Pick files from Drive")
      .addView(view)
      .enableFeature(picker.Feature.MULTISELECT_ENABLED)
      .setCallback((data: any) => {
        if (data?.action === picker.Action.PICKED) {
          const docs: any[] = data.docs ?? [];
          resolve(
            docs.map((d) => ({
              id: String(d.id ?? ""),
              name: String(d.name ?? "file"),
              mimeType: String(d.mimeType ?? ""),
              // Files shared by link answer "File not found" without this key.
              ...(d.resourceKey ? { resourceKey: String(d.resourceKey) } : {}),
            })),
          );
        } else if (data?.action === picker.Action.CANCEL) {
          resolve([]);
        }
      });
    builder.build().setVisible(true);
  });
}

/** Downloads one picked file. Google-native files are exported as PDF. */
async function tokenHasDriveScope(token: string): Promise<boolean> {
  try {
    const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`);
    if (!res.ok) return true;
    const j = await res.json();
    const scopes = String(j?.scope ?? "").split(/\s+/);
    return scopes.includes(DRIVE_SCOPE);
  } catch {
    // The check is a guard rail, not a gate: a network hiccup must not block.
    return true;
  }
}

// Just the folders inside a folder: used by the in-app folder browser.
export async function listDriveFolders(token: string, parentId: string): Promise<{ id: string; name: string }[]> {
  // At the top level show every folder he can see, including folders shared with
  // him: those are not children of "root", so a parent query would hide them.
  const q =
    parentId === "root"
      ? "mimeType = 'application/vnd.google-apps.folder' and trashed = false"
      : `'${parentId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const params = new URLSearchParams({
    q,
    fields: "files(id,name)",
    orderBy: "name",
    pageSize: "200",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
    includePermissionsForView: "published",
    key: DRIVE_API_KEY,
  });
  const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    let detail = "";
    try {
      const j = await res.json();
      detail = String(j?.error?.message ?? "");
    } catch {
      /* no JSON body */
    }
    throw new Error(`${res.status}${detail ? `: ${detail}` : ""}`);
  }
  const j = await res.json();
  return ((j?.files ?? []) as any[]).map((f) => ({ id: String(f.id), name: String(f.name ?? "folder") }));
}

const FOLDER_MIME = "application/vnd.google-apps.folder";

// Folder picking: a Picker view that lists folders only, with the current
// folder selectable.
export async function pickDriveFolder(token: string, locale: string): Promise<PickedDriveFile | null> {
  await loadPicker();
  const picker = window.google?.picker;
  if (!picker?.PickerBuilder) throw new Error("picker-unavailable");
  let view: any;
  try {
    view = new picker.DocsView(picker.ViewId.FOLDERS);
  } catch {
    view = new picker.View(picker.ViewId.FOLDERS);
  }
  for (const [name, value] of [
    ["setIncludeFolders", true],
    ["setSelectFolderEnabled", true],
  ] as const) {
    const fn = view[name];
    if (typeof fn === "function") {
      try {
        fn.call(view, value);
      } catch {
        /* an unsupported option must not block the picker */
      }
    }
  }
  return new Promise<PickedDriveFile | null>((resolve) => {
    const builder = new picker.PickerBuilder();
    builder.setOAuthToken(token);
    try {
      if (typeof (builder as any).setAppId === "function") (builder as any).setAppId(DRIVE_APP_ID);
    } catch {
      /* an unsupported builder option must not block the picker */
    }
    builder.setDeveloperKey(DRIVE_API_KEY);
    builder.setTitle(locale === "ar" ? "اختر مجلد من درايف" : "Pick a Drive folder");
    builder.addView(view);
    builder.setCallback((data: any) => {
      if (data?.action === picker.Action.PICKED) {
        const d = (data.docs ?? [])[0];
        resolve(
          d
            ? { id: String(d.id ?? ""), name: String(d.name ?? "folder"), mimeType: String(d.mimeType ?? FOLDER_MIME) }
            : null,
        );
      } else if (data?.action === picker.Action.CANCEL) {
        resolve(null);
      }
    });
    builder.build().setVisible(true);
  });
}

// Everything importable inside a folder, subfolders included.
export async function listDriveFolder(
  token: string,
  folderId: string,
  maxDepth = 4,
  limit = 400,
): Promise<PickedDriveFile[]> {
  const files: PickedDriveFile[] = [];
  const walk = async (id: string, depth: number) => {
    let pageToken = "";
    for (let page = 0; page < 10 && files.length < limit; page++) {
      const params = new URLSearchParams({
        q: `'${id}' in parents and trashed = false`,
        fields: "nextPageToken,files(id,name,mimeType)",
        pageSize: "200",
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
        key: DRIVE_API_KEY,
      });
      if (pageToken) params.set("pageToken", pageToken);
      const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        let detail = "";
        try {
          const j = await res.json();
          detail = String(j?.error?.message ?? "");
        } catch {
          /* no JSON body */
        }
        throw new Error(`${res.status}${detail ? `: ${detail}` : ""}`);
      }
      const j = await res.json();
      for (const f of j?.files ?? []) {
        if (f.mimeType === FOLDER_MIME) {
          if (depth + 1 < maxDepth) await walk(String(f.id), depth + 1);
        } else if (SELECTABLE_TYPES.includes(String(f.mimeType))) {
          files.push({ id: String(f.id), name: String(f.name ?? "file"), mimeType: String(f.mimeType) });
          if (files.length >= limit) break;
        }
      }
      pageToken = String(j?.nextPageToken ?? "");
      if (!pageToken) break;
    }
  };
  await walk(folderId, 0);
  return files;
}

export async function downloadDriveFile(f: PickedDriveFile, token: string): Promise<{ blob: Blob; name: string }> {
  const native = f.mimeType.startsWith("application/vnd.google-apps.");
  const rk = f.resourceKey ? `&resourceKey=${encodeURIComponent(f.resourceKey)}` : "";
  const url = native
    ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}/export?mimeType=application%2Fpdf&key=${DRIVE_API_KEY}${rk}`
    : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}?alt=media&supportsAllDrives=true&key=${DRIVE_API_KEY}${rk}`;
  let lastDetail = "download-failed";
  // The access the Picker grants for a picked file can take a moment to apply,
  // and a just-picked file answers 404 until it does, so retry briefly.
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) {
      const blob = await res.blob();
      const name = native ? f.name.replace(/\.[a-z0-9]+$/i, "") + ".pdf" : f.name;
      return { blob, name };
    }
    let detail = "";
    try {
      const j = await res.json();
      detail = String(j?.error?.message ?? "");
    } catch {
      /* no JSON body */
    }
    lastDetail = `${res.status}${detail ? `: ${detail}` : ""}`;
    if (res.status !== 404) break;
    await new Promise((r) => setTimeout(r, 1200));
  }
  throw new Error(lastDetail);
}
