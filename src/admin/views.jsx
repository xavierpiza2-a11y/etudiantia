// src/admin/views.jsx — vues du tableau de bord (graphiques : recharts)
import { useState, useEffect } from "react";
import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, PieChart, Pie, Cell,
} from "recharts";
import { api, ApiError } from "../lib/api";
import { SCHOOL_LEVELS, getLevel } from "../../shared/levels.js";
import { fmtMin, fmtBytes, fmtDay, fmtDateTime, relTime, fmtUptime, ACTIVITY_LABELS } from "./format";

const GREEN = "#15803d", GOLD = "#ca8a04", BLUE = "#1d4ed8", GREY = "#cbd5cf";
const Kpi = ({ value, label }) => <div className="kpi"><b>{value}</b><small>{label}</small></div>;
const Chart = ({ children, height = 200 }) => (
  <div style={{ width: "100%", height }}><ResponsiveContainer>{children}</ResponsiveContainer></div>
);
const axis = { tick: { fontSize: 11 }, tickLine: false, axisLine: false };

// ═══════════════ Vue d'ensemble ═══════════════
export function Overview({ d }) {
  const k = d.kpis;
  return (
    <>
      {d.alerts.map((a, i) => <div key={i} className={`alert ${a.level}`}>{a.text}</div>)}
      <div className="grid">
        <Kpi value={`${k.activeToday}/${k.profiles}`} label="enfants actifs aujourd'hui" />
        <Kpi value={fmtMin(k.minutesToday)} label="temps aujourd'hui" />
        <Kpi value={fmtMin(k.minutes7d)} label="temps sur 7 jours" />
        <Kpi value={k.quizzes7d} label="quiz terminés (7 j)" />
        <Kpi value={k.avgScore7d == null ? "—" : `${k.avgScore7d} %`} label="score moyen (7 j)" />
        <Kpi value={k.aiCalls7d} label="appels IA (7 j)" />
      </div>
      <h2 className="t">Temps passé par jour (minutes)</h2>
      <div className="card"><Chart>
        <BarChart data={d.series}><CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="date" tickFormatter={fmtDay} interval={4} {...axis} /><YAxis width={30} {...axis} />
          <Tooltip labelFormatter={fmtDay} formatter={(v) => [`${v} min`, "Temps"]} />
          <Bar isAnimationActive={false} dataKey="minutes" fill={GREEN} radius={[4, 4, 0, 0]} /></BarChart>
      </Chart></div>
      <h2 className="t">Quiz terminés et score moyen</h2>
      <div className="card"><Chart>
        <LineChart data={d.series}><CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="date" tickFormatter={fmtDay} interval={4} {...axis} />
          <YAxis yAxisId="l" width={30} allowDecimals={false} {...axis} /><YAxis yAxisId="r" orientation="right" domain={[0, 100]} width={34} {...axis} />
          <Tooltip labelFormatter={fmtDay} />
          <Line isAnimationActive={false} yAxisId="l" dataKey="quizzes" name="Quiz" stroke={BLUE} strokeWidth={2} dot={false} />
          <Line isAnimationActive={false} yAxisId="r" dataKey="avgScore" name="Score moyen %" stroke={GOLD} strokeWidth={2} dot={false} connectNulls /></LineChart>
      </Chart></div>
      <h2 className="t">Activité récente</h2>
      <div className="card">
        {[...d.profiles].sort((a, b) => (b.lastSeen || "").localeCompare(a.lastSeen || "")).map((p) => (
          <div className="row sp" key={p.id} style={{ padding: "6px 0" }}>
            <span>{p.avatar} {p.name}</span><span className="muted sm">{relTime(p.lastSeen)} · {fmtMin(p.minutesToday)} aujourd'hui</span>
          </div>
        ))}
      </div>
    </>
  );
}

// ═══════════════ Enfants ═══════════════
const AI_OPTIONS = [["", "Limite générale"], ["0", "IA suspendue (0)"], ["5", "5 / jour"], ["10", "10 / jour"], ["20", "20 / jour"], ["30", "30 / jour"], ["50", "50 / jour"], ["100", "100 / jour"]];

