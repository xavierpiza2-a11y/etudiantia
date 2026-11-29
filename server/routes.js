// server/routes.js
// API utilisateur : session (clé d'accès + profil), cours, quiz, résultats.

import express from "express";
import fs from "node:fs/promises";
import { config } from "./config.js";
import {
  loadSession, requireAuth, issueSession, clearSession,
  safeEqual, checkRateLimit, registerFailure, registerSuccess, logEvent,
} from "./auth.js";
import {
  paths, newId, sha256, isValidId, readJSON, writeJSON, writeBuffer, exists, streamFile,
} from "./store.js";
import {
  listProfiles, getProfile, createProfile, updateProfile, publicProfile, recordActivity, addResult, listResults,
} from "./profiles.js";
import {
  getOwnedCourse, saveCourse, patchCourse, listCoursesFor, publicCourse,
  getQuiz, saveQuiz, deleteCourse,
} from "./courses.js";
import { summarizeImages, generateQuiz, AiError } from "./anthropic.js";
import { recordAiCall, recordCacheHit, assertWithinDailyLimit } from "./stats.js";
import { recordPing } from "./usage.js";
import { enqueueMisses, reviewSummary, buildSession, completeSession } from "./review.js";
import { challengeSummary, buildChallengeSession, completeChallenge } from "./challenge.js";
import { buildCards, rateCards } from "./flashcards.js";
import { computeNotions, summarizeNotions } from "./notions.js";
import { matchPassages } from "./passages.js";
import { isValidLevel } from "../shared/levels.js";
import {
  XP_REWARDS, isAnswerCorrect, QUIZ_MIN_QUESTIONS, QUIZ_MAX_QUESTIONS,
} from "../shared/gamification.js";

export const router = express.Router();

// Les erreurs async d'Express 4 doivent être relayées manuellement
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

router.use(loadSession);

// ── Middleware : profil sélectionné et actif ─────────────────────────────
async function requireProfile(req, res, next) {
  if (!req.session) return res.status(401).json({ error: "auth_required" });
  if (!req.session.profileId) return res.status(403).json({ error: "profile_required" });
  const profile = await getProfile(req.session.profileId);
  if (!profile) return res.status(403).json({ error: "profile_required" });
  if (profile.disabled) return res.status(403).json({ error: "disabled" });
  req.profile = profile;
  next();
}
const profileGuard = wrap(requireProfile);

// ═══════════════════════════════ SESSION ═══════════════════════════════

router.get("/session", wrap(async (req, res) => {
  if (!req.session) {
    return res.json({ authenticated: false });
  }
  const profile = req.session.profileId ? await getProfile(req.session.profileId) : null;
  res.json({
    authenticated: true,
    profile: profile ? publicProfile(profile) : null,
    canCreateProfiles: config.allowProfileCreation,
  });
}));

router.post("/session/login", wrap(async (req, res) => {
  const limit = checkRateLimit("key", req.ip);
  if (limit.blocked) {
    return res.status(429).json({ error: "too_many_attempts", retryAfter: limit.retryAfter });
  }
  const key = String(req.body?.key ?? "").trim();
  if (!key || !safeEqual(key, config.accessKey)) {
    registerFailure("key", req.ip);
    await logEvent(req, "login_failed");
    await sleep(400); // ralentit les tentatives automatisées
    return res.status(401).json({ error: "bad_key" });
  }
  registerSuccess("key", req.ip);
  issueSession(res, { profileId: null });
  await logEvent(req, "login");
  res.json({ ok: true });
}));

router.post("/session/profile", requireAuth, wrap(async (req, res) => {
  const { profileId } = req.body || {};

  // Retour à l'écran de choix de profil (l'élévation admin est retirée par sécurité)
  if (profileId === null) {
    issueSession(res, { profileId: null, exp: req.session.exp });
    return res.json({ ok: true });
  }
  if (!isValidId(profileId)) return res.status(400).json({ error: "bad_profile" });

  const profile = await getProfile(profileId);
  if (!profile) return res.status(404).json({ error: "profile_not_found" });
  if (profile.disabled) return res.status(403).json({ error: "disabled" });

  issueSession(res, { profileId, exp: req.session.exp });
  await logEvent(req, "profile_select", { profile: profile.name });
  res.json({ ok: true, profile: publicProfile(profile) });
}));

