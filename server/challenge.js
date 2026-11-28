// server/challenge.js
// « Défi du jour » : 5 questions mélangées tirées des quiz déjà faits (aucun appel IA).
// Un défi par jour et par enfant, identique toute la journée. data/challenge/<profil>.json

import { paths, updateJSON, readJSON } from "./store.js";
import { today, listResults } from "./profiles.js";
import { collectPool, seededRandom, weightedPick } from "./pool.js";
import { isAnswerCorrect, XP_REWARDS } from "../shared/gamification.js";

export const CHALLENGE_SIZE = 5;
export const MIN_POOL = 3;
const KEEP_DAYS = 120;
const empty = () => ({ days: {} });

export async function loadChallenge(profileId) {
  const c = (await readJSON(paths.challengeFile(profileId), empty())) || empty();
  c.days ||= {};
  return c;
}

// Série de défis : jours consécutifs réussis, en vie jusqu'à la fin de la journée
export function computeStreak(days) {
  let streak = 0;
  let offset = days[today()]?.completedAt ? 0 : -1; // pas encore fait aujourd'hui : on compte depuis hier
  while (days[today(offset)]?.completedAt) {
    streak += 1;
    offset -= 1;
  }
  return streak;
}

export async function challengeSummary(profileId) {
  const [c, pool] = await Promise.all([loadChallenge(profileId), collectPool(profileId)]);
  const day = c.days[today()];
  const cards = pool.questions.length + pool.points.length;
  const available = pool.questions.length >= MIN_POOL;
  return {
    available,
    size: Math.min(CHALLENGE_SIZE, pool.questions.length),
    done: !!day?.completedAt,
    correct: day?.correct ?? null,
    total: day?.total ?? null,
    streak: computeStreak(c.days),
    flashcards: cards,
  };
}

async function ensureTodayKeys(profileId) {
  const existing = (await loadChallenge(profileId)).days[today()];
  if (existing?.keys?.length) return existing.keys;

  const pool = await collectPool(profileId);
  if (pool.questions.length < MIN_POOL) return [];

  // Statistiques par question (réussites/échecs passés) → on privilégie jamais vues ou ratées
  const stats = new Map();
  for (const r of await listResults(profileId)) {
    for (const a of r.answers || []) {
      const k = `${r.quizId}:${a.id}`;
      const s = stats.get(k) || { tries: 0, wrong: 0 };
      s.tries += 1;
      if (!a.correct) s.wrong += 1;
      stats.set(k, s);
    }
  }
  const c = await loadChallenge(profileId);
  const recent = new Set([...Array(2)].flatMap((_, i) => c.days[today(-(i + 1))]?.keys || []));
  const rand = seededRandom(`${profileId}|${today()}`);
  const weight = (it) => {
    const s = stats.get(it.key);
    let w = 1;
    if (!s) w += 2; // jamais vue en quiz
    else if (s.wrong > 0) w += 2 + Math.min(s.wrong, 3); // déjà ratée
    if (recent.has(it.key)) w *= 0.15; // pas la même qu'hier
    return w;
  };

  // Variété : au plus 2 questions par cours tant qu'il reste d'autres choix
  const chosen = [];
  const perCourse = new Map();
  let candidates = pool.questions.slice();
  const size = Math.min(CHALLENGE_SIZE, candidates.length);
  while (chosen.length < size && candidates.length) {
    const open = candidates.filter((x) => (perCourse.get(x.courseId) || 0) < 2);
    const from = open.length ? open : candidates;
    const [pick] = weightedPick(from, weight, 1, rand);
    chosen.push(pick);
    perCourse.set(pick.courseId, (perCourse.get(pick.courseId) || 0) + 1);
    candidates = candidates.filter((x) => x.key !== pick.key);
  }
  const keys = chosen.map((x) => x.key);

  await updateJSON(paths.challengeFile(profileId), empty(), (raw) => {
    const d = raw && typeof raw === "object" ? raw : empty();
    d.days ||= {};
    d.days[today()] ||= { keys, createdAt: new Date().toISOString() };
    const keep = Object.keys(d.days).sort().slice(-KEEP_DAYS);
    for (const k of Object.keys(d.days)) if (!keep.includes(k)) delete d.days[k];
    return d;
  });
  return (await loadChallenge(profileId)).days[today()].keys;
}

export async function buildChallengeSession(profileId) {
  const c = await loadChallenge(profileId);
  const day = c.days[today()];
  if (day?.completedAt) return { done: true, result: { correct: day.correct, total: day.total }, questions: [] };

  const keys = await ensureTodayKeys(profileId);
  if (!keys.length) return { done: false, available: false, questions: [] };
  const pool = await collectPool(profileId);
  const byKey = new Map(pool.questions.map((x) => [x.key, x]));
  const questions = keys.map((k) => byKey.get(k)).filter(Boolean).map((x) => ({ ...x.q, id: x.key }));
  return { done: false, available: questions.length > 0, questions };
}

export async function completeChallenge(profileId, sentAnswers) {
  const c = await loadChallenge(profileId);
  const day = c.days[today()];
  if (!day?.keys?.length) return { error: "no_challenge" };
  if (day.completedAt) return { alreadyDone: true, correct: day.correct, total: day.total, xp: 0, streak: computeStreak(c.days), wrongItems: [] };

  const pool = await collectPool(profileId);
  const byKey = new Map(pool.questions.map((x) => [x.key, x]));
  const sent = new Map((Array.isArray(sentAnswers) ? sentAnswers : []).map((a) => [a?.id, a?.value ?? null]));
  const wrongItems = [];
  let correct = 0;
  let total = 0;
  for (const k of day.keys) {
    const item = byKey.get(k);
    if (!item) continue; // cours ou quiz supprimé depuis
    total += 1;
    if (sent.has(k) && isAnswerCorrect(item.q, sent.get(k))) correct += 1;
    else wrongItems.push({ quizId: item.quizId, qid: item.qid, courseId: item.courseId });
  }
  if (total === 0) return { error: "no_challenge" };

  let streak = 0;
  await updateJSON(paths.challengeFile(profileId), empty(), (raw) => {
    const d = raw && typeof raw === "object" ? raw : empty();
    const t = d.days?.[today()];
    if (!t || t.completedAt) return d;
    t.completedAt = new Date().toISOString();
    t.correct = correct;
    t.total = total;
    streak = computeStreak(d.days);
    return d;
  });
  const perfect = correct === total;
  const xp = XP_REWARDS.CHALLENGE_COMPLETE + (perfect ? XP_REWARDS.CHALLENGE_PERFECT : 0) + XP_REWARDS.CHALLENGE_STREAK * Math.min(Math.max(streak - 1, 0), 5);
  return { correct, total, perfect, streak, xp, wrongItems };
}
