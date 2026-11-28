// src/components/LevelPicker.jsx — l'enfant choisit lui-même son niveau scolaire
import { SCHOOL_LEVELS, TIERS } from "../../shared/levels.js";

export default function LevelPicker({ current, first, busy, onSelect, onClose }) {
  const groups = Object.entries(TIERS).map(([tier, t]) => ({
    tier, label: t.label, items: SCHOOL_LEVELS.filter((l) => l.tier === tier),
  }));
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet level-sheet" role="dialog" aria-label="Choisir mon niveau" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <h2 className="level-title">{first ? "Dans quelle classe es-tu ? 🎓" : "Mon niveau scolaire 🎓"}</h2>
        <p className="level-help">Ça sert à adapter les résumés et les quiz à ton niveau. Tu pourras changer quand tu veux.</p>
        {groups.map((g) => (
          <div key={g.tier}>
            <p className="level-group">{g.label}</p>
            <div className="level-grid">
              {g.items.map((l) => (
                <button key={l.id} className="level-btn" aria-pressed={current === l.id} disabled={busy}
                  onClick={() => onSelect(l.id)}>{l.label}</button>
              ))}
            </div>
          </div>
        ))}
        {current && (
          <button className="sheet-btn" disabled={busy} onClick={() => onSelect(null)}>Ne pas préciser</button>
        )}
        <button className="sheet-close" onClick={onClose}>{first ? "Plus tard" : "Fermer"}</button>
      </div>
    </div>
  );
}
