# 🎓 Etudiantia

Scanne tes cours en photo, laisse l'IA (Claude) créer un résumé et des quiz, puis progresse avec XP, niveaux, badges et séries de jours.

**Auto-hébergé** : une seule image Docker, pensée pour une **VM Ubuntu sur Freebox** — aucun compte Google, Firebase ou Cloudflare.

## ✨ Fonctionnalités

- 🔑 **Accès par clé** (définie dans `.env`), puis **choix du profil** façon Netflix
- 📸 Scan de 1 à 5 pages (caméra ou fichiers) → résumé, points clés, difficulté
- 🎯 Quiz personnalisables : QCM, Vrai/Faux, Textes à trous (tolérants aux accents et à la casse)
- 💾 **Tout est conservé dans `/data`** (photos, résumés, quiz, résultats) : réviser ne coûte **aucun appel IA**
- ♻️ **Cache intelligent** : mêmes photos ou même synthèse + même répartition de quiz → résultat réutilisé
- 🏆 XP, niveaux, badges, séries de jours (calculés côté serveur)
- 📱 **Pensé pour le smartphone** : barre d'onglets en bas, boutons larges, actions principales à portée du pouce, installable sur l'écran d'accueil
- 🎨 **Style cartoon** avec mascotte, décors et badges **générés par IA** (import depuis le téléphone, prompts fournis → [IMAGES-IA.md](IMAGES-IA.md))
- 🛠️ **Espace admin** (PIN) : profils, appels IA évités, tokens, stockage, journal des connexions, images, export
- 🔄 **`update-freebox.sh`** : mise à jour (manuelle ou automatique chaque nuit) avec sauvegarde de `/data` et retour arrière automatique

## 🎓 Niveau scolaire

Chaque enfant choisit lui-même sa classe (CP → études supérieures) dans son profil (menu Profil → « Mon niveau »).
Le niveau précis est transmis à l'IA pour adapter résumés et quiz ; le palier (primaire / collège / lycée et +)
règle le ton de l'interface. Les résumés et quiz sont mis en cache par niveau. Visible et modifiable dans `/admin`.

## 🎚️ Confiance et 📖 « Revoir le passage »

Avant de répondre, l'enfant peut indiquer « 💪 Sûr(e) » ou « 🤔 Pas sûr(e) » (facultatif, désactivable dans son profil).
Le bilan met en avant les « sûr mais faux » (à corriger en priorité) et les « pas sûr mais juste ».
Après une erreur, « 📖 Revoir le passage » affiche le point clé du cours lié à la question, sans quitter le quiz.
Le rapprochement se fait sans IA (recoupement de mots, l'explication pèse plus que l'énoncé) ; sans correspondance
suffisante, seul le résumé est montré. Calibration par enfant visible dans `/admin`.

## 🎯 Défi du jour et 🃏 Flashcards

Sans appel IA (aucun coût) : tout est construit à partir des quiz et des résumés déjà enregistrés.
**Défi du jour** : 5 questions mélangées de tous les cours, identiques toute la journée, un défi par jour
(+25 XP, bonus parfait et série de jours). Privilégie les questions jamais vues ou ratées, évite celles de la veille,
max 2 par cours. Les erreurs alimentent la révision espacée si elle est activée. Données : `data/challenge/`.
**Flashcards** : une carte par question de quiz et par point clé de résumé ; l'enfant se note « je savais » / « à revoir »
(les cartes à revoir reviennent plus souvent). Mélangées depuis l'accueil ou par cours. Données : `data/flashcards/`.

## 🔁 Révision espacée

Optionnelle, activée ou désactivée par l'enfant lui-même (menu Profil, ou invitation après un quiz raté).
Chaque question ratée revient à J+1, J+3 puis J+7 (réussie : étape suivante ; ratée : retour à J+1).
Séance courte (10 questions max) sans appel IA, +20 XP la première séance du jour. Données : `data/review/<profil>.json`.
Désactivée, la file est conservée mais plus alimentée ; suivi dans `/admin`.

## 🛠️ Module d'administration (`/admin`)

Page séparée de l'app des enfants : `https://ton-domaine/admin` (connexion par `ADMIN_PIN`, cookie distinct des profils).
Installable comme une app (menu du navigateur → « Installer l'application »).
Tableaux de bord : vue d'ensemble, enfants (temps passé, sessions, scores), résultats (questions les plus ratées),
IA (appels, cache, coût estimé), système (disque, connexions, journal), images. Exports CSV/JSON.
Le temps passé est mesuré dans `data/usage.json` (écran visible uniquement).

## 🚀 Installation

👉 **[INSTALLATION.md](INSTALLATION.md)** — guide complet pas à pas (création de la VM sur la Freebox, Docker, `.env`, premier démarrage, mises à jour, sauvegardes, dépannage).

Résumé express (VM Ubuntu avec Docker déjà installé) :

```bash
git clone https://github.com/xavierpiza2-a11y/etudiantia.git && cd etudiantia
cp .env.example .env && nano .env        # ACCESS_KEY, ADMIN_PIN, ANTHROPIC_API_KEY
docker compose up -d --build
./update-freebox.sh --install-cron 04:00 # mises à jour automatiques
```

Puis ouvre `http://IP-DE-LA-VM:8080`.

## 🧱 Architecture

```
Navigateur ──HTTP──▶ Conteneur Docker (Node 22 + Express)
                       ├─ interface React/Vite compilée (dist/)
                       ├─ API /api  (session, profils, cours, quiz, résultats, admin)
                       ├─ appels à l'API Anthropic (la clé reste côté serveur)
                       └─ /data  ◀── volume ./data (jamais touché par les mises à jour)
```

```
server/    API Express (auth, stockage JSON, cache IA, admin, images, Anthropic)
shared/    règles d'XP / niveaux / badges + registre des images partagés client + serveur
scripts/   génération du guide d'images (IMAGES-IA.md)
src/       interface React
docker/    entrypoint du conteneur
```

## 🔐 Sécurité

- Clé d'accès comparée à temps constant, session par cookie signé (HMAC) `HttpOnly`
- Blocage 15 min après 8 mauvaises clés ou PINs consécutifs (par adresse IP)
- Chaque profil ne voit que ses propres cours, images et quiz
- Score, XP et badges calculés par le serveur (pas de triche côté navigateur)
- Conteneur exécuté sans privilèges, en-têtes de sécurité (CSP stricte), polices embarquées (aucune requête externe)
- Le serveur **refuse de démarrer** sans clé d'accès

## 🧑‍💻 Développement local

```bash
npm install
# .env : ACCESS_KEY=..., ADMIN_PIN=..., ANTHROPIC_API_KEY=..., DATA_DIR=./data-dev
npm run dev:server    # API sur http://localhost:3000
npm run dev           # interface Vite (proxy /api → :3000)
```

## 📝 Licence

Projet personnel.
