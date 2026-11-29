// src/components/Notions.jsx — « Mes notions » : bilan acquise / à revoir + mini-fiche mémo (sans IA)
import { useState, useEffect } from "react";
import { api } from "../lib/api";
import { Mascot } from "../lib/images";

const GROUPS = [
  { status: "todo", title: "📌 À revoir", empty: null },
  { status: "new", title: "🌱 Pas encore assez de réponses", empty: null },
  { status: "ok", title: "✅ Acquises", empty: null },
];

function Fiche({ n, onStudy }) {
  const { keyPoints, tips, explanations } = n.fiche;
  const has = keyPoints.length || tips.length || explanations.length;
  return (
    <div className="notion-fiche">
      {!has && <p className="notion-line">Fais encore quelques quiz sur ce thème pour avoir une fiche.</p>}
      {keyPoints.length > 0 && (
        <div className="notion-block">
          <b>📖 À retenir du cours</b>
          <ul>{keyPoints.map((k, i) => <li key={i}>{k}</li>)}</ul>
        </div>
      )}
      {explanations.length > 0 && (
        <div className="notion-block">
          <b>💡 Pourquoi</b>
          <ul>{explanations.map((k, i) => <li key={i}>{k}</li>)}</ul>
        </div>
      )}
      {tips.length > 0 && (
        <div className="notion-block">
          <b>🧠 Astuces</b>
          <ul>{tips.map((k, i) => <li key={i}>{k}</li>)}</ul>
        </div>
      )}
      <button className="btn-new-quiz" onClick={() => onStudy(n.fallback ? { courseId: n.courseId } : { notion: n.key })}>
        🃏 Réviser {n.fallback ? "ce cours" : "cette notion"}
      </button>
    </div>
  );
}

export default function Notions({ onHome, onStudy }) {
  const [state, setState] = useState({ loading: true });
  const [open, setOpen] = useState(null);

  useEffect(() => {
    let alive = true;
    api.get("/notions")
      .then((r) => alive && setState({ loading: false, ...r }))
      .catch((e) => alive && setState({ loading: false, error: e.message }));
    return () => { alive = false; };
  }, []);

  if (state.loading) return <p className="loading-text">Je fais ton bilan…</p>;
  if (state.error) {
    return <div className="results-card"><p className="results-save-error">⚠️ {state.error}</p><button className="btn-home" onClick={onHome}>🏠 Accueil</button></div>;
  }
  if (!state.notions.length) {
    return (
      <div className="results-card">
        <Mascot mood="happy" size={140} />
        <h2 className="results-title">Pas encore de bilan 📊</h2>
        <p className="review-empty">Fais un quiz sur un de tes cours : tes notions apparaîtront ici.</p>
        <div className="results-actions"><button className="btn-home" onClick={onHome}>🏠 Accueil</button></div>
      </div>
    );
  }

  const { summary } = state;
  return (
    <div className="notions-wrap">
      <div className="notions-head">
        <button className="fc-close" onClick={onHome} aria-label="Retour à l'accueil">✕</button>
        <h2 className="notions-title">Mes notions</h2>
      </div>
      <p className="notions-sum">
        <b>{summary.ok}</b> acquise{summary.ok > 1 ? "s" : ""} · <b>{summary.todo}</b> à revoir{summary.new > 0 ? <> · <b>{summary.new}</b> à confirmer</> : null}
      </p>
      {GROUPS.map((g) => {
        const list = state.notions.filter((n) => n.status === g.status);
        if (!list.length) return null;
        return (
          <section key={g.status} className="notions-group">
            <h3>{g.title}</h3>
            {list.map((n) => (
              <div key={n.key} className={`notion-card notion-${n.status}`}>
                <button className="notion-row" onClick={() => setOpen(open === n.key ? null : n.key)} aria-expanded={open === n.key}>
                  <span className="notion-name">{n.label}{n.fallback && <small> (cours)</small>}</span>
                  <span className="notion-rate">{n.status === "new" ? `${n.attempts} rép.` : `${n.recentRate} %`}</span>
                  <span className="notion-chev">{open === n.key ? "▾" : "▸"}</span>
                </button>
                {open === n.key && <Fiche n={n} onStudy={onStudy} />}
              </div>
            ))}
          </section>
        );
      })}
      <p className="notions-note">« Acquise » = au moins 80 % de bonnes réponses sur tes 3 dernières réponses. Ce bilan compte les quiz de cours.</p>
    </div>
  );
}
