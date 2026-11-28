// src/admin/main.jsx — point d'entrée du module /admin (page séparée de l'app des enfants)
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./admin.css";
import AdminApp from "./AdminApp";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <AdminApp />
  </StrictMode>
);

// Installation en app : service worker limité à /admin/
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/admin/sw.js", { scope: "/admin/" }).catch(() => {});
  });
}
