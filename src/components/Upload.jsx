// src/components/Upload.jsx
// Scan d'un cours : compression côté navigateur → enregistrement sur le serveur (/data)
// → analyse IA seulement si ce cours n'est pas déjà connu (cache).
import { useState, useRef, useCallback, useEffect } from "react";
import { api } from "../lib/api";
import { Img, Mascot } from "../lib/images";

const MAX_IMAGE_DIMENSION = 1800;
const MAX_FILES = 5;

// Caméra intégrée disponible uniquement en HTTPS ou sur localhost.
// Sinon on bascule sur l'appareil photo natif du téléphone (input capture).
const HAS_LIVE_CAMERA =
  typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

function compressBlob(blob, maxDimension = MAX_IMAGE_DIMENSION) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const canvas = document.createElement("canvas");
      let { width, height } = img;
      if (width > maxDimension || height > maxDimension) {
        const ratio = Math.min(maxDimension / width, maxDimension / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Compression impossible"))),
        "image/jpeg",
        0.82
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Image illisible (format non pris en charge par ce navigateur)"));
    };
    img.src = url;
  });
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

const STEP_LABELS = {
  idle: "",
  compressing: "Compression des images…",
  uploading: "Enregistrement sur le serveur…",
  summarizing: "Claude analyse le cours…",
  done: "Prêt ! 🎉",
  error: "Une erreur est survenue",
};

