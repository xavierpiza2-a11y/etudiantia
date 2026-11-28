// src/lib/tone.js — ton de l'interface selon le palier scolaire choisi par l'enfant
// (sans niveau choisi : le ton d'origine, identique à « collège »).
const COLLEGE = {
  speech: (n) => `Salut ${n} ! On révise quoi aujourd'hui ?`,
  title: "Scanne. Révise.", accent: "Progresse.",
  sub: "Prends en photo ton cours et laisse l'IA créer ton quiz personnalisé.",
  verdict: { perfect: "Parfait !", good: "Bien joué !", keep: "Continue !" },
  mascot: 118,
};
export const TONES = {
  primaire: {
    speech: (n) => `Salut ${n} ! Prêt pour une nouvelle mission ? 🚀`,
    title: "Scanne. Joue.", accent: "Gagne des XP !",
    sub: "Prends ton cours en photo : l'IA crée ton quiz-jeu rien que pour toi !",
    verdict: { perfect: "Champion ! 🏆", good: "Super ! 🎉", keep: "Courage, on réessaie ! 💪" },
    mascot: 132,
  },
  college: COLLEGE,
  lycee: {
    speech: (n) => `Bonjour ${n}. Quel cours veux-tu travailler ?`,
    title: "Scanne. Comprends.", accent: "Retiens.",
    sub: "Photographie ton cours : résumé et quiz adaptés à ton niveau.",
    verdict: { perfect: "Maîtrisé", good: "Bon résultat", keep: "À consolider" },
    mascot: 96,
  },
};
export const toneFor = (tier) => TONES[tier] || COLLEGE;
