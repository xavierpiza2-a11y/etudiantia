// src/components/Flashcards.jsx — flashcards automatiques (sans IA) : retourne, puis « je savais » / « à revoir »
import { useState, useEffect, useRef } from "react";
import { api } from "../lib/api";
import { Mascot } from "../lib/images";

// Met en valeur **mot** dans la phrase à trous complétée
function Filled({ text }) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
    p.startsWith("**") ? <strong key={i} className="fc-blank">{p.slice(2, -2)}</strong> : <span key={i}>{p}</span>
  );
}

const qs = (courseId, notion) => {
  const p = [];
  if (courseId) p.push(`courseId=${encodeURIComponent(courseId)}`);
  if (notion) p.push(`notion=${encodeURIComponent(notion)}`);
  return p.length ? `?${p.join("&")}` : "";
};

export default function Flashcards({ courseId, notion = null, onHome, onActivity }) {
  const [state, setState] = useState({ loading: true });
  const [i, setI] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [ratings, setRatings] = useState([]);
  const [end, setEnd] = useState(null); // résultat final
  const sent = useRef(false);

  useEffect(() => {
    let alive = true;
    api.get(`/flashcards${qs(courseId, notion)}`)
      .then((r) => alive && setState({ loading: false, ...r }))
      .catch((e) => alive && setState({ loading: false, error: e.message }));
    return () => { alive = false; };
  }, [courseId, notion]);

  const finish = async (all) => {
    if (sent.current) return;
    sent.current = true;
    setEnd({ known: all.filter((r) => r.known).length, total: all.length, saving: true });
    try {
      const out = await api.post("/flashcards/rate", { ratings: all });
      onActivity?.(out.activity);
      setEnd({ known: out.known, total: out.cards || all.length, gained: out.activity?.gained || 0 });
    } catch {
      setEnd({ known: all.filter((r) => r.known).length, total: all.length, error: true });
    }
  };

  const rate = (known) => {
    const card = state.cards[i];
    const all = [...ratings, { key: card.key, known }];
    setRatings(all);
    setFlipped(false);
    if (i + 1 >= state.cards.length) finish(all);
    else setI(i + 1);
  };

  const restart = () => {
    sent.current = false; setEnd(null); setRatings([]); setI(0); setFlipped(false); setState({ loading: true });
    api.get(`/flashcards${qs(courseId, notion)}`).then((r) => setState({ loading: false, ...r })).catch((e) => setState({ loading: false, error: e.message }));
  };

  if (state.loading) return <p className="loading-text">Je prépare tes cartes…</p>;
  if (state.error) return <div className="results-card"><p className="results-save-error">⚠️ {state.error}</p><button className="btn-home" onClick={onHome}>🏠 Accueil</button></div>;
  if (!state.cards.length) {
    return (
      <div className="results-card">
        <Mascot mood="happy" size={140} />
        <h2 className="results-title">Pas encore de cartes 🃏</h2>
        <p className="review-empty">Scanne un cours et fais un quiz : les cartes se créent toutes seules.</p>
        <div className="results-actions"><button className="btn-home" onClick={onHome}>🏠 Accueil</button></div>
      </div>
    );
  }
  if (end) {
    return (
      <div className="results-card">
        <Mascot mood={end.known >= end.total / 2 ? "win" : "happy"} size={150} />
        <h2 className="results-title">Séance terminée ! 🃏</h2>
        <div className="results-score-circle"><span className="results-score-pct">{end.known}/{end.total}</span><span className="results-score-pts">cartes sues</span></div>
        {end.gained > 0 && <div className="results-xp-gained">+{end.gained} XP gagnés 🎉</div>}
        {end.error && <div className="results-xp-gained results-save-error">⚠️ Progression non enregistrée</div>}
        <p className="review-empty">Les cartes « à revoir » reviendront plus souvent.</p>
        <div className="results-actions">
          <button className="btn-retry" onClick={restart} disabled={end.saving}>🔄 Encore</button>
          <button className="btn-home" onClick={onHome}>🏠 Accueil</button>
        </div>
      </div>
    );
  }

  const card = state.cards[i];
  return (
    <div className="fc-wrap">
      <div className="fc-head">
        <button className="fc-close" onClick={onHome} aria-label="Quitter">✕</button>
        <div className="fc-progress" role="progressbar" aria-valuemin={0} aria-valuemax={state.cards.length} aria-valuenow={i}>
          <i style={{ width: `${(i / state.cards.length) * 100}%` }} />
        </div>
        <span className="fc-count">{i + 1}/{state.cards.length}</span>
      </div>

      <button className={`fc-card ${flipped ? "flipped" : ""}`} onClick={() => setFlipped((f) => !f)}
        aria-label={flipped ? "Voir la question" : "Voir la réponse"}>
        <div className="fc-face fc-front">
          <span className="fc-course">{card.kind === "point" ? "🧠 Fiche mémo" : "❓ Question"} · {card.course}</span>
          <p className="fc-text">{card.front}</p>
          <span className="fc-hint">Touche pour retourner</span>
        </div>
        <div className="fc-face fc-back">
          <span className="fc-course">✅ Réponse</span>
          <p className="fc-text">{card.filled ? <Filled text={card.filled} /> : card.back}</p>
          {card.tip && <p className="fc-extra">💡 {card.tip}</p>}
          {!card.tip && card.explanation && <p className="fc-extra">{card.explanation}</p>}
        </div>
      </button>

      <div className="fc-actions">
        {flipped ? (
          <>
            <button className="fc-btn fc-no" onClick={() => rate(false)}>😕 À revoir</button>
            <button className="fc-btn fc-yes" onClick={() => rate(true)}>😎 Je savais</button>
          </>
        ) : (
          <button className="fc-btn fc-flip" onClick={() => setFlipped(true)}>Retourner la carte ↻</button>
        )}
      </div>
    </div>
  );
}
