import {
  PAPER_DIMENSIONS,
  type DocumentLayer,
  type DocumentSettings,
  type NirmanaDocument,
  type Orientation,
  type PaperSize,
} from "../types/document";
import { generateUuid } from "../lib/uuid";

export function createDocumentSettings(
  paperSize: PaperSize = "A4",
  orientation: Orientation = "portrait",
  name = "Untitled Nirmana",
): DocumentSettings {
  const dimensions =
    paperSize === "CUSTOM"
      ? { width: 210, height: 297 }
      : PAPER_DIMENSIONS[paperSize];

  const width =
    orientation === "portrait" ? dimensions.width : dimensions.height;

  const height =
    orientation === "portrait" ? dimensions.height : dimensions.width;

  const now = new Date().toISOString();

  return {
    name,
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