router.post("/session/logout", wrap(async (req, res) => {
  if (req.session) await logEvent(req, "logout");
  clearSession(res);
  res.json({ ok: true });
}));

// ═══════════════════════════════ PROFILS ═══════════════════════════════

router.get("/profiles", requireAuth, wrap(async (_req, res) => {
  const list = await listProfiles();
  res.json({
    profiles: list.map((p) => ({
      id: p.id, name: p.name, avatar: p.avatar, color: p.color,
      level: p.level || 1, xp: p.xp || 0, disabled: !!p.disabled,
    })),
  });
}));

router.post("/profiles", requireAuth, wrap(async (req, res) => {
  if (!config.allowProfileCreation) {
    return res.status(403).json({ error: "creation_disabled" });
  }
  const profile = await createProfile({ name: req.body?.name, avatar: req.body?.avatar });
  await logEvent(req, "profile_create", { profile: profile.name });
  res.status(201).json({ profile: publicProfile(profile) });
}));

router.get("/me", profileGuard, (req, res) => {
  res.json({ profile: publicProfile(req.profile) });
});

// L'enfant règle lui-même son profil : niveau scolaire, révision espacée (activer/désactiver)
router.patch("/me", profileGuard, wrap(async (req, res) => {
  const body = req.body || {};
  const patch = {};
  if (body.schoolLevel !== undefined) {
    if (body.schoolLevel !== null && !isValidLevel(body.schoolLevel)) return res.status(400).json({ error: "Niveau scolaire invalide." });
    patch.schoolLevel = body.schoolLevel;
  }
  for (const key of ["reviewEnabled", "reviewDismissed", "confidenceEnabled"]) {
    if (body[key] !== undefined) {
      if (typeof body[key] !== "boolean") return res.status(400).json({ error: "Valeur invalide." });
      patch[key] = body[key];
    }
  }
  if (!Object.keys(patch).length) return res.status(400).json({ error: "Rien à modifier." });
  const updated = await updateProfile(req.profile.id, patch);
  if (patch.schoolLevel !== undefined) await logEvent(req, "level_set", { profile: req.profile.name, level: patch.schoolLevel || "aucun" });
  if (patch.reviewEnabled !== undefined) await logEvent(req, "review_toggle", { profile: req.profile.name, level: patch.reviewEnabled ? "activée" : "désactivée" });
  res.json({ profile: publicProfile(updated) });
}));

// Clé de cache du résumé : sans niveau = clé d'origine (anciens caches toujours valides),
// avec niveau = un résumé par niveau (jamais mélangé entre un CM1 et un lycéen).
const summaryKey = (hash, levelId) => (levelId ? sha256(`${hash}|lv:${levelId}`) : hash);

// ═══════════════════════════════ COURS ═════════════════════════════════

router.get("/courses", profileGuard, wrap(async (req, res) => {
  const courses = await listCoursesFor(req.profile.id);
  res.json({ courses: courses.map(publicCourse) });
}));

router.get("/courses/:id", profileGuard, wrap(async (req, res) => {
  const course = await getOwnedCourse(req.params.id, req.profile.id);
  if (!course) return res.status(404).json({ error: "not_found" });
  res.json({ course: publicCourse(course) });
}));

router.get("/courses/:id/image/:n", profileGuard, wrap(async (req, res) => {
  const course = await getOwnedCourse(req.params.id, req.profile.id);
  const n = Number.parseInt(req.params.n, 10);
  if (!course || !Number.isInteger(n) || n < 0 || n >= course.pageCount) {
    return res.status(404).end();
  }
  const file = paths.courseImage(course.id, n);
  if (!(await exists(file))) return res.status(404).end();
  res.setHeader("Content-Type", "image/jpeg");
  res.setHeader("Cache-Control", "private, max-age=86400");
  streamFile(file).pipe(res);
}));

router.delete("/courses/:id", profileGuard, wrap(async (req, res) => {
  const course = await getOwnedCourse(req.params.id, req.profile.id);
  if (!course) return res.status(404).json({ error: "not_found" });
  await deleteCourse(course);
  res.json({ ok: true });
}));

// ── Création : enregistre les images sur le disque (aucun appel IA ici) ──
const bigJson = express.json({ limit: "30mb" });

