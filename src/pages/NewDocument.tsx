import NumericInput from "../components/NumericInput";
import { useState } from "react";
import { ArrowLeft, ArrowRight, FilePlus2 } from "lucide-react";
import {
  createDocumentSettings,
  createNirmanaDocument,
  formatNirmanaTimestampName,
} from "../engine/documentFactory";
import { useLang } from "../lib/i18n";
import type { Orientation, PaperSize } from "../types/document";
import "./NewDocument.css";

interface Props {
  onBack: () => void;
  onCreate: (document: ReturnType<typeof createNirmanaDocument>) => void;
  defaultName?: string;
}

export default function NewDocument({ onBack, onCreate, defaultName }: Props) {
  const initialName = defaultName || formatNirmanaTimestampName();
  const { pick } = useLang();
  const [name, setName] = useState(initialName);
  const [paper, setPaper] = useState<PaperSize>("A4");
  const [orientation, setOrientation] = useState<Orientation>("portrait");
  const [customWidth, setCustomWidth] = useState(210);
  const [customHeight, setCustomHeight] = useState(297);

  const base = paper === "A3"
    ? { width: 297, height: 420 }
    : { width: 210, height: 297 };

  const width = paper === "CUSTOM" ? customWidth : base.width;
  const height = paper === "CUSTOM" ? customHeight : base.height;
  const previewWidth = orientation === "portrait" ? width : height;
  const previewHeight = orientation === "portrait" ? height : width;

  function handleCreate() {
    if (width <= 0 || height <= 0 || width > 2000 || height > 2000) {
      alert(
        pick(
          "Ukuran kanvas harus lebih dari 0 dan maksimal 2000 mm.",
          "Canvas size must be greater than 0 and at most 2000 mm.",
        ),
      );
      return;
    }

    const settings = createDocumentSettings(paper, orientation, name.trim() || initialName);

    if (paper === "CUSTOM") {
      settings.width = orientation === "portrait" ? customWidth : customHeight;
      settings.height = orientation === "portrait" ? customHeight : customWidth;
    }

    onCreate(createNirmanaDocument(settings));
  }

  return (
    <main className="new-document">
      <header className="newdoc-header">
        <button className="back-button" onClick={onBack}>
          <ArrowLeft size={17} /> {pick("Kembali", "Back")}
        </button>
        <span>NEW PROJECT / 001</span>
      </header>

      <div className="newdoc-content">
        <section className="newdoc-intro">
          <span className="eyebrow">START A NEW CREATION</span>
          <h1>
            {pick(
              <>Siapkan ruang<br /><em>berkaryamu.</em></>,
              <>Set up your<br /><em>creative canvas.</em></>,
            )}
          </h1>
          <p>
            {pick(
              "Tentukan media kerja sebelum mulai bereksperimen dengan komposisi.",
              "Choose your canvas dimensions before building geometric & Op-Art compositions.",
            )}
          </p>
        </section>

        <div className="setup-layout">
          <section className="setup-form">
            <label className="field-label" htmlFor="document-name">
              {pick("NAMA DOKUMEN", "DOCUMENT NAME")}
            </label>
            <input
              id="document-name"
              className="text-field"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={pick("Nama karya", "Artwork title")}
            />

            <label className="field-label">{pick("UKURAN KERTAS", "PAPER SIZE")}</label>
            <div className="paper-options">
              {(["A4", "A3", "CUSTOM"] as PaperSize[]).map((size) => (
                <button
                  key={size}
                  className={`option-card ${paper === size ? "selected" : ""}`}
                  onClick={() => setPaper(size)}
                >
                  <strong>{size === "CUSTOM" ? "Custom" : size}</strong>
                  <span>
                    {size === "A4" ? "210 × 297 mm" :
                     size === "A3" ? "297 × 420 mm" : pick("Atur sendiri", "Custom mm")}
                  </span>
                </button>
              ))}
            </div>

            {paper === "CUSTOM" && (
              <div className="custom-fields">
                <label>{pick("Lebar (mm)", "Width (mm)")}
                  <NumericInput min={10} max={2000} integer value={customWidth} onCommit={setCustomWidth} />
                </label>
                <label>{pick("Tinggi (mm)", "Height (mm)")}
                  <NumericInput min={10} max={2000} integer value={customHeight} onCommit={setCustomHeight} />
                </label>
              </div>
            )}

            <label className="field-label">{pick("ORIENTASI", "ORIENTATION")}</label>
            <div className="orientation-options">
              <button className={orientation === "portrait" ? "selected" : ""}
                onClick={() => setOrientation("portrait")}>
                <span className="orientation-icon portrait-icon" /> Portrait
              </button>
              <button className={orientation === "landscape" ? "selected" : ""}
                onClick={() => setOrientation("landscape")}>
                <span className="orientation-icon landscape-icon" /> Landscape
              </button>
            </div>

            <button className="create-button" onClick={handleCreate}>
              <FilePlus2 size={18} /> {pick("Buat Kanvas", "Create Canvas")} <ArrowRight size={18} />
            </button>
          </section>

          <aside className="paper-preview">
            <span className="field-label">CANVAS PREVIEW</span>
            <div className="paper-stage">
              <div className="paper-sheet" style={{
                aspectRatio: `${previewWidth} / ${previewHeight}`,
              }}>
                <span>YOUR CANVAS</span>
              </div>
            </div>
            <div className="paper-meta">
              <strong>{paper === "CUSTOM" ? "Custom Size" : paper}</strong>
              <span>{previewWidth} × {previewHeight} mm</span>
              <span>{orientation === "portrait" ? "Vertical orientation" : "Horizontal orientation"}</span>
            </div>
          </aside>
        </div>
      </div>
    </main>
  );
}
