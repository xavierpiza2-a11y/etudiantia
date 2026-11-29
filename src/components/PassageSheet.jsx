// src/components/PassageSheet.jsx — « Revoir le passage » : le point du cours lié à la question, sans quitter le quiz
import { useState } from "react";

export default function PassageSheet({ data, index, onClose }) {
  const [showAll, setShowAll] = useState(index == null);
  const matched = index != null ? data.keyPoints[index] : null;
  const others = data.keyPoints.filter((_, i) => i !== index);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet level-sheet" role="dialog" aria-label="Revoir le passage du cours" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <h2 className="level-title">📖 Dans ton cours</h2>
        <p className="level-help">{data.title}</p>
        {matched ? (
          <div className="passage-hit"><span className="passage-label">Le passage qui correspond</span><p>{matched}</p></div>
        ) : (
          <p className="passage-none">Je n'ai pas trouvé de passage précis pour cette question : voici ton résumé.</p>
        )}
        {data.summary && <div className="passage-summary"><span className="passage-label">Résumé du cours</span><p>{data.summary}</p></div>}
        {others.length > 0 && (
          <>
            <button className="sheet-btn" onClick={() => setShowAll((v) => !v)}>
              {showAll ? "Masquer" : "Voir"} les autres points clés ({others.length})
            </button>
            {showAll && <ul className="passage-list">{others.map((t, i) => <li key={i}>{t}</li>)}</ul>}
          </>
        )}
        <button className="sheet-close" onClick={onClose}>Revenir au quiz</button>
      </div>
    </div>
  );
}