function decodeImages(images) {
  if (!Array.isArray(images) || images.length < 1) {
    throw Object.assign(new Error("Aucune image reçue."), { status: 400 });
  }
  if (images.length > config.maxImages) {
    throw Object.assign(new Error(`Maximum ${config.maxImages} pages par cours.`), { status: 400 });
  }
  return images.map((img, i) => {
    const b64 = typeof img?.base64 === "string" ? img.base64.replace(/^data:[^,]+,/, "") : "";
    const buf = Buffer.from(b64, "base64");
    if (buf.length === 0 || buf.length > config.maxImageBytes) {
      throw Object.assign(new Error(`Image ${i + 1} vide ou trop volumineuse.`), { status: 400 });
    }
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    if (!isJpeg) {
      throw Object.assign(new Error(`Image ${i + 1} : format non pris en charge (JPEG attendu).`), { status: 400 });
    }
    return buf;
  });
}

router.post("/courses", profileGuard, bigJson, wrap(async (req, res) => {
  const buffers = decodeImages(req.body?.images);

  // Empreinte du cours : mêmes images => même empreinte => synthèse réutilisée sans appel IA
  const hash = sha256(buffers.map((b) => sha256(b)).join(":"));

  const id = newId();
  for (let i = 0; i < buffers.length; i++) await writeBuffer(paths.courseImage(id, i), buffers[i]);

  const course = {
    id,
    profileId: req.profile.id,
    createdAt: new Date().toISOString(),
    pageCount: buffers.length,
    hash,
    status: "processing",
    summary: null,
    quizId: null,
    quizIds: [],
    fromCache: false,
    xpAwarded: false,
  };

  const cached = await readJSON(paths.cacheSummary(summaryKey(hash, req.profile.schoolLevel)), null);
  let activity = null;
  if (cached?.summary) {
    course.summary = cached.summary;
    course.status = "ready_for_quiz";
    course.fromCache = true;
    await recordCacheHit("summarize");
    activity = await awardCourseXP(course, req.profile);
  }
  await saveCourse(course);

  res.status(201).json({
    course: publicCourse(course),
    needsAnalysis: !course.summary,
    activity,
  });
}));

// XP + badge « premier cours » : une seule fois par cours, et pas si le profil a déjà ce même cours
async function awardCourseXP(course, profile) {
  if (course.xpAwarded) return null;
  const mine = await listCoursesFor(profile.id);
  const duplicate = mine.some((c) => c.id !== course.id && c.hash === course.hash && c.xpAwarded);
  course.xpAwarded = true;
  if (duplicate) return null;
  const out = await recordActivity(profile.id, { xp: XP_REWARDS.COURSE_UPLOAD, courseAdded: true });
  return out ? { gained: out.gained, newBadges: out.newBadges, profile: publicProfile(out.profile) } : null;
}

// ── Analyse IA (appelée seulement si le cours n'est pas déjà dans le cache) ──
const inFlight = new Set();

router.post("/courses/:id/summarize", profileGuard, wrap(async (req, res) => {
  const course = await getOwnedCourse(req.params.id, req.profile.id);
  if (!course) return res.status(404).json({ error: "not_found" });

  // Déjà analysé : on renvoie le résultat enregistré, sans aucun appel IA
  if (course.summary) return res.json({ course: publicCourse(course), activity: null });

  if (inFlight.has(course.id)) {
    return res.status(409).json({ error: "Analyse déjà en cours pour ce cours." });
  }
  inFlight.add(course.id);

  try {
    // Un autre profil a peut-être analysé le même cours entre-temps
    const cached = await readJSON(paths.cacheSummary(summaryKey(course.hash, req.profile.schoolLevel)), null);
    if (cached?.summary) {
      course.summary = cached.summary;
      course.fromCache = true;
      await recordCacheHit("summarize");
    } else {
      await assertWithinDailyLimit(req.profile.id);
      const buffers = [];
      for (let i = 0; i < course.pageCount; i++) buffers.push(await fs.readFile(paths.courseImage(course.id, i)));
      const { summary, usage } = await summarizeImages(buffers, req.profile.schoolLevel || null);
      await recordAiCall("summarize", req.profile.id, usage);
      await writeJSON(paths.cacheSummary(summaryKey(course.hash, req.profile.schoolLevel)), { summary, createdAt: new Date().toISOString() });
      course.summary = summary;
    }

    course.status = "ready_for_quiz";
    course.error = null;
    const activity = await awardCourseXP(course, req.profile);
    await saveCourse(course);
    res.json({ course: publicCourse(course), activity });
  } catch (e) {
    // Les images restent enregistrées : on pourra relancer l'analyse sans tout renvoyer
    await patchCourse(course.id, { status: "error", error: e.message });
    throw e;
  } finally {
    inFlight.delete(course.id);
  }
}));