// ── Composant Caméra (plein écran portrait + flash) ──
function CameraCapture({ onCapture, onClose, onNative }) {
  const videoRef = useRef();
  const streamRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(null);
  const [torchOn, setTorchOn] = useState(false);
  const [torchMsg, setTorchMsg] = useState("");
  const [ratio, setRatio] = useState(3 / 4); // proportions réelles de l'image de la caméra
  const [zoomCaps, setZoomCaps] = useState(null); // { min, max } si le téléphone sait dézoomer
  const [zoom, setZoom] = useState(1);
  const [info, setInfo] = useState("");
  // Téléphone / tablette : on affiche toujours le bouton flash (la détection du navigateur n'est pas fiable)
  const isTouch = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

  useEffect(() => {
    let cancelled = false;
    const start = async () => {
      try {
        // On demande l'image COMPLÈTE du capteur (3:4, haute résolution) : le portrait 9:16 d'avant
        // obligeait beaucoup de téléphones à recadrer l'image, d'où l'effet « zoom ».
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: "environment" },
              width: { ideal: 3024 },
              height: { ideal: 4032 },
              aspectRatio: { ideal: 3 / 4 },
              resizeMode: { ideal: "none" },
            },
            audio: false,
          });
        } catch (err) {
          if (err?.name === "NotAllowedError" || err?.name === "SecurityError") throw err;
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        }
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        videoRef.current.srcObject = stream;
        const track = stream.getVideoTracks()[0];
        const caps = track?.getCapabilities?.() || {};
        if (caps.zoom && Number.isFinite(caps.zoom.min) && caps.zoom.min < 1) {
          setZoomCaps({ min: caps.zoom.min, max: caps.zoom.max });
        }
        const st = track?.getSettings?.() || {};
        if (st.width && st.height) setRatio(st.width / st.height);
        setReady(true);
      } catch (e) {
        setError("Impossible d'accéder à la caméra : " + e.message);
      }
    };
    start();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // Le navigateur n'annonce pas toujours la torche : on essaie vraiment, et on explique si ça échoue
  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    setTorchMsg("");
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      const reglages = track.getSettings?.() || {};
      if (next && "torch" in reglages && reglages.torch === false) {
        throw new Error("le navigateur a ignoré la demande");
      }
      setTorchOn(next);
    } catch (e) {
      setTorchOn(false);
      const caps = track.getCapabilities?.() || {};
      const annonce = "torch" in caps ? "torche annoncée" : "torche non annoncée";
      setTorchMsg(`Flash indisponible sur cette caméra (${e?.name || "erreur"} — ${annonce}). Essaie « Appareil photo du téléphone ».`);
    }
  };

  // Dézoomer (ultra grand-angle) quand le téléphone le permet
  const applyZoom = async (value) => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ zoom: value }] });
      setZoom(value);
    } catch {
      setTorchMsg("Zoom indisponible sur cette caméra.");
    }
  };

  // Quand la vidéo démarre : proportions exactes + petit rappel de la résolution (4 s)
  const onVideoReady = () => {
    const v = videoRef.current;
    if (!v?.videoWidth || !v?.videoHeight) return;
    setRatio(v.videoWidth / v.videoHeight);
    setInfo(`${v.videoWidth}×${v.videoHeight}`);
    setTimeout(() => setInfo(""), 4000);
  };

  // Ouvre l'appareil photo natif du téléphone (qui a toujours son flash)
  const ouvrirNatif = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    onNative?.();
  };

  // On enregistre l'image COMPLÈTE de la caméra (aucun rognage)
  const capture = () => {
    const video = videoRef.current;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const canvas = document.createElement("canvas");
    canvas.width = vw;
    canvas.height = vh;
    canvas.getContext("2d").drawImage(video, 0, 0, vw, vh);
    canvas.toBlob(
      (blob) => {
        if (blob) onCapture(blob);
      },
      "image/jpeg",
      0.92
    );
  };

  return (
    <div className="camera-overlay camera-full">
      {error ? (
        <div className="camera-error">
          <p>{error}</p>
          <button className="btn-reset" onClick={onClose}>Fermer</button>
        </div>
      ) : (
        <>
          <div className="camera-stage" style={{ "--r": ratio }}>
            <video ref={videoRef} autoPlay playsInline muted className="camera-video-full" onLoadedMetadata={onVideoReady} />
            <div className="camera-frame-full" />
            {info && <div className="camera-info" role="status">{info}</div>}
          </div>
          {!ready && <div className="camera-loading">Démarrage de la caméra…</div>}
          <div className="camera-topbar">
            <button className="camera-round" onClick={onClose} aria-label="Fermer">✕</button>
            {zoomCaps && ready && (
              <div className="camera-zoom" role="group" aria-label="Zoom">
                {[zoomCaps.min, 1].map((z) => (
                  <button
                    key={z}
                    className={`camera-round camera-zoom-btn ${Math.abs(zoom - z) < 0.05 ? "camera-round-on" : ""}`}
                    onClick={() => applyZoom(z)}
                  >
                    ×{String(Math.round(z * 10) / 10).replace(".", ",")}
                  </button>
                ))}
              </div>
            )}
            {isTouch && ready && (
              <button
                className={`camera-round ${torchOn ? "camera-round-on" : ""}`}
                onClick={toggleTorch}
                aria-pressed={torchOn}
                aria-label={torchOn ? "Éteindre le flash" : "Allumer le flash"}
              >
                {torchOn ? "⚡ Flash" : "⚡ Off"}
              </button>
            )}
          </div>
          {torchMsg && <div className="camera-torch-msg" role="status">{torchMsg}</div>}
          <div className="camera-bottombar">
            {onNative && (
              <button className="camera-native" onClick={ouvrirNatif}>
                📱 Appareil photo du téléphone
              </button>
            )}
            <button
              className="camera-shutter"
              onClick={capture}
              disabled={!ready}
              aria-label="Prendre la photo"
            >
              <div className="shutter-inner" />
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ── Composant principal Upload ───────────────────────
export default function Upload({ onComplete }) {
  const [step, setStep] = useState("idle");
  const [capturedBlobs, setCapturedBlobs] = useState([]);
  const [previews, setPreviews] = useState([]);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(null);
  const [retryCourseId, setRetryCourseId] = useState(null); // cours enregistré mais analyse échouée
  const [cachedNote, setCachedNote] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const fileInputRef = useRef();
  const cameraInputRef = useRef();

  // Progression « douce » pendant l'analyse (l'API ne renvoie pas d'avancement réel)
  useEffect(() => {
    if (step !== "summarizing") return;
    const t = setInterval(() => setProgress((p) => (p < 92 ? p + 1 : p)), 700);
    return () => clearInterval(t);
  }, [step]);

  const syncPreviews = (blobs) => {
    const urls = blobs.map((b) => URL.createObjectURL(b));
    setPreviews((old) => {
      old.forEach((u) => URL.revokeObjectURL(u));
      return urls;
    });
  };

  const addFiles = useCallback((files) => {
    const valid = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (!valid.length) return;
    setCapturedBlobs((prev) => {
      const next = [...prev, ...valid].slice(0, MAX_FILES);
      syncPreviews(next);
      return next;
    });
    setError(null);
    setRetryCourseId(null);
  }, []);

  const handleCameraCapture = useCallback((blob) => {
    setCapturedBlobs((prev) => {
      if (prev.length >= MAX_FILES) return prev;
      const next = [...prev, blob];
      syncPreviews(next);
      return next;
    });
    setShowCamera(false);
  }, []);

  const removeImage = (index) => {
    setCapturedBlobs((prev) => {
      const next = prev.filter((_, i) => i !== index);
      syncPreviews(next);
      return next;
    });
  };

  const handleFileChange = (e) => {
    if (e.target.files?.length) addFiles(e.target.files);
    e.target.value = ""; // permet de re-sélectionner la même photo
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
  };

  const openCamera = () => {
    if (HAS_LIVE_CAMERA) setShowCamera(true);
    else cameraInputRef.current?.click();
  };

  const finish = (course, activity, fromCache) => {
    setProgress(100);
    setCachedNote(fromCache);
    setStep("done");
    setTimeout(() => onComplete({ course, activity }), fromCache ? 1400 : 800);
  };

  // Analyse d'un cours déjà enregistré (1re tentative ou « Réessayer »)
  const runSummarize = async (courseId, creationActivity) => {
    setStep("summarizing");
    setProgress(45);
    try {
      const { course, activity } = await api.post(`/courses/${courseId}/summarize`);
      finish(course, activity || creationActivity, false);
    } catch (e) {
      setError("Erreur analyse : " + e.message);
      setRetryCourseId(courseId);
      setStep("error");
    }
  };

  const handleAnalyze = useCallback(async () => {
    if (!capturedBlobs.length) return;
    setError(null);
    setRetryCourseId(null);
    setStep("compressing");
    setProgress(10);

    let payload;
    try {
      const compressed = await Promise.all(capturedBlobs.map((b) => compressBlob(b)));
      payload = await Promise.all(compressed.map(async (b) => ({ base64: await blobToBase64(b) })));
    } catch (e) {
      setError("Erreur compression : " + e.message);
      setStep("error");
      return;
    }

    setStep("uploading");
    setProgress(25);
    let created;
    try {
      created = await api.post("/courses", { images: payload });
    } catch (e) {
      setError("Erreur enregistrement : " + e.message);
      setStep("error");
      return;
    }

    if (!created.needsAnalysis) {
      // Cours déjà analysé auparavant : aucun appel à l'IA
      finish(created.course, created.activity, true);
      return;
    }
    await runSummarize(created.course.id, created.activity);
  }, [capturedBlobs, onComplete]);

  const handleReset = () => {
    previews.forEach((u) => URL.revokeObjectURL(u));
    setStep("idle");
    setCapturedBlobs([]);
    setPreviews([]);
    setProgress(0);
    setError(null);
    setRetryCourseId(null);
    setCachedNote(false);
  };

  const isProcessing = !["idle", "error"].includes(step);

  return (
    <div className="upload-container">
      {showCamera && (
        <CameraCapture
          onCapture={handleCameraCapture}
          onClose={() => setShowCamera(false)}
          onNative={() => {
            setShowCamera(false);
            cameraInputRef.current?.click();
          }}
        />
      )}

      {!isProcessing ? (
        <div className="upload-panel">
          <div
            className={`drop-zone ${dragOver ? "drag-over" : ""} ${capturedBlobs.length > 0 ? "has-images" : ""}`}
            onClick={() => capturedBlobs.length < MAX_FILES && fileInputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === "Enter" && fileInputRef.current?.click()}
          >
            {capturedBlobs.length === 0 ? (
              <>
                <div className="drop-zone-icon">📄</div>
                <p className="drop-zone-title">Ajoute les pages de ton cours</p>
                <p className="drop-zone-sub">Prends-les en photo ou choisis-les dans ta galerie</p>
                <p className="drop-zone-hint">Jusqu'à {MAX_FILES} pages</p>
              </>
            ) : (
              <div className={`previews-grid previews-${Math.min(capturedBlobs.length, 5)}`}>
                {previews.map((url, i) => (
                  <div key={url} className="preview-item">
                    <img src={url} alt={`Page ${i + 1}`} className="preview-thumb" />
                    <button
                      className="preview-remove"
                      onClick={(e) => { e.stopPropagation(); removeImage(i); }}
                      aria-label={`Supprimer page ${i + 1}`}
                    >
                      ✕
                    </button>
                    <span className="preview-label">Page {i + 1}</span>
                  </div>
                ))}
                {capturedBlobs.length < MAX_FILES && (
                  <div className="preview-add" onClick={(e) => { e.stopPropagation(); fileInputRef.current?.click(); }}>
                    <span>+</span>
                    <span className="preview-add-label">Ajouter</span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="upload-actions">
            <button className="btn-camera" onClick={openCamera} disabled={capturedBlobs.length >= MAX_FILES}>
              <Img name="icon_camera" fallback="📷" size={30} /> Caméra
            </button>
            <button
              className="btn-file"
              onClick={() => fileInputRef.current?.click()}
              disabled={capturedBlobs.length >= MAX_FILES}
            >
              <Img name="icon_file" fallback="🖼️" size={30} /> Fichier
            </button>
            {capturedBlobs.length > 0 && (
              <button className="btn-reset-sm" onClick={handleReset}>
                🗑 Tout effacer
              </button>
            )}
          </div>

          <p className="upload-count">
            {capturedBlobs.length} / {MAX_FILES} page{capturedBlobs.length > 1 ? "s" : ""}
          </p>

          {error && (
            <div className="upload-error-box">
              <Mascot mood="sad" size={80} />
              <p className="upload-error">{error}</p>
            </div>
          )}

          {(retryCourseId || capturedBlobs.length > 0) && (
            <div className="action-bar">
              {retryCourseId ? (
                <button className="btn-analyze" onClick={() => runSummarize(retryCourseId, null)}>
                  🔄 Réessayer l'analyse (images déjà enregistrées)
                </button>
              ) : (
                <button className="btn-analyze" onClick={handleAnalyze}>
                  Analyser {capturedBlobs.length > 1 ? `les ${capturedBlobs.length} pages` : "la page"} →
                </button>
              )}
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleFileChange}
            style={{ display: "none" }}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileChange}
            style={{ display: "none" }}
          />
        </div>
      ) : (
        <div className="processing-card">
          <Mascot mood={step === "done" ? "win" : "think"} size={120} />
          {previews.length > 0 && (
            <div className={`previews-grid previews-${Math.min(previews.length, 5)}`}>
              {previews.map((url, i) => (
                <img key={url} src={url} alt={`Page ${i + 1}`} className="preview-thumb" />
              ))}
            </div>
          )}
          <div className="processing-info">
            <div className="processing-header">
              <p className="processing-label">
                {step === "done" && cachedNote
                  ? "Cours déjà connu — récupéré sans appel IA 💾"
                  : STEP_LABELS[step]}
              </p>
              {previews.length > 1 && <span className="processing-pages">{previews.length} pages</span>}
            </div>
            <div className="progress-bar-track">
              <div
                className="progress-bar-fill"
                style={{ width: `${progress}%` }}
                role="progressbar"
                aria-valuenow={progress}
                aria-valuemin={0}
                aria-valuemax={100}
              />
            </div>
            <p className="progress-pct">{progress}%</p>
          </div>
        </div>
      )}
    </div>
  );
}
