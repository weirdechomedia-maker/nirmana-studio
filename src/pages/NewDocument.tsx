import { useState } from "react";
import { ArrowLeft, ArrowRight, FilePlus2 } from "lucide-react";
import {
  createDocumentSettings,
  createNirmanaDocument,
} from "../engine/documentFactory";
import type { Orientation, PaperSize } from "../types/document";
import "./NewDocument.css";

interface Props {
  onBack: () => void;
  onCreate: (document: ReturnType<typeof createNirmanaDocument>) => void;
}

export default function NewDocument({ onBack, onCreate }: Props) {
  const [name, setName] = useState("Untitled Nirmana");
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
      alert("Ukuran kanvas harus lebih dari 0 dan maksimal 2000 mm.");
      return;
    }

    const settings = createDocumentSettings(paper, orientation, name.trim() || "Untitled Nirmana");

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
          <ArrowLeft size={17} /> Kembali
        </button>
        <span>NEW PROJECT / 001</span>
      </header>

      <div className="newdoc-content">
        <section className="newdoc-intro">
          <span className="eyebrow">START A NEW CREATION</span>
          <h1>Siapkan ruang<br /><em>berkaryamu.</em></h1>
          <p>Tentukan media kerja sebelum mulai bereksperimen dengan komposisi.</p>
        </section>

        <div className="setup-layout">
          <section className="setup-form">
            <label className="field-label" htmlFor="document-name">NAMA DOKUMEN</label>
            <input
              id="document-name"
              className="text-field"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Nama karya"
            />

            <label className="field-label">UKURAN KERTAS</label>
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
                     size === "A3" ? "297 × 420 mm" : "Atur sendiri"}
                  </span>
                </button>
              ))}
            </div>

            {paper === "CUSTOM" && (
              <div className="custom-fields">
                <label>Lebar (mm)
                  <input type="number" min="1" max="2000" value={customWidth}
                    onChange={(e) => setCustomWidth(Number(e.target.value))} />
                </label>
                <label>Tinggi (mm)
                  <input type="number" min="1" max="2000" value={customHeight}
                    onChange={(e) => setCustomHeight(Number(e.target.value))} />
                </label>
              </div>
            )}

            <label className="field-label">ORIENTASI</label>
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
              <FilePlus2 size={18} /> Buat Kanvas <ArrowRight size={18} />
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
