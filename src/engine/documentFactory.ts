import {
  PAPER_DIMENSIONS,
  type DocumentLayer,
  type DocumentSettings,
  type NirmanaDocument,
  type Orientation,
  type PaperSize,
} from "../types/document";
import { generateUuid } from "../lib/uuid";

const ID_MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
  "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
] as const;

export function formatNirmanaTimestampName(
  dateInput: string | Date = new Date(),
  prefix = "Nirmana",
): string {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) {
    return `${prefix} 03 Des 2026 - 09.50`;
  }
  const dd = String(d.getDate()).padStart(2, "0");
  const mon = ID_MONTHS[d.getMonth()] ?? "Jan";
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${prefix} ${dd} ${mon} ${yyyy} - ${hh}.${mm}`;
}

export function getDisplayProjectName(project: NirmanaDocument): string {
  const raw = (project.settings.name || "").trim();
  if (!raw || /^untitled(\s+nirmana)?$/i.test(raw)) {
    return formatNirmanaTimestampName(
      project.settings.createdAt || project.settings.updatedAt || new Date(),
    );
  }
  return raw;
}

export function createDocumentSettings(
  paperSize: PaperSize = "A4",
  orientation: Orientation = "portrait",
  name?: string,
): DocumentSettings {
  const dimensions =
    paperSize === "CUSTOM"
      ? { width: 210, height: 297 }
      : PAPER_DIMENSIONS[paperSize];

  const width =
    orientation === "portrait" ? dimensions.width : dimensions.height;

  const height =
    orientation === "portrait" ? dimensions.height : dimensions.width;

  const nowDate = new Date();
  const now = nowDate.toISOString();
  const resolvedName =
    name && name.trim() && !/^untitled(\s+nirmana)?$/i.test(name.trim())
      ? name.trim()
      : formatNirmanaTimestampName(nowDate);

  return {
    name: resolvedName,
    paperSize,
    orientation,
    width,
    height,
    unit: "mm",
    background: "#ffffff",
    createdAt: now,
    updatedAt: now,
  };
}

export function createDefaultLayer(): DocumentLayer {
  return {
    id: generateUuid(),
    name: "Layer 1",
    visible: true,
    locked: false,
    order: 0,
  };
}

export function createNirmanaDocument(
  settings: DocumentSettings,
): NirmanaDocument {
  return {
    id: generateUuid(),
    version: 1,
    settings,
    objects: [],
    layers: [createDefaultLayer()],
  };
}
