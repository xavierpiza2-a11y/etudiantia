// server/admin.js
// Module d'administration (/admin) : protégé par le PIN (ADMIN_PIN du .env),
// avec son propre cookie, totalement séparé de la session des profils.

import express from "express";
import fs from "node:fs/promises";
import { config } from "./config.js";
import {
  requireAdmin, issueAdminSession, clearAdminSession, isAdminRequest, safeEqual,
  checkRateLimit, registerFailure, registerSuccess, logEvent, readLogs,
} from "./auth.js";
import { paths, dirSize, isValidId, readJSON } from "./store.js";
import {
  listProfiles, getProfile, updateProfile, deleteProfile, publicProfile, listResults, today,
} from "./profiles.js";
import { listAllCourses, publicCourse } from "./courses.js";
import { getStats } from "./stats.js";
import { getUsage } from "./usage.js";
import { loadReview } from "./review.js";
import { loadChallenge, computeStreak } from "./challenge.js";
import { loadFlash } from "./flashcards.js";
import { computeNotions, summarizeNotions } from "./notions.js";

const pkg = JSON.parse(await fs.readFile(new URL("../package.json", import.meta.url), "utf8"));

export const adminRouter = express.Router();

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Connexion / déconnexion admin (PIN seul, indépendant des profils) ────
adminRouter.get("/me", (req, res) => {
  res.json({ admin: isAdminRequest(req), pinConfigured: !!config.adminPin });
});

adminRouter.post("/login", wrap(async (req, res) => {
  if (!config.adminPin) return res.status(503).json({ error: "admin_disabled" });

  const limit = checkRateLimit("pin", req.ip);
  if (limit.blocked) {
    return res.status(429).json({ error: "too_many_attempts", retryAfter: limit.retryAfter });
  }
  const pin = String(req.body?.pin ?? "").trim();
  if (!pin || !safeEqual(pin, config.adminPin)) {
    registerFailure("pin", req.ip);
    await logEvent(req, "admin_failed");
    await sleep(400);
    return res.status(401).json({ error: "bad_pin" });
  }
  registerSuccess("pin", req.ip);
  issueAdminSession(res);
  await logEvent(req, "admin_login");
  res.json({ ok: true });
}));

adminRouter.post("/logout", (_req, res) => {
  clearAdminSession(res);
  res.json({ ok: true });
});

// Tout ce qui suit exige la session admin
adminRouter.use(requireAdmin);

// ── Vue d'ensemble + liste des profils ───────────────────────────────────
adminRouter.get("/overview", wrap(async (_req, res) => {
  const [profiles, courses, stats] = await Promise.all([listProfiles(), listAllCourses(), getStats()]);

  const perProfile = new Map();
  for (const p of profiles) perProfile.set(p.id, { courseCount: 0, quizCount: 0, storageBytes: 0 });
  for (const c of courses) {
    const entry = perProfile.get(c.profileId);
    if (!entry) continue;
    entry.courseCount += 1;
    entry.quizCount += (c.quizIds || []).length;
    entry.storageBytes += await dirSize(paths.courseDir(c.id));
  }

  const rows = [];
  for (const p of profiles) {
    const extra = perProfile.get(p.id);
    const results = await listResults(p.id);
    rows.push({
      ...publicProfile(p),
      lastActiveDate: p.lastActiveDate || null,
      ...extra,
      resultCount: results.length,
    });
  }

  const [dataBytes, coursesBytes, cacheBytes] = await Promise.all([
    dirSize(paths.root()),
    dirSize(paths.coursesRoot()),
    dirSize(paths.cacheRoot()),
  ]);

  const totalCalls = stats.totals.summarize.calls + stats.totals.quiz.calls;
  const totalHits = stats.totals.summarize.cacheHits + stats.totals.quiz.cacheHits;

  res.json({
    profiles: rows,
    totals: {
      courses: courses.length,
      quizzes: rows.reduce((a, r) => a + r.quizCount, 0),
      results: rows.reduce((a, r) => a + r.resultCount, 0),
      xp: rows.reduce((a, r) => a + r.xp, 0),
    },
    ai: {
      summarize: stats.totals.summarize,
      quiz: stats.totals.quiz,
      totalCalls,
      totalCacheHits: totalHits,
      inputTokens: stats.totals.summarize.inputTokens + stats.totals.quiz.inputTokens,
      outputTokens: stats.totals.summarize.outputTokens + stats.totals.quiz.outputTokens,
    },
    disk: { dataBytes, coursesBytes, cacheBytes },
    settings: {
      model: config.model,
      modelQuiz: config.modelQuiz,
      dailyAiLimit: config.dailyAiLimit,
      apiKeyConfigured: !!config.anthropicApiKey,
      allowProfileCreation: config.allowProfileCreation,
    },
  });
}));