// ═══════════════════════════════ QUIZ ══════════════════════════════════

function parseQuizConfig(raw) {
  const num = (v) => (Number.isInteger(v) && v >= 0 && v <= QUIZ_MAX_QUESTIONS ? v : null);
  const qcm = num(raw?.qcm);
  const vrai_faux = num(raw?.vrai_faux);
  const texte_a_trous = num(raw?.texte_a_trous);
  if (qcm === null || vrai_faux === null || texte_a_trous === null) return null;
  const total = qcm + vrai_faux + texte_a_trous;
  if (total < QUIZ_MIN_QUESTIONS || total > QUIZ_MAX_QUESTIONS) return null;
  return { qcm, vrai_faux, texte_a_trous, total };
}

router.post("/courses/:id/quiz", profileGuard, wrap(async (req, res) => {
  const course = await getOwnedCourse(req.params.id, req.profile.id);
  if (!course) return res.status(404).json({ error: "not_found" });
  if (!course.summary) return res.status(409).json({ error: "Ce cours n'a pas encore été analysé." });

  const quizConfig = parseQuizConfig(req.body?.config);
  if (!quizConfig) {
    return res.status(400).json({
      error: `Configuration invalide : entre ${QUIZ_MIN_QUESTIONS} et ${QUIZ_MAX_QUESTIONS} questions au total.`,
    });
  }
  const force = req.body?.force === true;

  const key = `quiz:${course.id}`;
  if (inFlight.has(key)) return res.status(409).json({ error: "Génération déjà en cours." });
  inFlight.add(key);

  try {
    // Même synthèse + même répartition => on réutilise le quiz déjà généré (0 appel IA)
    const cacheHash = sha256(
      JSON.stringify(course.summary) + `|${quizConfig.qcm}-${quizConfig.vrai_faux}-${quizConfig.texte_a_trous}|fmt2` +
        (req.profile.schoolLevel ? `|lv:${req.profile.schoolLevel}` : "")
    );
    let questions = null;
    let fromCache = false;

    if (!force) {
      const cached = await readJSON(paths.cacheQuiz(cacheHash), null);
      if (cached?.questions?.length) {
        questions = cached.questions;
        fromCache = true;
        await recordCacheHit("quiz");
      }
    }

    if (!questions) {
      await assertWithinDailyLimit(req.profile.id);
      const out = await generateQuiz(course.summary, quizConfig, req.profile.schoolLevel || null);
      await recordAiCall("quiz", req.profile.id, out.usage);
      questions = out.questions;
      await writeJSON(paths.cacheQuiz(cacheHash), { questions, createdAt: new Date().toISOString() });
    }

    const quiz = {
      id: newId(),
      profileId: req.profile.id,
      courseId: course.id,
      questions,
      config: quizConfig,
      fromCache,
      createdAt: new Date().toISOString(),
    };
    await saveQuiz(quiz);
    await patchCourse(course.id, {
      quizId: quiz.id,
      quizIds: [...(course.quizIds || []), quiz.id],
      status: "ready",
    });

    res.status(201).json({ quiz: { id: quiz.id, courseId: quiz.courseId, questions, fromCache } });
  } finally {
    inFlight.delete(key);
  }
}));

router.get("/quizzes/:id", profileGuard, wrap(async (req, res) => {
  const quiz = await getQuiz(req.params.id);
  if (!quiz || quiz.profileId !== req.profile.id) return res.status(404).json({ error: "not_found" });
  res.json({ quiz: { id: quiz.id, courseId: quiz.courseId, questions: quiz.questions, fromCache: !!quiz.fromCache } });
}));

