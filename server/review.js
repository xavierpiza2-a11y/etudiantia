// server/review.js
// Révision espacée : chaque question ratée revient à J+1, puis J+3, puis J+7.
//   réussie  → étape suivante (après J+7 réussie : la question sort de la file)
//   ratée    → retour à J+1
// Stockage : data/review/<profil>.json (un fichier par enfant, nouveau dossier).
// Aucun appel IA : les questions viennent des quiz déjà enregistrés.

import { paths, updateJSON, readJSON } from "./store.js";
import { today } from "./profiles.js";
import { getQuiz } from "./courses.js";
import { isAnswerCorrect, XP_REWARDS } from "../shared/gamification.js";

export const INTERVALS = [1, 3, 7]; // jours après l'erreur / la dernière réussite
export const SESSION_SIZE = 10;
const KEEP_SESSIONS = 120;
const empty = () => ({ items: {}, sessions: [] });
export const itemKey = (quizId, qid) => `${quizId}:${qid}`;

export async function loadReview(profileId) {
  const r = (await readJSON(paths.reviewFile(profileId), empty())) || empty();
  r.items ||= {};
  r.sessions ||= [];
  return r;
}

// Appelé après un quiz terminé (seulement si l'enfant a activé la révision)
export async function enqueueMisses(profileId, quiz, answers) {
  const missed = (answers || []).filter((a) => a && a.correct === false);
  if (!missed.length) return 0;
  await updateJSON(paths.reviewFile(profileId), empty(), (raw) => {
    const r = raw && typeof raw === "object" ? raw : empty();
    r.items ||= {};
    r.sessions ||= [];
    for (const a of missed) {
      const key = itemKey(quiz.id, a.id);
      const prev = r.items[key];
      r.items[key] = {
        quizId: quiz.id, qid: a.id, courseId: quiz.courseId,
        stage: 0, due: today(INTERVALS[0]),
        fails: (prev?.fails || 0) + 1, addedAt: prev?.addedAt || new Date().toISOString(),
      };
    }
    return r;
  });
  return missed.length;
}

export async function reviewSummary(profileId) {
  const r = await loadReview(profileId);
  const day = today();
  const items = Object.values(r.items);
  const due = items.filter((i) => i.due <= day);
  const future = items.filter((i) => i.due > day).map((i) => i.due).sort();
  const doneToday = r.sessions.some((s) => s.date === day);
  return {
    pending: items.length,
    dueNow: due.length,
    nextDue: future[0] || null,
    doneToday,
  };
}

// Questions du jour (les plus en retard d'abord), reconstruites depuis les quiz enregistrés
export async function buildSession(profileId) {
  const r = await loadReview(profileId);
  const day = today();
  const due = Object.entries(r.items)
    .filter(([, i]) => i.due <= day)
    .sort((a, b) => a[1].due.localeCompare(b[1].due) || a[1].stage - b[1].stage);

  const questions = [];
  const orphans = [];
  const cache = new Map();
  for (const [key, item] of due) {
    if (questions.length >= SESSION_SIZE) break;
    if (!cache.has(item.quizId)) cache.set(item.quizId, await getQuiz(item.quizId));
    const quiz = cache.get(item.quizId);
    const q = quiz && quiz.profileId === profileId ? quiz.questions?.find((x) => x.id === item.qid) : null;
    if (!q) { orphans.push(key); continue; } // cours ou quiz supprimé
    questions.push({ ...q, id: key });
  }
  if (orphans.length) {
    await updateJSON(paths.reviewFile(profileId), empty(), (raw) => {
      for (const k of orphans) delete raw.items?.[k];
      return raw;
    });
  }
  return { questions, totalDue: due.length - orphans.length };
}

// Corrige la séance côté serveur (le client n'envoie que ses réponses) et replanifie
export async function completeSession(profileId, sentAnswers) {
  const sent = Array.isArray(sentAnswers) ? sentAnswers : [];
  const day = today();
  const r0 = await loadReview(profileId);
  const quizzes = new Map();
  const verdicts = []; // { key, correct }

  for (const a of sent.slice(0, SESSION_SIZE * 2)) {
    const item = r0.items[a?.id];
    if (!item || item.due > day) continue; // pas dans la file, ou pas encore à revoir
    if (!quizzes.has(item.quizId)) quizzes.set(item.quizId, await getQuiz(item.quizId));
    const q = quizzes.get(item.quizId)?.questions?.find((x) => x.id === item.qid);
    if (!q) continue;
    verdicts.push({ key: a.id, correct: isAnswerCorrect(q, a.value ?? null) });
  }

  let graduated = 0;
  let firstOfDay = false;
  await updateJSON(paths.reviewFile(profileId), empty(), (raw) => {
    const r = raw && typeof raw === "object" ? raw : empty();
    r.items ||= {};
    r.sessions ||= [];
    const seen = new Set();
    for (const v of verdicts) {
      const it = r.items[v.key];
      if (!it || seen.has(v.key)) continue;
      seen.add(v.key);
      if (v.correct) {
        if (it.stage >= INTERVALS.length - 1) { delete r.items[v.key]; graduated += 1; }
        else { it.stage += 1; it.due = today(INTERVALS[it.stage]); }
      } else {
        it.stage = 0; it.due = today(INTERVALS[0]); it.fails = (it.fails || 0) + 1;
      }
    }
    firstOfDay = !r.sessions.some((s) => s.date === day);
    const correct = verdicts.filter((v) => v.correct).length;
    if (seen.size > 0) {
      r.sessions.push({ date: day, done: seen.size, correct });
      r.sessions = r.sessions.slice(-KEEP_SESSIONS);
    }
    return r;
  });

  const done = verdicts.length;
  const correct = verdicts.filter((v) => v.correct).length;
  const xp = done > 0 && firstOfDay ? XP_REWARDS.REVIEW_SESSION : 0;
  return { done, correct, graduated, xp, results: verdicts };
}
