// src/components/Quiz.jsx
import { useState, useEffect, useRef } from "react";
import { api } from "../lib/api";
import { XP_REWARDS, isAnswerCorrect } from "../hooks/useXP";
import { Img, Mascot } from "../lib/images";

// Composant : question QCM
function QCMQuestion({ question, onAnswer, answered }) {
  const [selected, setSelected] = useState(null);

  const handleSelect = (option) => {
    if (answered) return;
    setSelected(option);
    onAnswer(option === question.answer, option);
  };

  const getOptionStyle = (option) => {
    if (!answered) return selected === option ? "option selected" : "option";
    if (option === question.answer) return "option correct";
    if (option === selected && option !== question.answer) return "option wrong";
    return "option";
  };

  return (
    <div className="question-body">
      <p className="question-text">{question.question}</p>
      <div className="options-grid">
        {question.options.map((opt, i) => (
          <button
            key={i}
            className={getOptionStyle(opt)}
            onClick={() => handleSelect(opt)}
            disabled={answered}
          >
            <span className="option-letter">{String.fromCharCode(65 + i)}</span>
            <span>{opt}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// Composant : question Vrai/Faux
function VraiFauxQuestion({ question, onAnswer, answered }) {
  const [selected, setSelected] = useState(null);

  const handleSelect = (value) => {
    if (answered) return;
    setSelected(value);
    onAnswer(value === question.answer, value);
  };

  const getBtnStyle = (value) => {
    if (!answered) return selected === value ? "vf-btn selected" : "vf-btn";
    if (value === question.answer) return "vf-btn correct";
    if (value === selected && value !== question.answer) return "vf-btn wrong";
    return "vf-btn";
  };

  return (
    <div className="question-body">
      <p className="question-text">{question.question}</p>
      <div className="vf-row">
        <button className={getBtnStyle(true)} onClick={() => handleSelect(true)} disabled={answered}>
          ✅ Vrai
        </button>
        <button className={getBtnStyle(false)} onClick={() => handleSelect(false)} disabled={answered}>
          ❌ Faux
        </button>
      </div>
    </div>
  );
}

// Composant : texte à trous
function TexteTrousQuestion({ question, onAnswer, answered }) {
  const [input, setInput] = useState("");
  const [showHint, setShowHint] = useState(false);
  const inputRef = useRef();

  const handleSubmit = () => {
    if (answered || !input.trim()) return;
    const isCorrect = isAnswerCorrect(question, input);
    onAnswer(isCorrect, input.trim());
  };

  // Afficher la phrase avec le trou mis en évidence
  const parts = question.question.split("____");

  return (
    <div className="question-body">
      <p className="question-text trous-text">
        {parts[0]}
        <span className="trous-blank">
          {answered ? (
            <span className={isAnswerCorrect(question, input) ? "correct-word" : "wrong-word"}>
              {answered ? question.answer : "____"}
            </span>
          ) : (
            "____"
          )}
        </span>
        {parts[1]}
      </p>
      {!answered && (
        <div className="trous-input-row">
          <input
            ref={inputRef}
            className="trous-input"
            type="text"
            placeholder="Ta réponse…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
            enterKeyHint="done"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
          />
          {question.hint && (
            <button className="hint-btn" onClick={() => setShowHint(!showHint)}>
              💡
            </button>
          )}
          <button className="submit-btn" onClick={handleSubmit} disabled={!input.trim()}>
            Valider
          </button>
        </div>
      )}
      {showHint && !answered && (
        <p className="hint-text">Indice : {question.hint}</p>
      )}
    </div>
  );
}

// Badge de type de question
const TYPE_META = {
  qcm: { label: "QCM", color: "#7C3AED", icon: "🎯", img: "type_qcm" },
  vrai_faux: { label: "Vrai / Faux", color: "#F59E0B", icon: "⚡", img: "type_vrai_faux" },
  texte_a_trous: { label: "Texte à trous", color: "#10B981", icon: "✍️", img: "type_texte_a_trous" },
};

// Composant résultat final
function QuizResults({ score, maxScore, questions, answers, xpGained: serverXP, saveError, onRetry, onHome, verdict, reviewMode, invite }) {
  const [inviteState, setInviteState] = useState("idle"); // idle | busy | done | hidden
  const missed = answers.filter((a) => !a?.correct).length;
  const pct = Math.round((score / maxScore) * 100);
  const stars = pct >= 90 ? 3 : pct >= 60 ? 2 : pct >= 30 ? 1 : 0;
  const xpGained = serverXP ?? (reviewMode ? 0 : pct === 100 ? XP_REWARDS.QUIZ_COMPLETE + XP_REWARDS.PERFECT_SCORE : XP_REWARDS.QUIZ_COMPLETE);

  return (
    <div className="results-card">
      <Mascot mood={pct >= 60 ? "win" : pct >= 30 ? "happy" : "sad"} size={150} />
      <div className="results-stars">{"⭐".repeat(stars)}{"🌑".repeat(3 - stars)}</div>
      <h2 className="results-title">
        {pct === 100 ? (verdict?.perfect || "Parfait !") : pct >= 60 ? (verdict?.good || "Bien joué !") : (verdict?.keep || "Continue !")}
      </h2>
      <div className="results-score-circle">
        <span className="results-score-pct">{pct}%</span>
        <span className="results-score-pts">{score} / {maxScore} pts</span>
      </div>
      {saveError ? (
        <div className="results-xp-gained results-save-error">⚠️ Résultat non enregistré : {saveError}</div>
      ) : (
        xpGained > 0 ? <div className="results-xp-gained">+{xpGained} XP gagnés 🎉</div>
          : <div className="results-xp-gained">Séance terminée, bravo ! 🔁</div>
      )}

      {(invite || inviteState === "done") && missed > 0 && inviteState !== "hidden" && (
        <div className="review-invite">
          {inviteState === "done" ? (
            <p><b>🔁 C'est activé !</b> Je te reproposerai tes erreurs demain, puis dans 3 jours et dans 7 jours. Tu peux l'arrêter quand tu veux dans ton profil.</p>
          ) : (
            <>
              <p><b>🔁 Veux-tu revoir tes erreurs ?</b> Je te les reproposerai demain, dans 3 jours puis dans 7 jours : c'est comme ça qu'on retient le mieux.</p>
              <div className="review-invite-actions">
                <button className="btn-retry" disabled={inviteState === "busy"}
                  onClick={async () => { setInviteState("busy"); try { await invite.onEnable(); setInviteState("done"); } catch { setInviteState("idle"); } }}>
                  Activer</button>
                <button className="btn-home" disabled={inviteState === "busy"}
                  onClick={() => { invite.onDismiss(); setInviteState("hidden"); }}>Pas maintenant</button>
              </div>
            </>
          )}
        </div>
      )}

      <div className="results-breakdown">
        {questions.map((q, i) => (
          <div key={q.id} className={`result-row ${answers[i]?.correct ? "ok" : "ko"}`}>
            <span>{answers[i]?.correct ? "✅" : "❌"}</span>
            <span className="result-q-text">{q.question.replace("____", "___")}</span>
            <span className="result-pts">+{answers[i]?.correct ? q.points : 0}</span>
          </div>
        ))}
      </div>

      <div className="results-actions">
        {!reviewMode && <button className="btn-retry" onClick={onRetry}>🔄 Refaire</button>}
        <button className="btn-home" onClick={onHome}>🏠 Accueil</button>
      </div>
    </div>
  );
}

// Composant principal Quiz
export default function Quiz({ quizId, questions, onActivity, onHome, onScene, verdict, onSubmit, reviewMode, invite, quitMessage }) {
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState([]);
  const [answered, setAnswered] = useState(false);
  const [showExplanation, setShowExplanation] = useState(false);
  const [lastCorrect, setLastCorrect] = useState(null);
  const [finished, setFinished] = useState(false);
  const [score, setScore] = useState(0);
  const [serverXP, setServerXP] = useState(null);
  const [saveError, setSaveError] = useState(null);

  const feedbackRef = useRef(null);

  const current = questions[currentIdx];
  const meta = TYPE_META[current?.type] || TYPE_META.qcm;

  // Décor : « quiz » pendant les questions, « résultats » à la fin
  useEffect(() => {
    onScene?.(finished ? "results" : "quiz");
    return () => onScene?.("quiz");
  }, [finished]);

  // Le retour (bonne/mauvaise réponse + explication) est toujours amené à l'écran
  useEffect(() => {
    if (showExplanation) {
      feedbackRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [showExplanation]);

  const handleQuit = () => {
    if (window.confirm(quitMessage || (reviewMode ? "Quitter la révision ? Tes réponses de cette séance seront perdues." : "Quitter le quiz ? Ta progression sur ce quiz sera perdue."))) onHome();
  };

  const handleAnswer = async (isCorrect, value) => {
    setAnswered(true);
    setLastCorrect(isCorrect);
    setShowExplanation(true);

    const pts = isCorrect ? current.points : 0;
    const newScore = score + pts;
    const newAnswers = [...answers, { correct: isCorrect, value, points: pts }];

    setScore(newScore);
    setAnswers(newAnswers);

    // Dernière question : le serveur calcule le score officiel, l'XP et les badges
    if (currentIdx === questions.length - 1) {
      try {
        const payload = questions.map((q, i) => ({ id: q.id, value: newAnswers[i]?.value ?? null }));
        const { activity } = await (onSubmit ? onSubmit(payload) : api.post(`/quizzes/${quizId}/results`, { answers: payload }));
        setServerXP(activity?.gained ?? null);
        onActivity?.(activity);
      } catch (e) {
        console.error("Erreur sauvegarde résultat:", e);
        setSaveError(e.message);
      }
    }
  };

  const handleNext = () => {
    if (currentIdx === questions.length - 1) {
      setFinished(true);
    } else {
      setCurrentIdx((i) => i + 1);
      setAnswered(false);
      setShowExplanation(false);
      setLastCorrect(null);
    }
  };

  const handleRetry = () => {
    setCurrentIdx(0);
    setAnswers([]);
    setAnswered(false);
    setShowExplanation(false);
    setLastCorrect(null);
    setFinished(false);
    setScore(0);
    setServerXP(null);
    setSaveError(null);
  };

  if (finished) {
    const maxScore = questions.reduce((acc, q) => acc + q.points, 0);
    return (
      <QuizResults
        score={score}
        maxScore={maxScore}
        questions={questions}
        answers={answers}
        xpGained={serverXP}
        saveError={saveError}
        onRetry={handleRetry}
        onHome={onHome}
        verdict={verdict}
        reviewMode={reviewMode}
        invite={invite}
      />
    );
  }

  return (
    <div className="quiz-wrapper">
      {/* Header progression */}
      <div className="quiz-header">
        <button className="quiz-quit" onClick={handleQuit} aria-label="Quitter le quiz">✕</button>
        <div className="quiz-progress-track">
          <div
            className="quiz-progress-fill"
            style={{ width: `${((currentIdx) / questions.length) * 100}%` }}
          />
        </div>
        <span className="quiz-counter">{currentIdx + 1} / {questions.length}</span>
      </div>

      {/* Carte question */}
      <div
        className="question-card"
        style={{ "--type-color": meta.color }}
        key={currentIdx} // force re-mount pour reset state interne
      >
        <div className="question-type-badge">
          <Img name={meta.img} fallback={meta.icon} size={28} />
          <span>{meta.label}</span>
          <span className="question-pts">+{current.points} pts</span>
        </div>

        {current.type === "qcm" && (
          <QCMQuestion question={current} onAnswer={handleAnswer} answered={answered} />
        )}
        {current.type === "vrai_faux" && (
          <VraiFauxQuestion question={current} onAnswer={handleAnswer} answered={answered} />
        )}
        {current.type === "texte_a_trous" && (
          <TexteTrousQuestion question={current} onAnswer={handleAnswer} answered={answered} />
        )}

        {/* Feedback */}
        {showExplanation && (
          <div
            ref={feedbackRef}
            className={`feedback-box ${lastCorrect ? "feedback-correct" : "feedback-wrong"}`}
          >
            <p className="feedback-title">
              {lastCorrect ? `✅ +${current.points} pts !` : "❌ Pas tout à fait…"}
            </p>
            <p className="feedback-explanation">{current.explanation}</p>
            {current.why_not && (
              <p className="feedback-note feedback-whynot">
                <strong>🔍 Pièges :</strong> {current.why_not}
              </p>
            )}
            {current.tip && (
              <p className="feedback-note feedback-tip">
                <strong>💡 Astuce :</strong> {current.tip}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Bouton suivant : barre fixe en bas de l'écran, à portée du pouce */}
      {showExplanation && (
        <div className="action-bar">
          <button className="btn-next" onClick={handleNext}>
            {currentIdx === questions.length - 1 ? "Voir les résultats 🏁" : "Question suivante →"}
          </button>
        </div>
      )}

      {/* Score courant */}
      <div className="quiz-score-bar">
        Score : <strong>{score} pts</strong>
      </div>
    </div>
  );
}
