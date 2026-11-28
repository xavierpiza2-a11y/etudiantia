// src/components/Challenge.jsx — « Défi du jour » : 5 questions mélangées de tous les cours (sans IA)
import { useState, useEffect } from "react";
import { api } from "../lib/api";
import { Mascot } from "../lib/images";
import Quiz from "./Quiz";

export default function Challenge({ onActivity, onHome, onScene, verdict }) {
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    let alive = true;
    api.get("/challenge/session")
      .then((r) => alive && setState({ loading: false, ...r }))
      .catch((e) => alive && setState({ loading: false, error: e.message }));
    return () => { alive = false; };
  }, []);

  if (state.loading) return <p className="loading-text">Je prépare ton défi…</p>;
  if (state.error) {
    return <div className="results-card"><p className="results-save-error">⚠️ {state.error}</p><button className="btn-home" onClick={onHome}>🏠 Accueil</button></div>;
  }
  if (state.done) {
    return (
      <div className="results-card">
        <Mascot mood="win" size={140} />
        <h2 className="results-title">Défi du jour terminé ! 🎯</h2>
        <div className="results-score-circle"><span className="results-score-pct">{state.result.correct}/{state.result.total}</span><span className="results-score-pts">bonnes réponses</span></div>
        <p className="review-empty">Reviens demain pour un nouveau défi.</p>
        <div className="results-actions"><button className="btn-home" onClick={onHome}>🏠 Accueil</button></div>
      </div>
    );
  }
  if (!state.available || !state.questions.length) {
    return (
      <div className="results-card">
        <Mascot mood="happy" size={140} />
        <h2 className="results-title">Pas encore de défi 🎯</h2>
        <p className="review-empty">Fais d'abord un quiz sur un de tes cours : le défi utilisera tes questions.</p>
        <div className="results-actions"><button className="btn-home" onClick={onHome}>🏠 Accueil</button></div>
      </div>
    );
  }
  return (
    <Quiz
      quizId="challenge" questions={state.questions} reviewMode verdict={verdict}
      quitMessage="Quitter le défi ? Tes réponses seront perdues, mais tu pourras le refaire aujourd'hui."
      onSubmit={(answers) => api.post("/challenge/complete", { answers })}
      onActivity={onActivity} onHome={onHome} onScene={onScene}
    />
  );
}
