// src/admin/AdminApp.jsx — module d'administration : connexion PIN, onglets, rafraîchissement auto
import { useState, useEffect, useCallback } from "react";
import { api, ApiError, SESSION_INVALID_EVENT } from "../lib/api";
import { Overview, Kids, Results, AiView, SystemView } from "./views";
import AdminImages from "./AdminImages";

const TABS = [
  { id: "overview", icon: "📊", label: "Vue" },
  { id: "kids", icon: "🧒", label: "Enfants" },
  { id: "results", icon: "🏆", label: "Résultats" },
  { id: "ai", icon: "🤖", label: "IA" },
  { id: "system", icon: "🖥️", label: "Système" },
  { id: "images", icon: "🖼️", label: "Images" },
];

function Login({ onDone, pinConfigured }) {
  const [pin, setPin] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      await api.post("/admin/login", { pin });
      onDone();
    } catch (ex) {
      setErr(ex instanceof ApiError ? ex.message : "Erreur inattendue.");
    } finally { setBusy(false); }
  };
  return (
    <form className="login card" onSubmit={submit}>
      <img className="logo" src="/admin/icon-192.png" alt="" />
      <h2 style={{ margin: "0 0 4px" }}>Etudiantia · Admin</h2>
      <p className="muted sm" style={{ marginTop: 0 }}>Espace réservé à l'administrateur.</p>
      {pinConfigured === false ? (
        <p className="err">L'administration est désactivée : ajoute ADMIN_PIN dans le fichier .env puis redémarre.</p>
      ) : (
        <>
          <input type="password" inputMode="text" autoComplete="current-password" autoFocus
            placeholder="Code PIN administrateur" value={pin} onChange={(e) => setPin(e.target.value)} />
          {err && <p className="err" role="alert">{err}</p>}
          <button className="btn pri" style={{ width: "100%", marginTop: 12 }} disabled={busy || !pin}>
            {busy ? "Connexion…" : "Se connecter"}
          </button>
        </>
      )}
    </form>
  );
}

export default function AdminApp() {
  const [auth, setAuth] = useState("loading"); // loading | login | ready
  const [pinConfigured, setPinConfigured] = useState(true);
  const [tab, setTab] = useState(() => (location.hash || "#overview").slice(1));
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const checkAuth = useCallback(async () => {
    try {
      const me = await api.get("/admin/me");
      setPinConfigured(me.pinConfigured);
      setAuth(me.admin ? "ready" : "login");
    } catch { setAuth("login"); }
  }, []);
  useEffect(() => { checkAuth(); }, [checkAuth]);
  useEffect(() => {
    const onInvalid = () => { setData(null); setAuth("login"); };
    window.addEventListener(SESSION_INVALID_EVENT, onInvalid);
    return () => window.removeEventListener(SESSION_INVALID_EVENT, onInvalid);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.get("/admin/dashboard"));
      setError("");
    } catch (ex) {
      if (!(ex instanceof ApiError && ex.status === 401)) setError(ex.message || "Chargement impossible.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    if (auth !== "ready") return undefined;
    load();
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, 60000);
    return () => clearInterval(t);
  }, [auth, load]);

  const go = (id) => { setTab(id); history.replaceState(null, "", `#${id}`); window.scrollTo(0, 0); };
  const logout = async () => { try { await api.post("/admin/logout"); } catch { /* ignore */ } setData(null); setAuth("login"); };

  if (auth === "loading") return <p className="loading-text">Chargement…</p>;
  if (auth === "login") return <Login pinConfigured={pinConfigured} onDone={() => setAuth("ready")} />;

  const current = TABS.some((t) => t.id === tab) ? tab : "overview";
  return (
    <div className="adm">
      <header className="adm-header">
        <h1>Etudiantia · Admin</h1>
        <button onClick={load} aria-label="Actualiser" disabled={loading}>{loading ? "…" : "↻"}</button>
        <button onClick={logout} aria-label="Se déconnecter">Quitter</button>
      </header>
      <main className="adm-main">
        {error && <div className="alert error">{error}</div>}
        {current === "images" ? <AdminImages /> : !data ? <p className="loading-text">Chargement des données…</p> : (
          <>
            {current === "overview" && <Overview d={data} />}
            {current === "kids" && <Kids d={data} reload={load} />}
            {current === "results" && <Results />}
            {current === "ai" && <AiView d={data} />}
            {current === "system" && <SystemView d={data} />}
            <p className="muted sm" style={{ textAlign: "center" }}>
              Mis à jour à {new Date(data.generatedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} · actualisation auto 60 s
            </p>
          </>
        )}
      </main>
      <nav className="adm-tabs" aria-label="Navigation">
        {TABS.map((t) => (
          <button key={t.id} className={current === t.id ? "on" : ""} onClick={() => go(t.id)}>
            <span>{t.icon}</span><span>{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
