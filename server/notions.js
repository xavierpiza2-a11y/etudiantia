// server/notions.js
// Bilan par notion, SANS appel IA.
// Une « notion » = le champ `notion` des questions (nouveaux quiz). Pour les anciens quiz
// (sans notion), les questions sont regroupées par cours.
// Statut : « ok » (acquise) si ≥ 80 % de réussite sur les 3 dernières réponses,
// « todo » (à revoir) sinon, « new » s'il y a moins de 2 réponses.
// Source : uniquement les résultats de quiz de cours.

import { listResults } from "./profiles.js";
import { listCoursesFor, getQuiz } from "./courses.js";
import { matchPassages } from "./passages.js";

export const NOTION_THRESHOLD = 0.8;
export const NOTION_WINDOW = 3;
export const NOTION_MIN_ATTEMPTS = 2;
const MAX_NOTIONS = 60;

const strip = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const normNotion = (s) => strip(s).replace(/[^a-z0-9]+/g, " ").trim().slice(0, 80);

// Clé stable d'une question dans le regroupement : { key, label, fallback }
export function notionOf(q, course) {
  const n = normNotion(q?.notion);
  if (n) return { key: `n:${n}`, label: String(q.notion).trim().slice(0, 80), fallback: false };
  return { key: `c:${course.id}`, label: course.summary?.title || "Cours sans titre", fallback: true };
}

const uniq = (arr) => [...new Set(arr)];

export async function computeNotions(profileId) {
  const [results, courses] = await Promise.all([listResults(profileId), listCoursesFor(profileId)]);
  const courseById = new Map(courses.map((c) => [c.id, c]));
  const quizCache = new Map();
  const groups = new Map();

  for (const r of results) {
    const course = courseById.get(r.courseId);
    if (!course) continue;
    if (!quizCache.has(r.quizId)) quizCache.set(r.quizId, await getQuiz(r.quizId));
    const quiz = quizCache.get(r.quizId);
    if (!quiz || quiz.profileId !== profileId) continue;
    const byId = new Map((quiz.questions || []).map((q) => [q.id, q]));
    for (const a of r.answers || []) {
      const q = byId.get(a.id);
      if (!q) continue;
      const nt = notionOf(q, course);
      let g = groups.get(nt.key);
      if (!g) groups.set(nt.key, (g = { ...nt, attempts: [], courseIds: new Set() }));
      g.courseIds.add(course.id);
      g.attempts.push({ correct: !!a.correct, at: r.completedAt, q, courseId: course.id });
    }
  }

  const out = [];
  for (const g of groups.values()) {
    const total = g.attempts.length;
    const recent = g.attempts.slice(-NOTION_WINDOW);
    const rate = recent.filter((x) => x.correct).length / recent.length;
    const status = total < NOTION_MIN_ATTEMPTS ? "new" : rate >= NOTION_THRESHOLD ? "ok" : "todo";

    // Mini-fiche mémo : points clés liés, astuces et explications des erreurs récentes
    const missed = g.attempts.filter((x) => !x.correct).slice(-6).reverse();
    const sample = missed.length ? missed : g.attempts.slice(-3);
    const keyPoints = [];
    for (const cid of g.courseIds) {
      const kp = (courseById.get(cid)?.summary?.key_points || []).map(String);
      const qs = sample.filter((x) => x.courseId === cid).map((x) => x.q);
      const m = matchPassages(qs, kp);
      for (const idx of Object.values(m)) if (idx !== null && kp[idx]) keyPoints.push(kp[idx]);
    }
    const tips = uniq(sample.map((x) => x.q.tip).filter(Boolean)).slice(0, 3);
    const explanations = uniq(sample.map((x) => x.q.explanation).filter(Boolean)).slice(0, 2);

    out.push({
      key: g.key,
      label: g.label,
      fallback: g.fallback,
      status,
      attempts: total,
      recentRate: Math.round(rate * 100),
      lastAt: g.attempts[total - 1].at || null,
      courseId: g.fallback ? [...g.courseIds][0] : null,
      fiche: { keyPoints: uniq(keyPoints).slice(0, 3), tips, explanations },
    });
  }
  const order = { todo: 0, new: 1, ok: 2 };
  out.sort((a, b) => order[a.status] - order[b.status] || (b.lastAt || "").localeCompare(a.lastAt || ""));
  return out.slice(0, MAX_NOTIONS);
}

export function summarizeNotions(list) {
  const c = { ok: 0, todo: 0, new: 0 };
  for (const n of list) c[n.status] += 1;
  return { ...c, total: list.length };
}
