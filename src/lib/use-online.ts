import { useEffect, useState } from "react";

/**
 * Live connection state. The app is offline-capable: the library, the cards, the quizzes and
 * every explanation already saved work with no network, so a page needs to say what still
 * works instead of looking broken.
 */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    setOnline(navigator.onLine);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return online;
}