// ── Détail d'un profil ───────────────────────────────────────────────────
adminRouter.get("/profiles/:id", wrap(async (req, res) => {
  if (!isValidId(req.params.id)) return res.status(404).json({ error: "not_found" });
  const profile = await getProfile(req.params.id);
  if (!profile) return res.status(404).json({ error: "not_found" });

  const courses = (await listAllCourses())
    .filter((c) => c.profileId === profile.id)
    .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  const withSize = [];
  for (const c of courses) {
    withSize.push({ ...publicCourse(c), storageBytes: await dirSize(paths.courseDir(c.id)) });
  }
  const allResults = await listResults(profile.id);
  const results = allResults.slice(-30).reverse();
  const usage = await getUsage();
  const usage30 = dayList(30).map((date) => ({
    date,
    minutes: minutes(usage.daily[date]?.[profile.id]?.s),
    quizzes: allResults.filter((r) => dayOf(r.completedAt) === date).length,
  }));
  const titles = new Map(courses.map((c) => [c.id, c.summary?.title || "Cours sans titre"]));
  res.json({
    profile: publicProfile(profile), courses: withSize, usage30,
    results: results.map((r) => ({ ...r, answers: undefined, course: titles.get(r.courseId) || "Cours supprimé" })),
  });
}));

adminRouter.patch("/profiles/:id", wrap(async (req, res) => {
  if (!isValidId(req.params.id)) return res.status(404).json({ error: "not_found" });
  const patch = {};
  if (req.body?.disabled !== undefined) patch.disabled = !!req.body.disabled;
  if (req.body?.name !== undefined) patch.name = req.body.name;
  if (req.body?.aiLimit !== undefined) patch.aiLimit = req.body.aiLimit;
  if (req.body?.schoolLevel !== undefined) patch.schoolLevel = req.body.schoolLevel;
  const updated = await updateProfile(req.params.id, patch);
  if (!updated) return res.status(404).json({ error: "not_found" });
  await logEvent(req, "admin_profile_update", { profile: updated.name, patch: Object.keys(patch).join(",") });
  res.json({ profile: publicProfile(updated) });
}));

adminRouter.delete("/profiles/:id", wrap(async (req, res) => {
  if (!isValidId(req.params.id)) return res.status(404).json({ error: "not_found" });
  const profile = await getProfile(req.params.id);
  if (!profile) return res.status(404).json({ error: "not_found" });
  await deleteProfile(profile.id);
  await logEvent(req, "admin_profile_delete", { profile: profile.name });
  res.json({ ok: true });
}));

// ── Journal des connexions ───────────────────────────────────────────────
adminRouter.get("/logs", wrap(async (req, res) => {
  const limit = Math.max(1, Math.min(500, Number.parseInt(req.query.limit, 10) || 150));
  res.json({ logs: await readLogs(limit) });
}));

// ── Export JSON de toutes les données (hors images) ──────────────────────
adminRouter.get("/export", wrap(async (_req, res) => {
  const profiles = await listProfiles();
  const courses = await listAllCourses();
  const data = [];
  for (const p of profiles) {
    const mine = courses.filter((c) => c.profileId === p.id);
    const quizzes = [];
    for (const c of mine) {
      for (const qid of c.quizIds || []) {
        const q = await readJSON(paths.quizFile(qid), null);
        if (q) quizzes.push(q);
      }
    }
    data.push({
      profile: p,
      courses: mine.map(({ hash, ...rest }) => rest),
      quizzes,
      results: await listResults(p.id),
    });
  }
  const payload = { exportedAt: new Date().toISOString(), stats: await getStats(), profiles: data };
  const name = `etudiantia_export_${new Date().toISOString().slice(0, 10)}.json`;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
  res.send(JSON.stringify(payload, null, 2));
}));

// ═════════════════════ TABLEAU DE BORD (statistiques) ═════════════════════
const dayList = (n) => Array.from({ length: n }, (_, i) => today(-(n - 1 - i)));
const dayOf = (iso) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: process.env.TZ || "Europe/Paris" }) : "");
const avg = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null);
const minutes = (sec) => Math.round((sec || 0) / 60);

