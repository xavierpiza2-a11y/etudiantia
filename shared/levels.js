// shared/levels.js — niveaux scolaires (partagé serveur + interface)
// Le niveau précis est transmis à l'IA ; le « palier » règle le style (ludique → sobre).

export const TIERS = {
  primaire: { label: "Primaire", style: "ludique" },
  college: { label: "Collège", style: "équilibré" },
  lycee: { label: "Lycée et +", style: "sobre" },
};

export const SCHOOL_LEVELS = [
  { id: "cp", label: "CP", tier: "primaire", age: "6-7 ans" },
  { id: "ce1", label: "CE1", tier: "primaire", age: "7-8 ans" },
  { id: "ce2", label: "CE2", tier: "primaire", age: "8-9 ans" },
  { id: "cm1", label: "CM1", tier: "primaire", age: "9-10 ans" },
  { id: "cm2", label: "CM2", tier: "primaire", age: "10-11 ans" },
  { id: "6e", label: "6e", tier: "college", age: "11-12 ans" },
  { id: "5e", label: "5e", tier: "college", age: "12-13 ans" },
  { id: "4e", label: "4e", tier: "college", age: "13-14 ans" },
  { id: "3e", label: "3e", tier: "college", age: "14-15 ans" },
  { id: "2nde", label: "2nde", tier: "lycee", age: "15-16 ans" },
  { id: "1re", label: "1re", tier: "lycee", age: "16-17 ans" },
  { id: "tle", label: "Terminale", tier: "lycee", age: "17-18 ans" },
  { id: "sup", label: "Études supérieures", tier: "lycee", age: "18 ans et +" },
];

const BY_ID = new Map(SCHOOL_LEVELS.map((l) => [l.id, l]));

export const isValidLevel = (id) => typeof id === "string" && BY_ID.has(id);
export const getLevel = (id) => BY_ID.get(id) || null;
export const tierOf = (id) => BY_ID.get(id)?.tier || null;

// Consigne ajoutée aux prompts de l'IA. Vide si aucun niveau n'est choisi (comportement d'origine).
export function levelPromptHint(id, kind) {
  const l = BY_ID.get(id);
  if (!l) return "";
  const who =
    l.id === "sup"
      ? "L'élève est en études supérieures"
      : `L'élève est en ${l.label} (${l.age})`;
  if (l.tier === "primaire") {
    return kind === "quiz"
      ? `${who}. Adapte TOUT à cet âge : questions courtes, mots simples, une seule notion par question, difficulté du programme de ${l.label} (pas plus). Explications, pièges et astuces avec des mots d'enfant, des images concrètes, un ton chaleureux et encourageant (quelques émojis possibles).`
      : `${who}. Écris pour un enfant de cet âge : phrases courtes, mots simples (explique entre parenthèses chaque mot difficile), exemples de la vie quotidienne, ton chaleureux et encourageant. Reste fidèle au contenu du cours.`;
  }
  if (l.tier === "college") {
    return kind === "quiz"
      ? `${who}. Adapte au programme de ${l.label} : vocabulaire du cours, questions progressives avec quelques questions de réflexion. Explications claires, astuces mémo concrètes, ton motivant sans être enfantin.`
      : `${who}. Écris pour un collégien : vocabulaire du programme de ${l.label} défini quand il est nouveau, phrases claires, ton motivant sans être enfantin. Reste fidèle au contenu du cours.`;
  }
  return kind === "quiz"
    ? `${who}. Adapte au niveau (${l.label}) : vocabulaire précis, questions plus exigeantes (raisonnement, liens entre notions, pièges subtils). Explications rigoureuses et concises, ton sobre.`
    : `${who}. Écris pour ce niveau (${l.label}) : vocabulaire précis, synthèse structurée et rigoureuse, liens entre les notions, ton sobre. Reste fidèle au contenu du cours.`;
}
