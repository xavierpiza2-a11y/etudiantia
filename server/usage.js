// server/usage.js
// Temps passé dans l'application, stocké dans /data/usage.json (nouveau fichier,
// les données existantes ne sont jamais modifiées).
//   daily[YYYY-MM-DD][profileId] = { s: secondes, n: sessions, a: { vue: secondes } }
//   lastSeen[profileId] = date ISO du dernier signal
// Le serveur plafonne lui-même le temps crédité : un client ne peut pas gonfler les chiffres.

import { paths, updateJSON, readJSON } from "./store.js";
import { today } from "./profiles.js";

export const VIEWS = ["home", "course", "quiz", "courses", "dashboard", "upload", "review", "challenge", "flashcards", "notions", "other"];
const KEEP_DAYS = 400;
const empty = () => ({ daily: {}, lastSeen: {} });

const lastPing = new Map(); // "profileId:sid" -> timestamp (mémoire serveur)
setInterval(() => {
  const limit = Date.now() - 15 * 60 * 1000;
  for (const [k, t] of lastPing) if (t < limit) lastPing.delete(k);
}, 5 * 60 * 1000).unref();

export async function recordPing(profileId, { sid, view, sec }) {
  const safeSid = String(sid || "").slice(0, 40);
  if (!safeSid) return { credited: 0 };
  const key = `${profileId}:${safeSid}`;
  const now = Date.now();
  const prev = lastPing.get(key);
  lastPing.set(key, now);

  const claimed = Math.max(0, Math.min(Number(sec) || 0, 65));
  let credited = 0;
  // Jamais plus que le temps réellement écoulé côté serveur (petite marge de 2 s)
  if (!prev) credited = Math.min(claimed, 35);
  else {
    const delta = (now - prev) / 1000;
    credited = Math.min(claimed, delta >= 8 ? delta + 2 : delta);
  }
  credited = Math.round(credited);

  const v = VIEWS.includes(view) ? view : "other";
  await updateJSON(paths.usage(), empty(), (raw) => {
    const u = raw && typeof raw === "object" ? raw : empty();
    u.daily ||= {};
    u.lastSeen ||= {};
    const day = (u.daily[today()] ||= {});
    const e = (day[profileId] ||= { s: 0, n: 0, a: {} });
    e.s += credited;
    e.a[v] = (e.a[v] || 0) + credited;
    if (!prev) e.n += 1;
    u.lastSeen[profileId] = new Date().toISOString();
    const keep = Object.keys(u.daily).sort().slice(-KEEP_DAYS);
    for (const d of Object.keys(u.daily)) if (!keep.includes(d)) delete u.daily[d];
    return u;
  });
  return { credited };
}

export async function getUsage() {
  const u = (await readJSON(paths.usage(), empty())) || empty();
  u.daily ||= {};
  u.lastSeen ||= {};
  return u;
}