async function loadAll() {
  const [profiles, courses, stats, usage, logs] = await Promise.all([
    listProfiles(), listAllCourses(), getStats(), getUsage(), readLogs(500),
  ]);
  const results = [];
  for (const p of profiles) {
    for (const r of await listResults(p.id)) results.push({ ...r, profileId: p.id });
  }
  const titles = new Map(courses.map((c) => [c.id, c.summary?.title || "Cours sans titre"]));
  return { profiles, courses, stats, usage, logs, results, titles };
}

adminRouter.get("/dashboard", wrap(async (_req, res) => {
  const { profiles, courses, stats, usage, logs, results } = await loadAll();
  const days30 = dayList(30);
  const days7 = days30.slice(-7);
  const todayKey = today();

  // Série quotidienne (30 jours)
  const series = days30.map((date) => {
    const u = usage.daily[date] || {};
    const dayResults = results.filter((r) => dayOf(r.completedAt) === date);
    const calls = Object.values(stats.daily[date] || {}).reduce((a, b) => a + b, 0);
    return {
      date,
      minutes: minutes(Object.values(u).reduce((a, e) => a + (e.s || 0), 0)),
      active: Object.keys(u).filter((id) => (u[id].s || 0) > 0).length,
      quizzes: dayResults.length,
      avgScore: avg(dayResults.map((r) => r.percentage)),
      aiCalls: calls,
    };
  });

  // Détail par profil
  const reviews = new Map();
  const challenges = new Map();
  const flashes = new Map();
  const notionsBy = new Map();
  for (const p of profiles) {
    notionsBy.set(p.id, await computeNotions(p.id).catch(() => []));
    reviews.set(p.id, await loadReview(p.id));
    challenges.set(p.id, await loadChallenge(p.id));
    flashes.set(p.id, await loadFlash(p.id));
  }
  const rows = profiles.map((p) => {
    const sum = (days, f) => days.reduce((a, d) => a + (f(usage.daily[d]?.[p.id]) || 0), 0);
    const mine = results.filter((r) => r.profileId === p.id);
    const mine30 = mine.filter((r) => days30.includes(dayOf(r.completedAt)));
    const byActivity = {};
    for (const d of days30) {
      for (const [k, v] of Object.entries(usage.daily[d]?.[p.id]?.a || {})) byActivity[k] = (byActivity[k] || 0) + v;
    }
    return {
      ...publicProfile(p),
      aiLimit: Number.isInteger(p.aiLimit) ? p.aiLimit : null,
      lastSeen: usage.lastSeen[p.id] || null,
      lastActiveDate: p.lastActiveDate || null,
      minutesToday: minutes(usage.daily[todayKey]?.[p.id]?.s),
      minutes7d: minutes(sum(days7, (e) => e?.s)),
      minutes30d: minutes(sum(days30, (e) => e?.s)),
      sessions30d: sum(days30, (e) => e?.n),
      quizzes30d: mine30.length,
      avgScore30d: avg(mine30.map((r) => r.percentage)),
      courseCount: courses.filter((c) => c.profileId === p.id).length,
      calibration: (() => {
        // Confiance déclarée avant de répondre (30 j) : l'enfant sait-il ce qu'il sait ?
        const c = { answered: 0, sureRight: 0, sureWrong: 0, unsureRight: 0, unsureWrong: 0 };
        for (const r of mine30) {
          for (const a of r.answers || []) {
            if (a.confidence !== "sure" && a.confidence !== "unsure") continue;
            c.answered += 1;
            c[`${a.confidence}${a.correct ? "Right" : "Wrong"}`] += 1;
          }
        }
        return c;
      })(),
      notions: (() => {
        const list = notionsBy.get(p.id) || [];
        return { ...summarizeNotions(list), toReview: list.filter((n) => n.status === "todo").slice(0, 6).map((n) => n.label) };
      })(),
      aiToday: stats.daily[todayKey]?.[p.id] || 0,
      challenge: (() => {
        const c = challenges.get(p.id);
        const done = days30.map((d) => c.days[d]).filter((x) => x?.completedAt);
        const tot = done.reduce((a, x) => a + (x.total || 0), 0);
        const ok = done.reduce((a, x) => a + (x.correct || 0), 0);
        return {
          doneToday: !!c.days[todayKey]?.completedAt, streak: computeStreak(c.days), done30d: done.length,
          successRate30d: tot ? Math.round((ok / tot) * 100) : null,
        };
      })(),
      flash: (() => {
        const f = flashes.get(p.id);
        const recent = f.sessions.filter((x) => days30.includes(x.date));
        const cards = recent.reduce((a, x) => a + x.cards, 0);
        const known = recent.reduce((a, x) => a + x.known, 0);
        return { sessions30d: recent.length, cards30d: cards, knownRate30d: cards ? Math.round((known / cards) * 100) : null };
      })(),
      review: (() => {
        const r = reviews.get(p.id);
        const items = Object.values(r.items);
        const recent = r.sessions.filter((x) => days30.includes(x.date));
        const done = recent.reduce((a, x) => a + x.done, 0);
        const ok = recent.reduce((a, x) => a + x.correct, 0);
        return {
          enabled: !!p.reviewEnabled, pending: items.length,
          dueNow: items.filter((i) => i.due <= todayKey).length,
          sessions30d: recent.length, answered30d: done,
          successRate30d: done ? Math.round((ok / done) * 100) : null,
        };
      })(),
      byActivity: Object.fromEntries(Object.entries(byActivity).map(([k, v]) => [k, minutes(v)])),
    };
  });

  // IA
  const t = stats.totals;
  const inTok = t.summarize.inputTokens + t.quiz.inputTokens;
  const outTok = t.summarize.outputTokens + t.quiz.outputTokens;
  const calls = t.summarize.calls + t.quiz.calls;
  const hits = t.summarize.cacheHits + t.quiz.cacheHits;
  const ai = {
    calls, cacheHits: hits,
    hitRate: calls + hits ? Math.round((hits / (calls + hits)) * 100) : 0,
    inputTokens: inTok, outputTokens: outTok,
    estimatedCostUsd: Number(((inTok * config.aiPriceInput + outTok * config.aiPriceOutput) / 1e6).toFixed(2)),
    priceInput: config.aiPriceInput, priceOutput: config.aiPriceOutput,
    summarize: t.summarize, quiz: t.quiz,
    dailyLimit: config.dailyAiLimit, model: config.model, modelQuiz: config.modelQuiz,
    apiKeyConfigured: !!config.anthropicApiKey,
  };

  // Système
  let disk = null;
  try {
    const st = await fs.statfs(config.dataDir);
    disk = { totalBytes: st.blocks * st.bsize, freeBytes: st.bavail * st.bsize };
  } catch { /* non supporté */ }
  const [dataBytes, coursesBytes, cacheBytes] = await Promise.all([
    dirSize(paths.root()), dirSize(paths.coursesRoot()), dirSize(paths.cacheRoot()),
  ]);
  const since24h = Date.now() - 86400 * 1000;
  const since7d = Date.now() - 7 * 86400 * 1000;
  const failed24h = logs.filter((l) => l.event === "login_failed" || l.event === "admin_failed")
    .filter((l) => new Date(l.t).getTime() > since24h).length;
  const logins7d = logs.filter((l) => l.event === "login" && new Date(l.t).getTime() > since7d).length;

  const system = {
    version: pkg.version, uptimeSec: Math.round(process.uptime()),
    memoryMb: Math.round(process.memoryUsage().rss / 1048576),
    node: process.version, dataBytes, coursesBytes, cacheBytes, disk,
    failedLogins24h: failed24h, logins7d,
  };

  // Alertes
  const alerts = [];
  if (!ai.apiKeyConfigured) alerts.push({ level: "error", text: "Clé API Anthropic absente : aucune analyse IA possible." });
  if (disk && disk.freeBytes / disk.totalBytes < 0.1) alerts.push({ level: "error", text: "Moins de 10 % d'espace disque libre." });
  if (failed24h >= 5) alerts.push({ level: "warn", text: `${failed24h} tentatives de connexion échouées en 24 h.` });
  for (const r of rows) {
    const lim = r.aiLimit ?? config.dailyAiLimit;
    if (lim > 0 && r.aiToday >= lim) alerts.push({ level: "info", text: `${r.name} a atteint sa limite IA du jour (${r.aiToday}/${lim}).` });
  }

  const sum7 = (f) => series.slice(-7).reduce((a, d) => a + f(d), 0);
  const scores7 = results.filter((r) => days7.includes(dayOf(r.completedAt))).map((r) => r.percentage);
  res.json({
    generatedAt: new Date().toISOString(),
    kpis: {
      activeToday: series[series.length - 1].active,
      minutesToday: series[series.length - 1].minutes,
      minutes7d: sum7((d) => d.minutes),
      quizzes7d: sum7((d) => d.quizzes),
      avgScore7d: avg(scores7),
      aiCalls7d: sum7((d) => d.aiCalls),
      profiles: profiles.length,
      courses: courses.length,
    },
    series, profiles: rows, ai, system, alerts,
  });
}));

