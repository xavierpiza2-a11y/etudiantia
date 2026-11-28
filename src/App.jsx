// src/App.jsx
// Parcours : clé d'accès  →  choix du profil  →  application.
import { useState, useEffect, useCallback } from "react";
import { api, SESSION_INVALID_EVENT } from "./lib/api";
import { BADGES } from "./hooks/useXP";
import { Img, Mascot, SceneBackground } from "./lib/images";
import KeyScreen from "./components/KeyScreen";
import ProfileSelect from "./components/ProfileSelect";
import Navbar from "./components/Navbar";
import Upload from "./components/Upload";
import Summary from "./components/Summary";
import Quiz from "./components/Quiz";
import Dashboard from "./components/Dashboard";
import CourseList from "./components/CourseList";
import useUsagePing from "./hooks/useUsagePing";
import LevelPicker from "./components/LevelPicker";
import Review from "./components/Review";
import { toneFor } from "./lib/tone";
import { tierOf } from "../shared/levels.js";

// Toast de notification XP (+ nouveaux badges)
function XPToast({ gain, badges = [], onDone }) {
  useEffect(() => {
    const t = setTimeout(onDone, badges.length ? 4000 : 2500);
    return () => clearTimeout(t);
  }, []);
  const earned = badges.map((id) => BADGES.find((b) => b.id === id)).filter(Boolean);
  return (
    <div className="xp-toast" role="alert" aria-live="polite">
      <span className="xp-toast-icon">⚡</span>
      <span>+{gain} XP</span>
      {earned.map((b) => (
        <span key={b.id} className="xp-toast-badge" title={b.desc}>
          <Img name={`badge_${b.id}`} fallback={b.icon} size={26} /> {b.name}
        </span>
      ))}
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState(null); // null = chargement
  const [profile, setProfile] = useState(null);
  const [page, setPage] = useState("home"); // "home" | "course" | "quiz" | "dashboard" | "courses" | "review"
  const [activeCourse, setActiveCourse] = useState(null);
  const [activeQuiz, setActiveQuiz] = useState(null);
  const [xpToast, setXPToast] = useState(null);
  const [generatingQuiz, setGeneratingQuiz] = useState(false);
  const [quizError, setQuizError] = useState(null);
  const [quizScene, setQuizScene] = useState("quiz"); // "quiz" | "results"
  const [levelOpen, setLevelOpen] = useState(false);
  const [levelFirst, setLevelFirst] = useState(false);
  const [levelBusy, setLevelBusy] = useState(false);
  const [review, setReview] = useState(null); // { enabled, pending, dueNow, nextDue, doneToday }

  const resetNavigation = () => {
    setPage("home");
    setActiveCourse(null);
    setActiveQuiz(null);
    setQuizError(null);
  };

  const refreshSession = useCallback(async () => {
    try {
      const s = await api.get("/session");
      setSession(s);
      setProfile(s.profile || null);
      return s;
    } catch {
      setSession({ authenticated: false });
      setProfile(null);
      return null;
    }
  }, []);

  useEffect(() => {
    refreshSession();
    const onInvalid = () => {
      refreshSession().then(() => resetNavigation());
    };
    window.addEventListener(SESSION_INVALID_EVENT, onInvalid);
    return () => window.removeEventListener(SESSION_INVALID_EVENT, onInvalid);
  }, [refreshSession]);

  // Applique le résultat d'une action (XP gagnée, badges, profil mis à jour)
  const refreshReview = useCallback(async () => {
    try { setReview(await api.get("/review")); } catch { /* sans importance */ }
  }, []);

  const handleActivity = (activity) => {
    if (!activity) return;
    refreshReview();
    if (activity.profile) setProfile(activity.profile);
    if (activity.gained) setXPToast({ gain: activity.gained, badges: activity.newBadges || [], key: Date.now() });
  };

  const handleLogout = async () => {
    try {
      await api.post("/session/logout");
    } catch {
      /* déjà déconnecté */
    }
    resetNavigation();
    await refreshSession();
  };

  const handleSwitchProfile = async () => {
    try {
      await api.post("/session/profile", { profileId: null });
    } catch {
      /* ignore */
    }
    resetNavigation();
    await refreshSession();
  };

  // ── Upload terminé : le cours est analysé (ou récupéré du cache) ─────────
  const handleUploadComplete = ({ course, activity }) => {
    setActiveCourse(course);
    setQuizError(null);
    setPage("course");
    handleActivity(activity);
  };

  const handleOpenCourse = (course) => {
    setActiveCourse(course);
    setQuizError(null);
    setPage("course");
  };

  // ── Génération d'un quiz (ou récupération depuis le cache serveur) ───────
  const handleStartQuiz = async (quizConfig, { force = false } = {}) => {
    if (!activeCourse?.id) return;
    setGeneratingQuiz(true);
    setQuizError(null);
    try {
      const { quiz } = await api.post(`/courses/${activeCourse.id}/quiz`, { config: quizConfig, force });
      setActiveCourse((c) => ({ ...c, quizId: quiz.id, status: "ready" }));
      setActiveQuiz({ quizId: quiz.id, questions: quiz.questions });
      setPage("quiz");
    } catch (e) {
      setQuizError(e.message);
    } finally {
      setGeneratingQuiz(false);
    }
  };

  // Quiz déjà enregistré : chargé depuis le disque, aucun appel IA
  const handleLoadExistingQuiz = async () => {
    if (!activeCourse?.quizId) return;
    setQuizError(null);
    try {
      const { quiz } = await api.get(`/quizzes/${activeCourse.quizId}`);
      setActiveQuiz({ quizId: quiz.id, questions: quiz.questions });
      setPage("quiz");
    } catch (e) {
      setQuizError(e.message);
    }
  };

  const handleHome = () => {
    setPage("home");
    setActiveCourse(null);
    setActiveQuiz(null);
  };

  const handleNavigate = (p) => {
    if (p === "home") handleHome();
    else setPage(p);
  };

  // ── Rendu ────────────────────────────────────────────────────────────────
  // Niveau scolaire : on le demande une fois par session tant que l'enfant ne l'a pas choisi
  useEffect(() => {
    if (!profile || profile.disabled || profile.schoolLevel) return;
    let asked = false;
    try { asked = !!sessionStorage.getItem(`etudiantia_lv_${profile.id}`); } catch { /* ignore */ }
    if (!asked) { setLevelFirst(true); setLevelOpen(true); }
  }, [profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const closeLevel = () => {
    setLevelOpen(false);
    try { if (profile) sessionStorage.setItem(`etudiantia_lv_${profile.id}`, "1"); } catch { /* ignore */ }
  };
  const saveLevel = async (levelId) => {
    setLevelBusy(true);
    try {
      const out = await api.patch("/me", { schoolLevel: levelId });
      setProfile(out.profile);
      setLevelOpen(false);
    } catch { /* on garde la fenêtre ouverte : l'enfant peut réessayer */ } finally { setLevelBusy(false); }
  };

  // Révision espacée : nombre de questions à revoir aujourd'hui
  useEffect(() => {
    if (profile && !profile.disabled && profile.reviewEnabled) refreshReview();
    else setReview(null);
  }, [profile?.id, profile?.reviewEnabled]); // eslint-disable-line react-hooks/exhaustive-deps

  const patchMe = async (body) => {
    const out = await api.patch("/me", body);
    setProfile(out.profile);
    return out;
  };
  const toggleReview = () => patchMe({ reviewEnabled: !profile.reviewEnabled }).catch(() => {});
  const enableReviewFromQuiz = async () => {
    const out = await api.post("/review/enable-from-quiz", { quizId: activeQuiz?.quizId });
    setProfile(out.profile);
    setReview({ enabled: true, ...out.summary });
  };
  const dismissReviewInvite = () => patchMe({ reviewDismissed: true }).catch(() => {});

  // Mesure du temps passé (admin /admin) — uniquement quand un profil actif est ouvert
  useUsagePing(!!profile && !profile.disabled, page);

  if (!session) {
    return (
      <>
        <SceneBackground scene="login" />
        <div className="splash">
          <Mascot mood="think" size={110} />
          <div className="splash-spinner" />
        </div>
      </>
    );
  }

  if (!session.authenticated) {
    return (
      <>
        <SceneBackground scene="login" />
        <KeyScreen onSuccess={refreshSession} />
      </>
    );
  }

  if (!session.profile) {
    return (
      <>
        <SceneBackground scene="login" />
        <ProfileSelect
          canCreate={session.canCreateProfiles}
          onSelected={async () => {
            resetNavigation();
            await refreshSession();
          }}
          onLogout={handleLogout}
        />
      </>
    );
  }

  // Profil désactivé par l'administrateur → blocage total
  if (profile?.disabled) {
    return (
      <>
        <SceneBackground scene="login" />
        <div className="disabled-screen">
          <div className="disabled-card">
            <Mascot mood="sad" size={120} />
            <h2>Profil désactivé</h2>
            <p>Ce profil a été suspendu. Contacte l'administrateur pour plus d'informations.</p>
            <button className="btn-reset" onClick={handleSwitchProfile}>Changer de profil</button>
          </div>
        </div>
      </>
    );
  }

  const scene = page === "quiz" || page === "review" ? quizScene : "home";
  const tier = tierOf(profile?.schoolLevel);
  const tone = toneFor(tier);

  return (
    <div className="app" data-focus={page === "quiz" || page === "review"} data-tier={tier || undefined}>
      <SceneBackground scene={scene} />
      <Navbar
        profile={profile}
        currentPage={page}
        focus={page === "quiz" || page === "review"}
        onNavigate={handleNavigate}
        onSwitchProfile={handleSwitchProfile}
        onLogout={handleLogout}
        onChangeLevel={() => { setLevelFirst(false); setLevelOpen(true); }}
        onToggleReview={toggleReview}
        reviewDue={profile?.reviewEnabled ? review?.dueNow || 0 : 0}
      />

      <main className="main-content">
        {page === "home" && (
          <div className="home-page">
            <div className="home-hero">
              <div className="mascot-hero">
                <Mascot mood="happy" size={tone.mascot} />
                <div className="speech">
                  {tone.speech(profile.name)}
                </div>
              </div>
              <h1 className="hero-title">{tone.title} <span className="hero-accent">{tone.accent}</span></h1>
              <p className="hero-sub">{tone.sub}</p>
            </div>
            {profile.reviewEnabled && review && review.dueNow > 0 && (
              <button className="review-banner" onClick={() => setPage("review")}>
                <span className="review-banner-icon">🔁</span>
                <span><b>{review.dueNow} question{review.dueNow > 1 ? "s" : ""} à revoir aujourd'hui</b><small>Une séance courte, sans IA</small></span>
                <span className="review-banner-go">Go ›</span>
              </button>
            )}
            <Upload onComplete={handleUploadComplete} />
          </div>
        )}

        {page === "review" && (
          <Review onActivity={handleActivity} onHome={handleHome} onScene={setQuizScene} verdict={tone.verdict} />
        )}

        {page === "courses" && <CourseList onOpenCourse={handleOpenCourse} />}

        {page === "course" && activeCourse && (
          <Summary
            summary={activeCourse.summary}
            imageUrls={activeCourse.imageUrls}
            fromCache={activeCourse.fromCache}
            hasQuiz={!!activeCourse.quizId}
            onOpenQuiz={handleLoadExistingQuiz}
            onStartQuiz={handleStartQuiz}
            generating={generatingQuiz}
            error={quizError}
          />
        )}

        {page === "quiz" && activeQuiz && (
          <Quiz
            quizId={activeQuiz.quizId}
            questions={activeQuiz.questions}
            onActivity={handleActivity}
            onHome={handleHome}
            onScene={setQuizScene}
            verdict={tone.verdict}
            invite={!profile.reviewEnabled && !profile.reviewDismissed ? { onEnable: enableReviewFromQuiz, onDismiss: dismissReviewInvite } : null}
          />
        )}

        {page === "dashboard" && <Dashboard profile={profile} />}
      </main>

      {levelOpen && (
        <LevelPicker current={profile.schoolLevel} first={levelFirst} busy={levelBusy} onSelect={saveLevel} onClose={closeLevel} />
      )}

      {xpToast && (
        <XPToast key={xpToast.key} gain={xpToast.gain} badges={xpToast.badges} onDone={() => setXPToast(null)} />
      )}
    </div>
  );
}