// ── Résultat : le score, l'XP et les badges sont calculés par le serveur ──
// « Revoir le passage » : point clé du cours lié à chaque question (recherche de mots, sans IA)
router.get("/quizzes/:id/passages", profileGuard, wrap(async (req, res) => {
  const quiz = await getQuiz(req.params.id);
  if (!quiz || quiz.profileId !== req.profile.id) return res.status(404).json({ error: "not_found" });
  const course = await getOwnedCourse(quiz.courseId, req.profile.id);
  if (!course?.summary) return res.json({ available: false });
  const keyPoints = Array.isArray(course.summary.key_points) ? course.summary.key_points.map(String) : [];
  res.json({
    available: true,
    title: course.summary.title || "Ton cours",
    summary: course.summary.summary || "",
    keyPoints,
    byQuestion: matchPassages(quiz.questions, keyPoints),
  });
}));

router.post("/quizzes/:id/results", profileGuard, wrap(async (req, res) => {
  const quiz = await getQuiz(req.params.id);
  if (!quiz || quiz.profileId !== req.profile.id) return res.status(404).json({ error: "not_found" });

  const sent = Array.isArray(req.body?.answers) ? req.body.answers : [];
  const byId = new Map(sent.map((a) => [a?.id, a?.value]));
  const confById = new Map(sent.map((a) => [a?.id, a?.confidence])); // « sure » | « unsure » | rien

  let score = 0;
  let maxScore = 0;
  const answers = quiz.questions.map((q) => {
    const value = byId.get(q.id);
    const correct = isAnswerCorrect(q, value);
    const points = correct ? q.points : 0;
    score += points;
    maxScore += q.points;
    const c = confById.get(q.id);
    return { id: q.id, value: value ?? null, correct, points, confidence: c === "sure" || c === "unsure" ? c : null };
  });

  const percentage = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
  const perfect = percentage === 100;
  const xp = XP_REWARDS.QUIZ_COMPLETE + (perfect ? XP_REWARDS.PERFECT_SCORE : 0);

  const result = {
    id: newId(),
    quizId: quiz.id,
    courseId: quiz.courseId,
    score,
    maxScore,
    percentage,
    answers,
    completedAt: new Date().toISOString(),
  };
  await addResult(req.profile.id, result);
  const out = await recordActivity(req.profile.id, { xp, quizCompleted: true, perfect });
  if (req.profile.reviewEnabled) await enqueueMisses(req.profile.id, quiz, answers); // révision espacée

  res.status(201).json({
    result,
    activity: out
      ? { gained: out.gained, newBadges: out.newBadges, profile: publicProfile(out.profile) }
      : null,
  });
}));

router.get("/results", profileGuard, wrap(async (req, res) => {
  const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit, 10) || 10));
  const all = await listResults(req.profile.id);
  res.json({ results: all.slice(-limit).reverse() });
}));

// ═══════════════════════ RÉVISION ESPACÉE ═══════════════════════════════
router.get("/review", profileGuard, wrap(async (req, res) => {
  const sum = await reviewSummary(req.profile.id);
  res.json({ enabled: !!req.profile.reviewEnabled, ...sum });
}));

// Activation depuis l'écran de résultats : les erreurs du quiz qui vient d'être terminé comptent aussi
router.post("/review/enable-from-quiz", profileGuard, wrap(async (req, res) => {
  const updated = await updateProfile(req.profile.id, { reviewEnabled: true });
  await logEvent(req, "review_toggle", { profile: req.profile.name, level: "activée" });
  const quiz = await getQuiz(String(req.body?.quizId || ""));
  if (quiz && quiz.profileId === req.profile.id) {
    const last = (await listResults(req.profile.id)).filter((r) => r.quizId === quiz.id).pop();
    const recent = last && Date.now() - new Date(last.completedAt).getTime() < 15 * 60 * 1000;
    if (recent) await enqueueMisses(req.profile.id, quiz, last.answers);
  }
  res.json({ profile: publicProfile(updated), summary: await reviewSummary(req.profile.id) });
}));

router.get("/review/session", profileGuard, wrap(async (req, res) => {
  if (!req.profile.reviewEnabled) return res.json({ enabled: false, questions: [], totalDue: 0 });
  const { questions, totalDue } = await buildSession(req.profile.id);
  res.json({ enabled: true, questions, totalDue });
}));

