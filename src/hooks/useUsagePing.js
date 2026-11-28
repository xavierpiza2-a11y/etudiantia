// src/hooks/useUsagePing.js
// Mesure le temps réellement passé dans l'app (écran visible) et le signale au serveur
// toutes les 30 s. Aucune donnée personnelle : un identifiant de session aléatoire,
// la vue affichée et un nombre de secondes.
import { useEffect, useRef } from "react";
import { api } from "../lib/api";

const INTERVAL_MS = 30000;
const newSid = () =>
  (globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).slice(0, 36);

export default function useUsagePing(active, view) {
  const viewRef = useRef(view);
  viewRef.current = view;

  useEffect(() => {
    if (!active) return undefined;
    const sid = newSid();
    let visibleSince = document.visibilityState === "visible" ? Date.now() : null;
    let acc = 0;

    const flush = () => {
      if (visibleSince) {
        acc += (Date.now() - visibleSince) / 1000;
        visibleSince = Date.now();
      }
    };
    const send = () => {
      flush();
      const sec = Math.round(acc);
      acc = 0;
      api.post("/activity/ping", { sid, view: viewRef.current, sec }).catch(() => {});
    };

    send(); // ouvre la session (0 s crédité)
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") send();
    }, INTERVAL_MS);
    const onVis = () => {
      if (document.visibilityState === "hidden") {
        send();
        visibleSince = null;
      } else {
        visibleSince = Date.now();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
      if (visibleSince) send();
    };
  }, [active]);
}
