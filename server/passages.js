// server/passages.js
// « Revoir le passage » : retrouve, SANS IA, le point clé du résumé qui correspond le mieux à une question.
// Méthode : recoupement de mots significatifs (sans accents, sans mots outils), pondérés par leur rareté.
// Si rien ne correspond assez, on ne propose pas de point précis (le résumé complet reste affiché).

const STOP = new Set(
  ("le la les un une des de du d l et ou en au aux ce cet cette ces se sa son ses leur leurs il elle ils elles on je tu " +
    "nous vous qui que quoi dont est sont etre etait ete sera ont avoir fait faire dans par pour sur sous avec sans plus " +
    "moins tres aussi comme mais donc car ni ne pas ca cela celui celle ceux selon entre vers chez lors peut peuvent doit " +
    "doivent quel quelle quels quelles vrai faux affirmation phrase suivante suivant parmi reponse complete cette cet " +
    "toujours jamais souvent quand ainsi alors depuis apres avant pendant").split(" ")
);

const strip = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function tokens(text) {
  return strip(text)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !STOP.has(t))
    .map((t) => (t.length > 4 && /[sx]$/.test(t) ? t.slice(0, -1) : t)); // pluriels simples
}

const MIN_SHARED = 2; // au moins 2 mots significatifs en commun
const MIN_SCORE = 1.5;

// Pour chaque question : index du point clé le plus proche, ou null
export function matchPassages(questions, keyPoints) {
  const kp = (keyPoints || []).map((t) => new Set(tokens(t)));
  const n = kp.length;
  const out = {};
  if (!n) return out;
  const df = new Map();
  for (const set of kp) for (const t of set) df.set(t, (df.get(t) || 0) + 1);
  const idf = (t) => Math.log(1 + n / (df.get(t) || 1));

  for (const q of questions || []) {
    // L'explication et la réponse disent le VRAI : elles pèsent plus que l'énoncé.
    // Une affirmation fausse (vrai/faux = faux) contient des mots du mauvais sujet : elle pèse moins.
    const query = new Map();
    const add = (list, w) => { for (const t of list) query.set(t, Math.max(query.get(t) || 0, w)); };
    add(tokens(q.question), q.type === "vrai_faux" && q.answer === false ? 0.5 : 1);
    if (typeof q.answer === "string") add(tokens(q.answer), 1.5);
    add(tokens(q.explanation), 1.5);
    let best = -1;
    let bestScore = 0;
    kp.forEach((set, i) => {
      let shared = 0;
      let score = 0;
      for (const [t, w] of query) if (set.has(t)) { shared += 1; score += idf(t) * w; }
      if (shared >= MIN_SHARED && score >= MIN_SCORE && score > bestScore) { best = i; bestScore = score; }
    });
    out[q.id] = best >= 0 ? best : null;
  }
  return out;
}