router.post("/review/complete", profileGuard, wrap(async (req, res) => {
  if (!req.profile.reviewEnabled) return res.status(409).json({ error: "La révision espacée est désactivée." });
  const out = await completeSession(req.profile.id, req.body?.answers);
  const activity = out.xp > 0 || out.done > 0
    ? await recordActivity(req.profile.id, { xp: out.xp })
    : null;
  res.json({
    done: out.done, correct: out.correct, graduated: out.graduated,
    summary: await reviewSummary(req.profile.id),
    activity: activity ? { gained: activity.gained, newBadges: activity.newBadges, profile: publicProfile(activity.profile) } : null,
  });
}));

// ═══════════════════════ DÉFI DU JOUR ═══════════════════════════════════
router.get("/challenge", profileGuard, wrap(async (req, res) => {
  res.json(await challengeSummary(req.profile.id));
}));

router.get("/challenge/session", profileGuard, wrap(async (req, res) => {
  res.json(await buildChallengeSession(req.profile.id));
}));

router.post("/challenge/complete", profileGuard, wrap(async (req, res) => {
  const out = await completeChallenge(req.profile.id, req.body?.answers);
  if (out.error) return res.status(409).json({ error: "Aucun défi en cours aujourd'hui." });

  // Les erreurs du défi alimentent la révision espacée (si l'enfant l'a activée)
  if (req.profile.reviewEnabled && out.wrongItems?.length) {
    const byQuiz = new Map();
    for (const w of out.wrongItems) {
      const e = byQuiz.get(w.quizId) || { quiz: { id: w.quizId, courseId: w.courseId }, answers: [] };
      e.answers.push({ id: w.qid, correct: false });
      byQuiz.set(w.quizId, e);
    }
    for (const e of byQuiz.values()) await enqueueMisses(req.profile.id, e.quiz, e.answers);
  }
  const activity = out.xp > 0 ? await recordActivity(req.profile.id, { xp: out.xp }) : null;
  res.json({
    correct: out.correct, total: out.total, perfect: !!out.perfect, streak: out.streak, alreadyDone: !!out.alreadyDone,
    activity: activity ? { gained: activity.gained, newBadges: activity.newBadges, profile: publicProfile(activity.profile) } : null,
  });
}));

// ═══════════════════════════ FLASHCARDS ═════════════════════════════════
router.get("/flashcards", profileGuard, wrap(async (req, res) => {
  const courseId = typeof req.query.courseId === "string" && isValidId(req.query.courseId) ? req.query.courseId : null;
  const notion = typeof req.query.notion === "string" && /^[nc]:[A-Za-z0-9 _-]{1,80}$/.test(req.query.notion) ? req.query.notion : null;
  res.json(await buildCards(req.profile.id, { courseId, notion }));
}));

// ═══════════════════════════ BILAN PAR NOTION ═══════════════════════════
router.get("/notions", profileGuard, wrap(async (req, res) => {
  const notions = await computeNotions(req.profile.id);
  res.json({ notions, summary: summarizeNotions(notions) });
}));

router.post("/flashcards/rate", profileGuard, wrap(async (req, res) => {
  const out = await rateCards(req.profile.id, req.body?.ratings);
  const activity = out.xp > 0 ? await recordActivity(req.profile.id, { xp: out.xp }) : null;
  res.json({
    cards: out.cards, known: out.known,
    activity: activity ? { gained: activity.gained, newBadges: activity.newBadges, profile: publicProfile(activity.profile) } : null,
  });
}));

// ═══════════════════════════ TEMPS PASSÉ ═══════════════════════════════
// Signal envoyé toutes les ~30 s par l'app tant que l'écran est visible.
router.post("/activity/ping", profileGuard, wrap(async (req, res) => {
  const { sid, view, sec } = req.body || {};
  const out = await recordPing(req.profile.id, { sid, view, sec });
  res.json({ ok: true, credited: out.credited });
}));

// ═════════════════════ Gestion d'erreurs de l'API ══════════════════════

export function apiErrorHandler(err, _req, res, _next) {
  if (err instanceof AiError) {
    return res.status(err.status).json({ error: err.message, code: err.code });
  }
  if (err?.type === "entity.too.large") {
    return res.status(413).json({ error: "Images trop volumineuses." });
  }
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Requête invalide." });
  }
  const status = err?.status && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) console.error("[api]", err);
  res.status(status).json({ error: status >= 500 ? "Erreur interne du serveur." : err.message, code: err.code });
}
