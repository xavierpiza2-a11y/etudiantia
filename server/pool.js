// server/pool.js
// Matière de révision d'un enfant, construite SANS appel IA à partir de ce qui existe déjà :
// questions des quiz enregistrés + points clés des résumés de cours.
// Sert au « défi du jour » et aux flashcards.

import { listCoursesFor, getQuiz } from "./courses.js";

const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();

export async function collectPool(profileId) {
  const courses = await listCoursesFor(profileId);
  const questions = [];
  const points = [];
  const seen = new Set();

  for (const c of courses) {
    const title = c.summary?.title || "Cours sans titre";
    (c.summary?.key_points || []).forEach((text, i) => {
      if (text && String(text).trim()) {
        points.push({ key: `p:${c.id}:${i}`, courseId: c.id, courseTitle: title, index: i, total: c.summary.key_points.length, text: String(text) });
      }
    });
    for (const quizId of c.quizIds || []) {
      const quiz = await getQuiz(quizId);
      if (!quiz || quiz.profileId !== profileId) continue;
      for (const q of quiz.questions || []) {
        const dedupe = `${c.id}|${norm(q.question)}`; // un quiz régénéré ne double pas les questions
        if (seen.has(dedupe)) continue;
        seen.add(dedupe);
        questions.push({ key: `${quizId}:${q.id}`, quizId, qid: q.id, courseId: c.id, courseTitle: title, q });
      }
    }
  }
  return { questions, points }; // pas de cache : toujours à jour juste après un nouveau quiz
}

// Graine déterministe : le défi du jour est le même toute la journée pour un enfant
export function seededRandom(seedStr) {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) {
    h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Tirage pondéré sans remise
export function weightedPick(items, weightOf, count, rand) {
  const pool = items.map((it) => ({ it, w: Math.max(0.0001, weightOf(it)) }));
  const out = [];
  while (out.length < count && pool.length) {
    const total = pool.reduce((a, x) => a + x.w, 0);
    let r = rand() * total;
    let idx = 0;
    for (; idx < pool.length - 1; idx++) {
      r -= pool[idx].w;
      if (r <= 0) break;
    }
    out.push(pool[idx].it);
    pool.splice(idx, 1);
  }
  return out;
}