// ── Résultats : derniers quiz, cours, questions les plus ratées ──────────
adminRouter.get("/insights", wrap(async (_req, res) => {
  const { profiles, results, titles } = await loadAll();
  const names = new Map(profiles.map((p) => [p.id, { name: p.name, avatar: p.avatar }]));

  const recent = [...results]
    .sort((a, b) => (b.completedAt || "").localeCompare(a.completedAt || ""))
    .slice(0, 40)
    .map((r) => ({
      id: r.id, at: r.completedAt, percentage: r.percentage,
      profile: names.get(r.profileId)?.name || "?", avatar: names.get(r.profileId)?.avatar || "",
      course: titles.get(r.courseId) || "Cours supprimé",
    }));

  const byCourse = new Map();
  for (const r of results) {
    const k = r.courseId;
    const e = byCourse.get(k) || { courseId: k, title: titles.get(k) || "Cours supprimé", attempts: 0, sum: 0, last: "" };
    e.attempts += 1; e.sum += r.percentage || 0;
    if ((r.completedAt || "") > e.last) e.last = r.completedAt;
    byCourse.set(k, e);
  }
  const courses = [...byCourse.values()]
    .map((e) => ({ courseId: e.courseId, title: e.title, attempts: e.attempts, avgScore: Math.round(e.sum / e.attempts), last: e.last }))
    .sort((a, b) => a.avgScore - b.avgScore).slice(0, 20);

  // Questions les plus ratées (au moins 2 essais)
  const q = new Map();
  for (const r of results) {
    for (const a of r.answers || []) {
      const k = `${r.quizId}:${a.id}`;
      const e = q.get(k) || { quizId: r.quizId, qid: a.id, courseId: r.courseId, tries: 0, wrong: 0 };
      e.tries += 1; if (!a.correct) e.wrong += 1;
      q.set(k, e);
    }
  }
  const worst = [...q.values()].filter((e) => e.tries >= 2 && e.wrong > 0)
    .sort((a, b) => b.wrong / b.tries - a.wrong / a.tries || b.tries - a.tries).slice(0, 12);
  const hardest = [];
  const quizCache = new Map();
  for (const e of worst) {
    if (!quizCache.has(e.quizId)) quizCache.set(e.quizId, await readJSON(paths.quizFile(e.quizId), null));
    const question = quizCache.get(e.quizId)?.questions?.find((x) => x.id === e.qid)?.question;
    hardest.push({
      question: question || "(question supprimée)", course: titles.get(e.courseId) || "Cours supprimé",
      tries: e.tries, wrong: e.wrong, failRate: Math.round((e.wrong / e.tries) * 100),
    });
  }
  res.json({ recent, courses, hardest, totalResults: results.length });
}));

// ── Exports CSV (ouvrables dans Excel) ───────────────────────────────────
const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
adminRouter.get("/export.csv", wrap(async (_req, res) => {
  const { profiles, results, titles, usage } = await loadAll();
  const names = new Map(profiles.map((p) => [p.id, p.name]));
  const lines = ["date;profil;cours;score_pourcent;points;points_max"];
  for (const r of [...results].sort((a, b) => (a.completedAt || "").localeCompare(b.completedAt || ""))) {
    lines.push([r.completedAt, names.get(r.profileId), titles.get(r.courseId) || "", r.percentage, r.score, r.maxScore].map(csvCell).join(";"));
  }
  lines.push("", "date;profil;minutes;sessions");
  for (const d of Object.keys(usage.daily).sort()) {
    for (const [pid, e] of Object.entries(usage.daily[d])) {
      lines.push([d, names.get(pid) || pid, minutes(e.s), e.n || 0].map(csvCell).join(";"));
    }
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="etudiantia_suivi_${today()}.csv"`);
  res.send("\ufeff" + lines.join("\r\n"));
}));
