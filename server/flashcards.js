// server/flashcards.js
// Flashcards automatiques, SANS appel IA :
//   • une carte par question de quiz (recto : la question — verso : la réponse + astuce)
//   • une carte « point clé » par point du résumé de cours (fiche mémo)
// L'enfant se note « je savais » / « à revoir » : les cartes à revoir reviennent plus souvent.
// Stockage : data/flashcards/<profil>.json

import { paths, updateJSON, readJSON } from "./store.js";
import { today } from "./profiles.js";
import { collectPool, weightedPick } from "./pool.js";
import { XP_REWARDS } from "../shared/gamification.js";
import { notionOf } from "./notions.js";

export const SESSION_CARDS = 15;
const KEEP_SESSIONS = 120;
const empty = () => ({ cards: {}, sessions: [] });
const KEY_RE = /^([A-Za-z0-9_-]+:q\d+|p:[A-Za-z0-9_-]+:\d+)$/;

export async function loadFlash(profileId) {
  const f = (await readJSON(paths.flashFile(profileId), empty())) || empty();
  f.cards ||= {};
  f.sessions ||= [];
  return f;
}

const cut = (s, n) => String(s || "").slice(0, n);

function questionCard(item) {
  const { q } = item;
  let back;
  if (q.type === "vrai_faux") back = q.answer ? "✅ Vrai" : "❌ Faux";
  else if (q.type === "texte_a_trous") back = q.answer;
  else back = q.answer;
  const front = q.type === "texte_a_trous" ? q.question : q.question;
  return {
    key: item.key, kind: "question", course: item.courseTitle, courseId: item.courseId,
    front: cut(front, 500), back: cut(back, 300),
    filled: q.type === "texte_a_trous" ? cut(q.question.replace("____", `**${q.answer}**`), 500) : undefined,
    tip: q.tip ? cut(q.tip, 300) : undefined,
    explanation: q.explanation ? cut(q.explanation, 300) : undefined,
    type: q.type,
  };
}

function pointCard(p) {
  return {
    key: p.key, kind: "point", course: p.courseTitle, courseId: p.courseId,
    front: `Qu'est-ce qu'il faut retenir du cours « ${p.courseTitle} » ? (point ${p.index + 1}/${p.total})`,
    back: cut(p.text, 500),
  };
}

export async function buildCards(profileId, { courseId = null, notion = null } = {}) {
  const [pool, flash] = await Promise.all([collectPool(profileId), loadFlash(profileId)]);
  let items = [
    ...pool.questions.map((x) => ({ card: () => questionCard(x), key: x.key, courseId: x.courseId, kind: "question" })),
    ...pool.points.map((x) => ({ card: () => pointCard(x), key: x.key, courseId: x.courseId, kind: "point" })),
  ];
  if (courseId) items = items.filter((x) => x.courseId === courseId);
  if (notion) {
    // Cartes d'une notion : uniquement les questions de cette notion (pas les points clés)
    const byKey = new Map(pool.questions.map((x) => [x.key, notionOf(x.q, { id: x.courseId, summary: { title: x.courseTitle } }).key]));
    items = items.filter((x) => x.kind === "question" && byKey.get(x.key) === notion);
  }
  const weight = (it) => {
    const s = flash.cards[it.key];
    let w = it.kind === "point" ? 0.6 : 1;
    if (!s) w += 1.5; // jamais vue
    else w += (s.unknown || 0) * 2 - Math.min(s.streak || 0, 3) * 0.4; // à revoir d'abord
    return Math.max(0.2, w);
  };
  const picked = weightedPick(items, weight, SESSION_CARDS, Math.random);
  return { cards: picked.map((x) => x.card()), available: items.length };
}

export async function rateCards(profileId, ratings) {
  const pool = await collectPool(profileId);
  const valid = new Set([...pool.questions.map((x) => x.key), ...pool.points.map((x) => x.key)]);
  const list = (Array.isArray(ratings) ? ratings : [])
    .filter((r) => r && typeof r.key === "string" && KEY_RE.test(r.key) && valid.has(r.key) && typeof r.known === "boolean")
    .slice(0, 40);
  if (!list.length) return { cards: 0, known: 0, xp: 0 };

  let firstBigOfDay = false;
  const day = today();
  await updateJSON(paths.flashFile(profileId), empty(), (raw) => {
    const f = raw && typeof raw === "object" ? raw : empty();
    f.cards ||= {};
    f.sessions ||= [];
    const seen = new Set();
    for (const r of list) {
      if (seen.has(r.key)) continue;
      seen.add(r.key);
      const c = (f.cards[r.key] ||= { known: 0, unknown: 0, streak: 0 });
      if (r.known) { c.known += 1; c.streak += 1; if (c.unknown > 0 && c.streak >= 2) c.unknown -= 1; }
      else { c.unknown += 1; c.streak = 0; }
      c.last = day;
    }
    firstBigOfDay = seen.size >= 5 && !f.sessions.some((s) => s.date === day && s.cards >= 5);
    f.sessions.push({ date: day, cards: seen.size, known: list.filter((r) => r.known).length });
    f.sessions = f.sessions.slice(-KEEP_SESSIONS);
    return f;
  });
  return {
    cards: list.length,
    known: list.filter((r) => r.known).length,
    xp: firstBigOfDay ? XP_REWARDS.FLASHCARD_SESSION : 0,
  };
}
