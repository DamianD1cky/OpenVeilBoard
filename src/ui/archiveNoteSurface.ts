import type { Note } from "../domain/types.ts";
import { paperAspect, resolveNoteCoverImageUrl } from "../domain/geometry.js";
import { hasNoteBurn } from "../features/polaroids/noteBurnHooks.js";

export { resolveNoteCoverImageUrl, hasNoteBurn };

export const REAL_PIN_COLORS: Readonly<Record<string, string>> = {
  red: "#a63125",
  blue: "#49687e",
  green: "#587257",
  yellow: "#bd984e",
  black: "#35312b",
};

export function resolvePinColor(pinColor?: string | null): string {
  if (!pinColor) return REAL_PIN_COLORS.red;
  return REAL_PIN_COLORS[pinColor] ?? REAL_PIN_COLORS.red;
}

export function shouldShowNotePin(
  note: Pick<Note, "cardStyle">,
  terminalMode?: string | null,
): boolean {
  return note.cardStyle !== "id_card" && !terminalMode;
}

export function cardWidthFactorForNote(note: Pick<Note, "cardStyle">): number {
  if (note.cardStyle === "polaroid") return 0.72;
  if (note.cardStyle === "id_card") return 1.12;
  return 1;
}

export function maskNoteForArchivePreview(note: Note, readable: boolean): Note {
  if (readable) return note;
  const existingSecret = (note.capabilities ?? []).find(
    (cap) => cap.type === "secret" && cap.enabled && cap.data?.scope !== "all",
  );
  return {
    ...note,
    title: "机密便签",
    body: "",
    imageUrl: null,
    imagePath: null,
    media: [],
    cardStyle: note.cardStyle === "id_card" ? "note" : note.cardStyle,
    capabilities: [
      existingSecret ?? {
        id: `sealed-${note.id}`,
        type: "secret",
        enabled: true,
        data: { scope: "gm" },
      },
    ],
  };
}

export function realNoteCardSizeStyle(
  note: Note,
  readable = true,
): Record<"--note-aspect" | "--note-width-factor", string> {
  const displayNote = maskNoteForArchivePreview(note, readable);
  const aspect = paperAspect(displayNote);
  const widthFactor = cardWidthFactorForNote(displayNote);
  return {
    "--note-aspect": String(aspect),
    "--note-width-factor": String(widthFactor),
  };
}

export function collectNoteFontSample(note: Note): string {
  const capText = (note.capabilities ?? [])
    .map(
      (cap) =>
        `${cap.data?.name ?? ""}${cap.data?.label ?? ""}${cap.data?.consequence ?? ""}`,
    )
    .join("");
  return `${note.title ?? ""}${note.body ?? ""}${capText}机密封条紧急线索点击投射线索影像进度钟投掷`;
}
