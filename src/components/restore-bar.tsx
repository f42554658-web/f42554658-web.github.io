import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { dismissSnapshot, keepSnapshot, restoreSnapshot, snapshotToOffer, type Snapshot } from "@/lib/snapshot";

/**
 * Two jobs, both invisible until they matter:
 * keep a copy of the browser data outside localStorage, and offer it back when the data is gone.
 */
export function RestoreBar() {
  const { tr, lang } = useI18n();
  const [offer, setOffer] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    const tick = () => {
      void keepSnapshot().then(async () => {
        const o = await snapshotToOffer();
        if (live) setOffer(o);
      });
    };
    tick();
    const onStore = () => tick();
    window.addEventListener("studley-store", onStore);
    return () => {
      live = false;
      window.removeEventListener("studley-store", onStore);
    };
  }, []);

  if (!offer) return null;
  const when = new Date(offer.at).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB", { day: "numeric", month: "long" });

  return (
    <div className="sticky top-14 z-40 mx-2 mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs shadow-lg">
      <span className="min-w-0 flex-1 break-words">
        {tr(`لقيت نسخة من بياناتك من ${when} — المكتبة فاضية دلوقتي.`, `I found a copy of your data from ${when} — the library is empty right now.`)}
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void restoreSnapshot(offer)
            .then(() => {
              setOffer(null);
              location.reload();
            })
            .catch(() => setBusy(false));
        }}
        className="rounded-lg bg-primary px-3 py-1.5 font-semibold text-primary-foreground disabled:opacity-50"
      >
        {tr("استرجع بياناتي", "Restore my data")}
      </button>
      <button
        type="button"
        onClick={() => {
          dismissSnapshot(offer.at);
          setOffer(null);
        }}
        className="rounded-lg px-2 py-1.5 text-muted-foreground underline"
      >
        {tr("لا شكراً", "No thanks")}
      </button>
    </div>
  );
}
