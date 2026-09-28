// Full backup / restore of every Studley value kept in this browser.
const PREFIX = "studley.";

export type BackupFile = { app: "studley"; version: 1; date: number; data: Record<string, string> };

export function collectBackup(): BackupFile {
  const data: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith(PREFIX)) continue;
    const v = localStorage.getItem(k);
    if (v !== null) data[k] = v;
  }
  return { app: "studley", version: 1, date: Date.now(), data };
}

export function downloadBackup() {
  const b = collectBackup();
  const blob = new Blob([JSON.stringify(b)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `studley-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 2000);
  return Object.keys(b.data).length;
}

export async function restoreBackup(file: File) {
  const parsed = JSON.parse(await file.text()) as BackupFile;
  if (parsed?.app !== "studley" || !parsed.data) throw new Error("bad-file");
  let n = 0;
  for (const [k, v] of Object.entries(parsed.data)) {
    if (!k.startsWith(PREFIX) || typeof v !== "string") continue;
    localStorage.setItem(k, v);
    n++;
  }
  return n;
}
