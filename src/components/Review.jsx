// src/components/Review.jsx — séance de révision espacée (questions du jour, sans appel IA)
import { useState, useEffect } from "react";
import { api } from "../lib/api";
import { Mascot } from "../lib/images";
import Quiz from "./Quiz";

export default function Review({ onActivity, onHome, onScene, verdict }) {
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    let alive = true;
    api.get("/review/session")
      .then((r) => alive && setState({ loading: false, ...r }))
      .catch((e) => alive && setState({ loading: false, error: e.message }));
    return () => { alive = false; };
  }, []);

  if (state.loading) return <p className="loading-text">Je prépare tes questions…</p>;
  if (state.error) {
    return <div className="results-card"><p className="results-save-error">⚠️ {state.error}</p><button className="btn-home" onClick={onHome}>🏠 Accueil</button></div>;
  }
  if (!state.questions.length) {
    return (
      <div className="results-card">
        <Mascot mood="win" size={140} />
        <h2 className="results-title">Rien à revoir aujourd'hui ! 🎉</h2>
        <p className="review-empty">Reviens demain : tes prochaines questions arriveront quand il sera temps.</p>
        <div className="results-actions"><button className="btn-home" onClick={onHome}>🏠 Accueil</button></div>
      </div>
    );
  }
  return (
    <Quiz
      quizId="review" questions={state.questions} reviewMode verdict={verdict}
      onSubmit={(answers) => api.post("/review/complete", { answers })}
      onActivity={onActivity} onHome={onHome} onScene={onScene}
    />
  );
}
