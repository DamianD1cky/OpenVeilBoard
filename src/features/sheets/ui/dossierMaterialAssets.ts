import type { CSSProperties } from "react";
import type { DossierSystemId } from "../domain/types";

import cainBack from "../assets/dossier-materials/cain-back.webp";
import cainCover from "../assets/dossier-materials/cain-cover.webp";
import cainSpine from "../assets/dossier-materials/cain-spine.webp";
import cocBack from "../assets/dossier-materials/coc-back.webp";
import cocCover from "../assets/dossier-materials/coc-cover.webp";
import cocSpine from "../assets/dossier-materials/coc-spine.webp";
import dndBack from "../assets/dossier-materials/dnd-back.webp";
import dndCover from "../assets/dossier-materials/dnd-cover.webp";
import dndSpine from "../assets/dossier-materials/dnd-spine.webp";
import genericBack from "../assets/dossier-materials/generic-back.webp";
import genericCover from "../assets/dossier-materials/generic-cover.webp";
import genericSpine from "../assets/dossier-materials/generic-spine.webp";
import paperInsert from "../assets/dossier-materials/paper-insert.webp";
import paperRoughness from "../assets/dossier-materials/paper-roughness.webp";

export interface DossierMaterialTextures {
  cover: string;
  back: string;
  spine: string;
  insert: string;
  roughness: string;
}

export const DOSSIER_MATERIAL_TEXTURES: Record<
  DossierSystemId,
  DossierMaterialTextures
> = {
  generic: {
    cover: genericCover,
    back: genericBack,
    spine: genericSpine,
    insert: paperInsert,
    roughness: paperRoughness,
  },
  cain: {
    cover: cainCover,
    back: cainBack,
    spine: cainSpine,
    insert: paperInsert,
    roughness: paperRoughness,
  },
  coc: {
    cover: cocCover,
    back: cocBack,
    spine: cocSpine,
    insert: paperInsert,
    roughness: paperRoughness,
  },
  dnd: {
    cover: dndCover,
    back: dndBack,
    spine: dndSpine,
    insert: paperInsert,
    roughness: paperRoughness,
  },
  city_of_mist: {
    cover: cainBack,
    back: cainBack,
    spine: cainSpine,
    insert: paperInsert,
    roughness: paperRoughness,
  },
};

export function getDossierMaterialStyle(
  system: DossierSystemId,
): CSSProperties {
  const tex = DOSSIER_MATERIAL_TEXTURES[system];
  return {
    "--folder-cover-tex": `url("${tex.cover}")`,
    "--folder-back-tex": `url("${tex.back}")`,
    "--folder-spine-tex": `url("${tex.spine}")`,
    "--folder-insert-tex": `url("${tex.insert}")`,
    "--folder-rough-tex": `url("${tex.roughness}")`,
  } as CSSProperties;
}