function KidDetail({ p, onBack, reload }) {
  const [det, setDet] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => { api.get(`/admin/profiles/${p.id}`).then(setDet).catch((e) => setMsg(e.message)); }, [p.id, p.disabled, p.aiLimit, p.schoolLevel]);

  const act = async (fn, ok) => {
    setBusy(true); setMsg("");
    try { await fn(); await reload(); setMsg(ok); } catch (e) { setMsg(e instanceof ApiError ? e.message : "Erreur."); } finally { setBusy(false); }
  };
  const remove = () => {
    const typed = window.prompt(`Supprimer définitivement ${p.name} (profil, cours, quiz, résultats) ?\nFais d'abord une sauvegarde de data/.\nPour confirmer, tape le prénom : ${p.name}`);
    if (typed && typed.trim().toLowerCase() === p.name.toLowerCase()) {
      act(async () => { await api.del(`/admin/profiles/${p.id}`); onBack(); }, "Profil supprimé.");
    }
  };
  const acts = Object.entries(p.byActivity || {}).sort((a, b) => b[1] - a[1]);
  const maxAct = acts[0]?.[1] || 1;
  return (
    <>
      <button className="back" onClick={onBack}>← Retour</button>
      <div className="card row"><span className="av">{p.avatar}</span>
        <div style={{ flex: 1 }}><b>{p.name}</b> {p.disabled && <span className="pill off">suspendu</span>}
          <div className="muted sm">Niv. {p.level} · {p.xp} XP · série {p.streak} j · vu {relTime(p.lastSeen)}</div>
          <div className="muted sm">🎓 Classe : {getLevel(p.schoolLevel)?.label || "non précisée"}</div></div></div>
      <div className="card">
        <div className="row sp"><b>🔁 Révision espacée</b>
          <span className={`pill ${p.review.enabled ? "" : "mid"}`}>{p.review.enabled ? "activée" : "désactivée"}</span></div>
        <div className="muted sm" style={{ marginTop: 4 }}>
          {p.review.pending} question{p.review.pending > 1 ? "s" : ""} en file · {p.review.dueNow} à revoir aujourd'hui · {p.review.sessions30d} séance{p.review.sessions30d > 1 ? "s" : ""} (30 j)
          {p.review.successRate30d != null && ` · ${p.review.successRate30d} % de réussite`}
        </div>
        <div className="muted sm">Choix de l'enfant : il l'active ou la désactive lui-même dans son profil.</div>
      </div>
      <div className="card">
        <div className="row sp"><b>🎚️ Confiance (30 j)</b></div>
        {p.calibration.answered === 0 ? <div className="muted sm">Pas encore de réponses avec confiance déclarée.</div> : (
          <div className="muted sm" style={{ marginTop: 4 }}>
            💪 Sûr(e) : {p.calibration.sureRight + p.calibration.sureWrong} réponses, {Math.round((p.calibration.sureRight / Math.max(1, p.calibration.sureRight + p.calibration.sureWrong)) * 100)} % justes
            {" · "}🤔 Pas sûr(e) : {p.calibration.unsureRight + p.calibration.unsureWrong}, {Math.round((p.calibration.unsureRight / Math.max(1, p.calibration.unsureRight + p.calibration.unsureWrong)) * 100)} % justes
            {p.calibration.sureWrong > 0 && <><br /><b style={{ color: "var(--red)" }}>⚠️ {p.calibration.sureWrong} fois « sûr(e) mais faux »</b> : notions à reprendre.</>}
          </div>)}
        <div className="row sp" style={{ marginTop: 12 }}><b>📊 Notions</b></div>
        {!p.notions || p.notions.total === 0 ? <div className="muted sm">Pas encore de bilan (aucun quiz terminé).</div> : (
          <div className="muted sm" style={{ marginTop: 4 }}>
            ✅ {p.notions.ok} acquise{p.notions.ok > 1 ? "s" : ""} · 📌 {p.notions.todo} à revoir · 🌱 {p.notions.new} à confirmer
            {p.notions.toReview.length > 0 && <><br /><b>À revoir :</b> {p.notions.toReview.join(" · ")}</>}
          </div>)}
        <div className="row sp" style={{ marginTop: 12 }}><b>🎯 Défi du jour</b>
          <span className={`pill ${p.challenge.doneToday ? "" : "mid"}`}>{p.challenge.doneToday ? "fait aujourd'hui" : "pas encore fait"}</span></div>
        <div className="muted sm" style={{ marginTop: 4 }}>
          Série : {p.challenge.streak} j · {p.challenge.done30d} défi{p.challenge.done30d > 1 ? "s" : ""} (30 j)
          {p.challenge.successRate30d != null && ` · ${p.challenge.successRate30d} % de réussite`}
        </div>
        <div className="row sp" style={{ marginTop: 10 }}><b>🃏 Flashcards</b></div>
        <div className="muted sm">
          {p.flash.sessions30d} séance{p.flash.sessions30d > 1 ? "s" : ""} · {p.flash.cards30d} carte{p.flash.cards30d > 1 ? "s" : ""} (30 j)
          {p.flash.knownRate30d != null && ` · ${p.flash.knownRate30d} % « je savais »`}
        </div>
      </div>
      <div className="grid">
        <Kpi value={fmtMin(p.minutes7d)} label="temps (7 j)" /><Kpi value={fmtMin(p.minutes30d)} label="temps (30 j)" />
        <Kpi value={p.sessions30d} label="sessions (30 j)" /><Kpi value={p.quizzes30d} label="quiz (30 j)" />
        <Kpi value={p.avgScore30d == null ? "—" : `${p.avgScore30d} %`} label="score moyen (30 j)" /><Kpi value={p.courseCount} label="cours" />
      </div>
      {det && <>
        <h2 className="t">Temps par jour (min)</h2>
        <div className="card"><Chart height={160}><BarChart data={det.usage30}><XAxis dataKey="date" tickFormatter={fmtDay} interval={6} {...axis} /><YAxis width={28} {...axis} />
          <Tooltip labelFormatter={fmtDay} formatter={(v) => [`${v} min`, "Temps"]} /><Bar isAnimationActive={false} dataKey="minutes" fill={GREEN} radius={[3, 3, 0, 0]} /></BarChart></Chart></div>
      </>}
      {acts.length > 0 && <>
        <h2 className="t">Où passe le temps (30 j)</h2>
        <div className="card">{acts.map(([k, v]) => (
          <div key={k} style={{ margin: "6px 0" }}><div className="row sp sm"><span>{ACTIVITY_LABELS[k] || k}</span><span>{fmtMin(v)}</span></div>
            <div className="bar"><i style={{ width: `${(v / maxAct) * 100}%` }} /></div></div>))}</div>
      </>}
      {det && <>
        <h2 className="t">Derniers quiz</h2>
        <div className="card scroll"><table><tbody>
          {det.results.slice(0, 10).map((r) => (
            <tr key={r.id}><td>{fmtDateTime(r.completedAt)}</td><td>{r.course}</td><td><b>{r.percentage} %</b></td></tr>))}
          {det.results.length === 0 && <tr><td className="muted">Aucun quiz terminé.</td></tr>}
        </tbody></table></div>
        <h2 className="t">Cours ({det.courses.length})</h2>
        <div className="card scroll"><table><tbody>
          {det.courses.slice(0, 15).map((c) => (
            <tr key={c.id}><td>{c.summary?.title || "Cours sans titre"}</td><td className="muted">{fmtDay(c.createdAt?.slice(0, 10))}</td><td className="muted">{fmtBytes(c.storageBytes)}</td></tr>))}
        </tbody></table></div>
      </>}
      <h2 className="t">Actions</h2>
      <div className="card">
        <label className="sm muted">Classe (choisie par l'enfant, modifiable ici)</label>
        <select value={p.schoolLevel || ""} disabled={busy}
          onChange={(e) => act(() => api.patch(`/admin/profiles/${p.id}`, { schoolLevel: e.target.value || null }), "Classe mise à jour.")}>
          <option value="">Non précisée</option>
          {SCHOOL_LEVELS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
        </select>
        <label className="sm muted" style={{ display: "block", marginTop: 12 }}>Limite IA par jour</label>
        <select value={p.aiLimit == null ? "" : String(p.aiLimit)} disabled={busy}
          onChange={(e) => act(() => api.patch(`/admin/profiles/${p.id}`, { aiLimit: e.target.value === "" ? null : Number(e.target.value) }), "Limite mise à jour.")}>
          {AI_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <div className="btns" style={{ marginTop: 12 }}>
          <button className="btn" disabled={busy} onClick={() => act(() => api.patch(`/admin/profiles/${p.id}`, { disabled: !p.disabled }), p.disabled ? "Profil réactivé." : "Profil suspendu.")}>
            {p.disabled ? "▶ Réactiver" : "⏸ Suspendre"}</button>
          <button className="btn dan" disabled={busy} onClick={remove}>🗑 Supprimer…</button>
        </div>
        {msg && <p className="sm" role="status">{msg}</p>}
      </div>
    </>
  );
}

export function Kids({ d, reload }) {
  const [sel, setSel] = useState(null);
  const p = d.profiles.find((x) => x.id === sel);
  if (p) return <KidDetail p={p} onBack={() => setSel(null)} reload={reload} />;
  return (
    <>
      <h2 className="t" style={{ marginTop: 4 }}>Enfants ({d.profiles.length})</h2>
      {d.profiles.map((x) => (
        <div className="card kid" key={x.id} onClick={() => setSel(x.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setSel(x.id)}>
          <div className="row"><span className="av">{x.avatar}</span>
            <div style={{ flex: 1 }}><b>{x.name}</b> {x.disabled && <span className="pill off">suspendu</span>}
              <div className="muted sm">{getLevel(x.schoolLevel) ? `🎓 ${getLevel(x.schoolLevel).label} · ` : ""}Niv. {x.level} · {x.xp} XP · vu {relTime(x.lastSeen)}</div></div><span className="muted">›</span></div>
          <div className="row sp sm" style={{ marginTop: 8 }}>
            <span>⏱ {fmtMin(x.minutes7d)} /7 j</span><span>{x.review?.enabled ? `🔁 ${x.review.dueNow}` : ""}</span><span>{x.challenge?.streak > 0 ? `🎯 ${x.challenge.streak}` : ""}</span><span>📝 {x.quizzes30d} quiz</span><span>🎯 {x.avgScore30d == null ? "—" : `${x.avgScore30d} %`}</span><span>🔥 {x.streak}</span>
          </div>
        </div>
      ))}
    </>
  );
}

// ═══════════════ Résultats ═══════════════
export function Results() {
  const [ins, setIns] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => { api.get("/admin/insights").then(setIns).catch((e) => setErr(e.message)); }, []);
  if (err) return <div className="alert error">{err}</div>;
  if (!ins) return <p className="loading-text">Chargement…</p>;
  return (
    <>
      <h2 className="t" style={{ marginTop: 4 }}>Questions les plus ratées</h2>
      <div className="card">
        {ins.hardest.length === 0 && <p className="muted sm">Pas encore assez de réponses (il faut au moins 2 essais par question).</p>}
        {ins.hardest.map((h, i) => (
          <div key={i} style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
            <div>{h.question}</div>
            <div className="muted sm">{h.course} · <b style={{ color: "var(--red)" }}>{h.failRate} % d'échecs</b> ({h.wrong}/{h.tries})</div>
          </div>))}
      </div>
      <h2 className="t">Cours les plus difficiles (score moyen)</h2>
      <div className="card">
        {ins.courses.map((c) => (
          <div key={c.courseId} style={{ margin: "8px 0" }}>
            <div className="row sp sm"><span>{c.title}</span><span><b>{c.avgScore} %</b> · {c.attempts} essai{c.attempts > 1 ? "s" : ""}</span></div>
            <div className="bar"><i style={{ width: `${c.avgScore}%`, background: c.avgScore < 50 ? "var(--red)" : c.avgScore < 75 ? GOLD : GREEN }} /></div>
          </div>))}
        {ins.courses.length === 0 && <p className="muted sm">Aucun résultat pour l'instant.</p>}
      </div>
      <h2 className="t">Derniers quiz ({ins.totalResults} au total)</h2>
      <div className="card scroll"><table><thead><tr><th>Date</th><th>Enfant</th><th>Cours</th><th>Score</th></tr></thead><tbody>
        {ins.recent.map((r) => (
          <tr key={r.id}><td>{fmtDateTime(r.at)}</td><td>{r.avatar} {r.profile}</td><td>{r.course}</td><td><b>{r.percentage} %</b></td></tr>))}
      </tbody></table></div>
    </>
  );
}

// ═══════════════ IA ═══════════════
export function AiView({ d }) {
  const a = d.ai;
  const pie = [{ name: "Appels IA", value: a.calls, c: GREEN }, { name: "Évités (cache)", value: a.cacheHits, c: GREY }];
  return (
    <>
      <div className="grid">
        <Kpi value={a.calls} label="appels IA (total)" /><Kpi value={`${a.hitRate} %`} label="évités grâce au cache" />
        <Kpi value={`≈ ${a.estimatedCostUsd.toFixed(2)} $`} label="coût estimé (total)" />
        <Kpi value={`${(a.inputTokens / 1000).toFixed(0)} k`} label="tokens envoyés" /><Kpi value={`${(a.outputTokens / 1000).toFixed(0)} k`} label="tokens reçus" />
        <Kpi value={a.dailyLimit || "∞"} label="limite/jour/enfant" />
      </div>
      <p className="admin-note">Coût estimé avec {a.priceInput} $ / {a.priceOutput} $ par million de tokens (entrée / sortie). À ajuster avec AI_PRICE_INPUT_PER_MTOK et AI_PRICE_OUTPUT_PER_MTOK dans le .env. Modèles : {a.model}{a.modelQuiz !== a.model ? ` (quiz : ${a.modelQuiz})` : ""}.</p>
      <div className="two">
        <div><h2 className="t">Appels IA par jour</h2><div className="card"><Chart height={180}>
          <BarChart data={d.series}><XAxis dataKey="date" tickFormatter={fmtDay} interval={6} {...axis} /><YAxis width={26} allowDecimals={false} {...axis} />
            <Tooltip labelFormatter={fmtDay} /><Bar isAnimationActive={false} dataKey="aiCalls" name="Appels" fill={BLUE} radius={[3, 3, 0, 0]} /></BarChart></Chart></div></div>
        <div><h2 className="t">Appels vs cache</h2><div className="card"><Chart height={180}>
          <PieChart><Pie isAnimationActive={false} data={pie} dataKey="value" nameKey="name" innerRadius={42} outerRadius={70} label>{pie.map((e) => <Cell key={e.name} fill={e.c} />)}</Pie><Tooltip /></PieChart></Chart></div></div>
      </div>
      <h2 className="t">Aujourd'hui par enfant</h2>
      <div className="card">{d.profiles.map((p) => {
        const lim = p.aiLimit ?? a.dailyLimit;
        return (<div key={p.id} style={{ margin: "8px 0" }}><div className="row sp sm"><span>{p.avatar} {p.name}</span><span>{p.aiToday}{lim > 0 ? ` / ${lim}` : p.aiLimit === 0 ? " · suspendue" : ""}</span></div>
          {lim > 0 && <div className="bar"><i style={{ width: `${Math.min(100, (p.aiToday / lim) * 100)}%`, background: p.aiToday >= lim ? "var(--red)" : GREEN }} /></div>}</div>);
      })}</div>
    </>
  );
}

// ═══════════════ Système ═══════════════
const LOG_LABELS = { login: "Connexion", login_failed: "Échec clé d'accès", logout: "Déconnexion", profile_select: "Choix de profil", profile_create: "Profil créé", admin_login: "Connexion admin", admin_failed: "Échec PIN admin", admin_profile_update: "Modif. profil (admin)", admin_profile_delete: "Suppression profil (admin)" };

export function SystemView({ d }) {
  const s = d.system;
  const [logs, setLogs] = useState(null);
  useEffect(() => { api.get("/admin/logs?limit=60").then((r) => setLogs(r.logs)).catch(() => setLogs([])); }, [d.generatedAt]);
  const usedPct = s.disk ? Math.round(((s.disk.totalBytes - s.disk.freeBytes) / s.disk.totalBytes) * 100) : null;
  return (
    <>
      <div className="grid">
        <Kpi value={`v${s.version}`} label="version" /><Kpi value={fmtUptime(s.uptimeSec)} label="en marche depuis" /><Kpi value={`${s.memoryMb} Mo`} label="mémoire" />
        <Kpi value={s.logins7d} label="connexions (7 j)" /><Kpi value={s.failedLogins24h} label="échecs (24 h)" /><Kpi value={fmtBytes(s.dataBytes)} label="dossier data/" />
      </div>
      {s.disk && <><h2 className="t">Disque</h2><div className="card"><div className="row sp sm"><span>{usedPct} % utilisé</span><span>{fmtBytes(s.disk.freeBytes)} libres sur {fmtBytes(s.disk.totalBytes)}</span></div>
        <div className="bar" style={{ marginTop: 6 }}><i style={{ width: `${usedPct}%`, background: usedPct > 90 ? "var(--red)" : GREEN }} /></div>
        <p className="muted sm">Photos de cours : {fmtBytes(s.coursesBytes)} · cache IA : {fmtBytes(s.cacheBytes)}</p></div></>}
      <h2 className="t">Exports</h2>
      <div className="card btns">
        <a className="btn" style={{ display: "grid", placeItems: "center", textDecoration: "none" }} href="/api/admin/export.csv">📄 Suivi (CSV, Excel)</a>
        <a className="btn" style={{ display: "grid", placeItems: "center", textDecoration: "none" }} href="/api/admin/export">🗂 Toutes les données (JSON)</a>
      </div>
      <h2 className="t">Journal des connexions</h2>
      <div className="card scroll">{!logs ? <p className="muted sm">Chargement…</p> : (
        <table><thead><tr><th>Date</th><th>Événement</th><th>Détail</th></tr></thead><tbody>
          {logs.map((l, i) => (<tr key={i}><td>{fmtDateTime(l.t)}</td><td>{LOG_LABELS[l.event] || l.event}</td><td className="muted">{l.profile || ""} {l.ip}</td></tr>))}
        </tbody></table>)}</div>
    </>
  );
}
