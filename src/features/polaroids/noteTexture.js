import {
  CanvasTexture,
  SRGBColorSpace,
  NoColorSpace,
  RepeatWrapping,
} from "../../engine/index.js";
import {
  paintPolaroidAging,
  paintPolaroidCrease,
  paintPhotoOverlay,
} from "./polaroidAging.js";
import { paperColor, darkPaper } from "../../domain/paperColors.js";
import { paperAspect as cardAspect } from "../../domain/geometry.js";
import { FONT_WENKAI, FONT_WENKAI_MONO } from "../../shared/fonts.js";
export { paperAspect as cardAspect } from "../../domain/geometry.js";

export function wrapText(ctx, text, width, lines = 4) {
  if (lines <= 0) return [];
  const result = [];
  for (const paragraph of String(text ?? "").split("\n")) {
    let line = "";
    for (const char of paragraph) {
      if (ctx.measureText(line + char).width > width && line) {
        result.push(line);
        line = "";
      }
      line += char;
    }
    result.push(line);
  }
  if (result.length > lines)
    result[lines - 1] = result[lines - 1].slice(0, -1) + "…";
  return result.slice(0, lines);
}

/**
 * Parse inline Markdown formatting into styled runs for physical 3D cardstock rendering.
 * Supports: `code`, ==highlight==, ~~strike~~, **bold**, *italic* (including nested combos).
 */
function parseInlineRuns(text, baseStyle = {}) {
  const runs = [];
  const str = String(text ?? "");
  let i = 0;
  let plain = "";
  const flushPlain = () => {
    if (plain) {
      runs.push({ text: plain, ...baseStyle });
      plain = "";
    }
  };
  const patterns = [
    { open: "`", close: "`", flag: "code", recurse: false },
    { open: "==", close: "==", flag: "highlight", recurse: true },
    { open: "~~", close: "~~", flag: "strike", recurse: true },
    { open: "**", close: "**", flag: "bold", recurse: true },
    { open: "*", close: "*", flag: "italic", recurse: true },
  ];
  while (i < str.length) {
    let matched = false;
    for (const p of patterns) {
      if (!str.startsWith(p.open, i)) continue;
      // Avoid matching `**` as single `*`
      if (p.open === "*" && str.startsWith("**", i)) continue;
      const start = i + p.open.length;
      const end = str.indexOf(p.close, start);
      if (end > start) {
        flushPlain();
        const inner = str.slice(start, end);
        const nextStyle = { ...baseStyle, [p.flag]: true };
        if (p.recurse) {
          runs.push(...parseInlineRuns(inner, nextStyle));
        } else {
          runs.push({ text: inner, ...nextStyle });
        }
        i = end + p.close.length;
        matched = true;
        break;
      }
    }
    if (!matched) {
      plain += str[i];
      i++;
    }
  }
  flushPlain();
  return runs;
}

function runFont(run, baseSize, forceMono = false) {
  if (run.code || forceMono) {
    const size = run.code
      ? Math.round(baseSize * 0.86)
      : run.heading
        ? Math.round(baseSize * 1.1)
        : baseSize;
    return `${run.bold || run.heading ? "700 " : "500 "}${size}px ${FONT_WENKAI_MONO}`;
  }
  const weight = run.heading || run.bold ? "700" : "400";
  const italic = run.italic ? "italic " : "";
  const size = run.heading ? Math.round(baseSize * 1.12) : baseSize;
  return `${italic}${weight} ${size}px ${FONT_WENKAI}`;
}

function drawRichBody(ctx, body, { x, y, maxW, maxLines, lineH, dark, palette = null }) {
  if (!body || maxLines <= 0) return;
  const baseSize = 34;
  const forceMono = Boolean(palette?.mono);
  const inkMain = palette?.main ?? (dark ? "#e4d2b4" : "#3f372b");
  const inkStrong = palette?.strong ?? (dark ? "#f7ecd4" : "#221b13");
  const inkMuted = palette?.muted ?? (dark ? "rgba(228, 210, 180, 0.66)" : "rgba(63, 55, 43, 0.62)");
  const highlightBg =
    palette?.highlightBg ??
    (dark ? "rgba(224, 102, 86, 0.34)" : "rgba(182, 48, 36, 0.22)");
  const codeBg =
    palette?.codeBg ??
    (dark ? "rgba(244, 232, 206, 0.12)" : "rgba(62, 48, 30, 0.09)");
  const codeBorder =
    palette?.codeBorder ??
    (dark ? "rgba(244, 232, 206, 0.28)" : "rgba(62, 48, 30, 0.24)");
  const hrColor =
    palette?.hr ?? (dark ? "rgba(241, 229, 203, 0.28)" : "rgba(68, 56, 40, 0.28)");
  const quoteColor =
    palette?.quote ?? (dark ? "rgba(241, 229, 203, 0.36)" : "rgba(74, 58, 38, 0.34)");
  const checkBg = palette?.checkBg ?? (dark ? "#241f18" : "#f5efe2");

  // Convert Markdown lines into structured visual lines
  const rawLines = String(body)
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((l, idx, arr) => l.trim().length > 0 || (idx > 0 && idx < arr.length - 1 && arr[idx - 1].trim().length > 0));

  const visualLines = [];
  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      visualLines.push({ kind: "hr" });
      continue;
    }

    let kind = "p";
    let indent = 0;
    let prefix = null;
    let checked = false;
    let content = trimmed;
    let baseRun = {};

    const hMatch = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    const taskMatch = /^[-*+]\s+\[([ xX])\]\s*(.*)$/.exec(trimmed);
    const quoteMatch = /^>\s*(.*)$/.exec(trimmed);
    const bulletMatch = /^[-*+]\s+(.*)$/.exec(trimmed);
    const orderedMatch = /^(\d+\.)\s+(.*)$/.exec(trimmed);

    if (hMatch) {
      kind = "heading";
      content = hMatch[2];
      baseRun = { heading: true, bold: true };
    } else if (taskMatch) {
      kind = "task";
      checked = taskMatch[1].toLowerCase() === "x";
      content = taskMatch[2];
      indent = 34;
      if (checked) baseRun = { strike: true, muted: true };
    } else if (quoteMatch) {
      kind = "quote";
      content = quoteMatch[1];
      indent = 24;
      baseRun = { italic: true, muted: true };
    } else if (bulletMatch) {
      kind = "bullet";
      content = bulletMatch[1];
      indent = 24;
      prefix = "•";
    } else if (orderedMatch) {
      kind = "ordered";
      content = orderedMatch[2];
      indent = 36;
      prefix = orderedMatch[1];
    }

    const runs = parseInlineRuns(content, baseRun);
    const availW = Math.max(80, maxW - indent);
    let current = [];
    let currentW = 0;
    let firstWrap = true;

    const pushCurrent = () => {
      visualLines.push({
        kind,
        indent,
        prefix: firstWrap ? prefix : null,
        hasCheckbox: kind === "task" && firstWrap,
        checked,
        runs: current,
      });
      current = [];
      currentW = 0;
      firstWrap = false;
    };

    for (const run of runs) {
      ctx.font = runFont(run, baseSize, forceMono);
      const padExtra = run.code ? 14 : run.highlight ? 6 : 0;
      let seg = "";
      for (const ch of run.text) {
        const nextW = ctx.measureText(seg + ch).width + padExtra;
        if (currentW + nextW > availW && (current.length > 0 || seg.length > 0)) {
          if (seg) {
            current.push({ ...run, text: seg, w: ctx.measureText(seg).width });
            seg = "";
          }
          pushCurrent();
        }
        seg += ch;
      }
      if (seg) {
        const w = ctx.measureText(seg).width;
        current.push({ ...run, text: seg, w });
        currentW += w + padExtra;
      }
    }
    if (current.length || kind === "task") {
      pushCurrent();
    }
    if (visualLines.length > maxLines) break;
  }

  const truncated = visualLines.length > maxLines;
  const shown = visualLines.slice(0, maxLines);

  shown.forEach((line, idx) => {
    const baselineY = y + idx * lineH;
    if (line.kind === "hr") {
      ctx.save();
      ctx.strokeStyle = hrColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, baselineY - 10);
      ctx.lineTo(x + maxW, baselineY - 10);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (line.kind === "quote") {
      ctx.save();
      ctx.fillStyle = quoteColor;
      ctx.fillRect(x + 2, baselineY - 28, 4, 34);
      ctx.restore();
    } else if (line.hasCheckbox) {
      ctx.save();
      const bx = x + 2;
      const by = baselineY - 24;
      const bs = 22;
      ctx.strokeStyle = inkMain;
      ctx.lineWidth = 2.4;
      ctx.strokeRect(bx, by, bs, bs);
      if (line.checked) {
        ctx.fillStyle = inkMain;
        ctx.fillRect(bx, by, bs, bs);
        ctx.strokeStyle = checkBg;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(bx + 4, by + 11);
        ctx.lineTo(bx + 9, by + 17);
        ctx.lineTo(bx + 18, by + 5);
        ctx.stroke();
      }
      ctx.restore();
    } else if (line.prefix) {
      ctx.save();
      ctx.fillStyle = inkMuted;
      ctx.font = `600 ${Math.round(baseSize * 0.9)}px ${forceMono ? FONT_WENKAI_MONO : FONT_WENKAI}`;
      ctx.fillText(line.prefix, x + 2, baselineY);
      ctx.restore();
    }

    let cursorX = x + line.indent;
    const isLastTruncated = truncated && idx === shown.length - 1;

    line.runs.forEach((run, rIdx) => {
      const isLastRun = isLastTruncated && rIdx === line.runs.length - 1;
      const text = isLastRun
        ? `${run.text.slice(0, Math.max(0, run.text.length - 1))}…`
        : run.text;
      ctx.font = runFont(run, baseSize, forceMono);
      const textW = ctx.measureText(text).width;

      if (run.highlight) {
        ctx.save();
        ctx.fillStyle = highlightBg;
        ctx.fillRect(cursorX - 2, baselineY - 30, textW + 6, 36);
        ctx.restore();
      }
      if (run.code) {
        ctx.save();
        ctx.fillStyle = codeBg;
        ctx.strokeStyle = codeBorder;
        ctx.lineWidth = 1.6;
        ctx.fillRect(cursorX + 1, baselineY - 28, textW + 12, 34);
        ctx.strokeRect(cursorX + 1, baselineY - 28, textW + 12, 34);
        ctx.restore();
        cursorX += 7;
      }

      ctx.save();
      ctx.fillStyle = run.muted
        ? inkMuted
        : run.heading || run.bold || run.highlight
          ? inkStrong
          : inkMain;
      ctx.fillText(text, cursorX, baselineY);

      if (run.strike) {
        ctx.strokeStyle = run.muted ? inkMuted : inkMain;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(cursorX, baselineY - 11);
        ctx.lineTo(cursorX + textW, baselineY - 11);
        ctx.stroke();
      }
      ctx.restore();

      cursorX += textW + (run.code ? 9 : run.highlight ? 4 : 0);
    });
  });
}

function hash(s) {
  let h = 0;
  for (const c of String(s ?? "note")) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
  return h >>> 0;
}

function seededRand(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 1831565813) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function paintCardstockGrain(ctx, width, height, seed, dark) {
  const rand = seededRand(seed ^ 0x9e3779b9);
  ctx.save();
  // Subtle woven cotton fiber streaks
  for (let i = 0; i < 160; i++) {
    const x = rand() * width;
    const y = rand() * height;
    const len = 10 + rand() * 34;
    const horiz = rand() > 0.35;
    const angle = horiz ? (rand() - 0.5) * 0.14 : Math.PI / 2 + (rand() - 0.5) * 0.14;
    ctx.strokeStyle = dark
      ? `rgba(255, 245, 224, ${0.015 + rand() * 0.028})`
      : `rgba(74, 58, 38, ${0.018 + rand() * 0.032})`;
    ctx.lineWidth = 0.8 + rand() * 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
    ctx.stroke();
  }
  // Soft inner vignette so the cardstock isn't a flat digital fill
  const vig = ctx.createRadialGradient(
    width * 0.5,
    height * 0.48,
    Math.min(width, height) * 0.25,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.72,
  );
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(
    1,
    dark ? "rgba(0,0,0,0.22)" : "rgba(72, 54, 30, 0.11)",
  );
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  // Subtle physical cardstock bevel along the cut edges
  ctx.strokeStyle = dark
    ? "rgba(255, 244, 224, 0.12)"
    : "rgba(255, 253, 246, 0.58)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(2, height - 2);
  ctx.lineTo(2, 2);
  ctx.lineTo(width - 2, 2);
  ctx.stroke();

  ctx.strokeStyle = dark
    ? "rgba(0, 0, 0, 0.45)"
    : "rgba(56, 44, 28, 0.22)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(width - 2, 2);
  ctx.lineTo(width - 2, height - 2);
  ctx.lineTo(2, height - 2);
  ctx.stroke();

  // Subtle pin indentation shadow near top-center where pushpin presses paper
  const pinAO = ctx.createRadialGradient(
    width * 0.5,
    height * 0.055,
    2,
    width * 0.5,
    height * 0.055,
    42,
  );
  pinAO.addColorStop(0, "rgba(26, 20, 14, 0.26)");
  pinAO.addColorStop(0.45, "rgba(26, 20, 14, 0.08)");
  pinAO.addColorStop(1, "rgba(26, 20, 14, 0)");
  ctx.fillStyle = pinAO;
  ctx.fillRect(width * 0.5 - 44, 0, 88, height * 0.12);

  ctx.restore();
}

export function getDiceButtonUvRect(note) {
  const enabledCaps = (note?.capabilities ?? []).filter((c) => c.enabled);
  const diceCap = enabledCaps.find((c) => c.type === "dice_action");
  if (!diceCap || note?.cardStyle === "id_card") return null;
  const isSealedStub =
    note.title === "机密便签" &&
    !note.body &&
    enabledCaps.some((c) => c.type === "secret" && c.data?.scope !== "all");
  if (isSealedStub) return null;
  const width = 768;
  const height = Math.round(width / cardAspect(note));
  const isPolaroid = note.cardStyle === "polaroid";
  const hasClock = enabledCaps.some((c) => c.type === "event_clock");
  const btnX = isPolaroid ? 52 : 44;
  const btnW = isPolaroid ? 340 : hasClock ? 310 : 410;
  const btnH = isPolaroid ? 48 : 56;
  const btnY = height - (isPolaroid ? 72 : 90);
  return {
    cap: diceCap,
    x: btnX,
    y: btnY,
    w: btnW,
    h: btnH,
    u0: btnX / width,
    u1: (btnX + btnW) / width,
    v0: btnY / height,
    v1: (btnY + btnH) / height,
  };
}

export const MAX_CARD_VISIBLE_CLOCKS = 2;

export function getClockStepUvRectsList(note) {
  const enabledCaps = (note?.capabilities ?? []).filter((c) => c.enabled);
  const clockCaps = enabledCaps.filter((c) => c.type === "event_clock");
  if (
    !clockCaps.length ||
    note?.cardStyle === "polaroid" ||
    note?.cardStyle === "id_card"
  ) {
    return { items: [], totalCount: 0, overflowCount: 0 };
  }
  const isSealedStub =
    note.title === "机密便签" &&
    !note.body &&
    enabledCaps.some((c) => c.type === "secret" && c.data?.scope !== "all");
  if (isSealedStub) {
    return { items: [], totalCount: 0, overflowCount: 0 };
  }
  const width = 768;
  const height = Math.round(width / cardAspect(note));
  const hasDice = enabledCaps.some((c) => c.type === "dice_action");
  const visible = clockCaps.slice(0, MAX_CARD_VISIBLE_CLOCKS);
  const overflowCount = Math.max(0, clockCaps.length - visible.length);
  const multi = visible.length >= 2;
  const btnSize = multi ? 44 : 48;
  const gap = 12;
  const rightEdge = width - 44;
  const rowStep = 68;
  const baseBottomY = height - (multi ? 82 : 86);

  const items = visible.map((cap, idx) => {
    const isBottomRow = idx === visible.length - 1;
    // Keep rows aligned with the right edge; top row uses wider track when dice button occupies bottom-left
    const barW = hasDice && isBottomRow ? 168 : multi ? 240 : hasDice ? 168 : 228;
    const plusX = rightEdge - btnSize;
    const barX = plusX - gap - barW;
    const minusX = barX - gap - btnSize;
    const btnY = baseBottomY - (visible.length - 1 - idx) * rowStep;
    return {
      cap,
      index: idx,
      barX,
      barW,
      btnSize,
      btnY,
      minus: {
        x: minusX,
        y: btnY,
        w: btnSize,
        h: btnSize,
        u0: minusX / width,
        u1: (minusX + btnSize) / width,
        v0: btnY / height,
        v1: (btnY + btnSize) / height,
      },
      gauge: {
        x: barX,
        y: btnY,
        w: barW,
        h: btnSize,
        u0: barX / width,
        u1: (barX + barW) / width,
        v0: btnY / height,
        v1: (btnY + btnSize) / height,
      },
      plus: {
        x: plusX,
        y: btnY,
        w: btnSize,
        h: btnSize,
        u0: plusX / width,
        u1: (plusX + btnSize) / width,
        v0: btnY / height,
        v1: (btnY + btnSize) / height,
      },
    };
  });

  return {
    items,
    totalCount: clockCaps.length,
    overflowCount,
  };
}

export function getClockStepUvRects(note) {
  return getClockStepUvRectsList(note).items[0] ?? null;
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export const ID_CARD_DEFAULT_BODY = [
  "机构: 國立臺灣科技大學",
  "英文: NATIONAL TAIWAN UNIVERSITY OF SCIENCE AND TECHNOLOGY",
  "编号: B1123036",
  "学制: 大學部四年制",
  "院系: 管理學士班",
  "入学时间: 2023.09",
  "类别: 學生證 STUDENT ID",
].join("\n");

const ENROLLED_KEYS = new Set([
  "入学时间",
  "入學時間",
  "入学年月",
  "入學年月",
  "入学年份",
  "入學年份",
  "入学日期",
  "入學日期",
  "入校时间",
  "入校時間",
  "入学",
  "入學",
  "enrolled",
  "enrollment",
  "admitted",
  "admission",
  "entry",
]);

/**
 * @param {any} note
 * @returns {{ org: string; en: string; idNo: string; line1: string; line2: string; enrolledAt: string; enrolledLabel: string; kind: string }}
 */
export function parseIdCardFields(note) {
  const defaults = {
    org: "國立臺灣科技大學",
    en: "NATIONAL TAIWAN UNIVERSITY OF SCIENCE AND TECHNOLOGY",
    idNo: "B1123036",
    line1: "大學部四年制",
    line2: "管理學士班",
    enrolledAt: "2023.09",
    enrolledLabel: "入学时间",
    kind: "學生證 STUDENT ID",
  };
  const rawLines = String(note?.body ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const fields = { ...defaults };
  const plain = [];
  let hasKeyed = false;
  for (const line of rawLines) {
    const m = /^([^:：]{1,12})[:：]\s*(.*)$/.exec(line);
    if (m) {
      const rawKey = m[1].trim();
      const k = rawKey.toLowerCase();
      const v = m[2].trim();
      if (["机构", "機構", "学校", "學校", "单位", "單位", "org", "school"].includes(k)) {
        if (v) fields.org = v;
        hasKeyed = true;
        continue;
      }
      if (["英文", "副标", "副標", "en", "english", "sub"].includes(k)) {
        if (v) fields.en = v.toUpperCase();
        hasKeyed = true;
        continue;
      }
      if (["编号", "編號", "学号", "學號", "证号", "證號", "id", "no"].includes(k)) {
        if (v) fields.idNo = v;
        hasKeyed = true;
        continue;
      }
      if (["学制", "學制", "职级", "職級", "部别", "部別", "program", "line1"].includes(k)) {
        if (v) fields.line1 = v;
        hasKeyed = true;
        continue;
      }
      if (["院系", "系所", "部门", "部門", "班级", "班級", "dept", "department", "line2"].includes(k)) {
        if (v) fields.line2 = v;
        hasKeyed = true;
        continue;
      }
      if (ENROLLED_KEYS.has(k)) {
        fields.enrolledAt = v;
        if (/^入[学學]/.test(rawKey) || /^入校/.test(rawKey)) {
          fields.enrolledLabel = rawKey;
        }
        hasKeyed = true;
        continue;
      }
      if (["类别", "類別", "类型", "類型", "证别", "證別", "type", "kind"].includes(k)) {
        if (v) fields.kind = v;
        hasKeyed = true;
        continue;
      }
    }
    plain.push(line);
  }
  if (!hasKeyed && plain.length > 0) {
    if (plain[0]) fields.idNo = plain[0];
    if (plain[1]) fields.line1 = plain[1];
    if (plain[2]) fields.line2 = plain[2];
    if (plain[4]) {
      fields.enrolledAt = plain[3];
      fields.org = plain[4];
    } else if (plain[3]) {
      if (/\d/.test(plain[3])) fields.enrolledAt = plain[3];
      else fields.org = plain[3];
    }
  }
  return fields;
}

/**
 * Update or insert the `入学时间` line in an ID card note body while keeping other lines intact.
 * @param {string} body
 * @param {string} value
 * @returns {string}
 */
export function setIdCardEnrolledAt(body, value) {
  const lines = String(body ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n");
  const trimmedVal = String(value ?? "").trim();
  let replaced = false;
  const next = lines.map((line) => {
    const m = /^(\s*)([^:：]{1,12})([:：])\s*(.*)$/.exec(line);
    if (m && ENROLLED_KEYS.has(m[2].trim().toLowerCase())) {
      replaced = true;
      return `${m[1]}${m[2].trim()}${m[3]} ${trimmedVal}`;
    }
    return line;
  });
  if (replaced) return next.join("\n");
  const newLine = `入学时间: ${trimmedVal}`;
  const kindIdx = next.findIndex((line) => {
    const m = /^\s*([^:：]{1,12})[:：]/.exec(line);
    return Boolean(
      m &&
        ["类别", "類別", "类型", "類型", "证别", "證別", "type", "kind"].includes(
          m[1].trim().toLowerCase(),
        ),
    );
  });
  if (kindIdx >= 0) {
    next.splice(kindIdx, 0, newLine);
    return next.join("\n");
  }
  const compact = next.filter((l, i, arr) => l.trim() || (i > 0 && i < arr.length - 1));
  return [...compact, newLine].filter(Boolean).join("\n");
}

function idCardPalette(colorKey) {
  const map = {
    blue: {
      baseTop: "#c3daf0",
      baseMid: "#b4cde3",
      baseBot: "#a4c0da",
      brand: "#34699e",
      ink: "#2b4967",
      subInk: "#3a5a79",
      barcode: "#1b2430",
    },
    yellow: {
      baseTop: "#efe4cc",
      baseMid: "#e5d7b8",
      baseBot: "#d9c8a5",
      brand: "#7a5328",
      ink: "#3e2e1d",
      subInk: "#5c462e",
      barcode: "#221b13",
    },
    pink: {
      baseTop: "#edd5dc",
      baseMid: "#e2c5ce",
      baseBot: "#d4b3be",
      brand: "#8a3f56",
      ink: "#4b2633",
      subInk: "#663747",
      barcode: "#24161b",
    },
    green: {
      baseTop: "#cde2d8",
      baseMid: "#bdd6ca",
      baseBot: "#abc8ba",
      brand: "#2e6b56",
      ink: "#21463a",
      subInk: "#315b4d",
      barcode: "#16241f",
    },
    "#f1ede2": {
      baseTop: "#f3f5f7",
      baseMid: "#eaeef2",
      baseBot: "#dfe5eb",
      brand: "#34699e",
      ink: "#24374a",
      subInk: "#43596e",
      barcode: "#182028",
    },
    "#ceb38a": {
      baseTop: "#dfc8a4",
      baseMid: "#d2b890",
      baseBot: "#c3a67c",
      brand: "#5e3d1e",
      ink: "#362516",
      subInk: "#523a23",
      barcode: "#1f170f",
    },
    "#8a3e35": {
      baseTop: "#9a4b41",
      baseMid: "#873d34",
      baseBot: "#733129",
      brand: "#f3e3cc",
      ink: "#f7ede0",
      subInk: "#e6d2bc",
      barcode: "#1a1412",
    },
  };
  return map[colorKey] ?? map.blue;
}

function drawIdEmblem(ctx, cx, cy, r, brand, cutColor) {
  ctx.save();
  // Outer circular disc
  ctx.fillStyle = brand;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Inner geometric hexagonal-cup cutout + radial split (inspired by classic tech university seal)
  ctx.strokeStyle = cutColor;
  ctx.lineWidth = r * 0.145;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.56, cy - r * 0.54);
  ctx.lineTo(cx - r * 0.56, cy + r * 0.08);
  ctx.lineTo(cx, cy + r * 0.44);
  ctx.lineTo(cx + r * 0.56, cy + r * 0.08);
  ctx.lineTo(cx + r * 0.56, cy - r * 0.54);
  ctx.stroke();

  // Lower vertical channel splitting the base
  ctx.beginPath();
  ctx.moveTo(cx, cy + r * 0.44);
  ctx.lineTo(cx, cy + r * 1.04);
  ctx.stroke();

  // Center bright circle cutout + inner solid core
  ctx.fillStyle = cutColor;
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.14, r * 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = brand;
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.14, r * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawIdPortraitPlaceholder(ctx, x, y, w, h) {
  ctx.save();
  const bg = ctx.createLinearGradient(x, y, x, y + h);
  bg.addColorStop(0, "#f5f7f9");
  bg.addColorStop(1, "#e7ecf1");
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);

  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  const cx = x + w * 0.5;
  // Subtle shoulders / sleeveless top silhouette like studio ID photo
  ctx.fillStyle = "#526378";
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.33, y + h + 4);
  ctx.quadraticCurveTo(cx - w * 0.31, y + h * 0.72, cx - w * 0.14, y + h * 0.65);
  ctx.lineTo(cx + w * 0.14, y + h * 0.65);
  ctx.quadraticCurveTo(cx + w * 0.31, y + h * 0.72, cx + w * 0.33, y + h + 4);
  ctx.closePath();
  ctx.fill();

  // Neck
  ctx.fillStyle = "#b9c5d1";
  ctx.beginPath();
  ctx.roundRect(cx - w * 0.08, y + h * 0.52, w * 0.16, h * 0.17, 12);
  ctx.fill();

  // Head silhouette
  ctx.fillStyle = "#9fb0c2";
  ctx.beginPath();
  ctx.ellipse(cx, y + h * 0.37, w * 0.21, h * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle studio caption
  ctx.fillStyle = "rgba(62, 84, 108, 0.36)";
  ctx.font = '600 18px "PingFang SC", "Archivo", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.fillText("ID PHOTO", cx, y + h - 14);
  ctx.restore();
}

function drawIdBarcode(ctx, x, y, w, h, code, inkColor) {
  ctx.save();
  ctx.fillStyle = "#f4f6f8";
  ctx.fillRect(x, y, w, h);

  // Subtle top/bottom hairline inset inside barcode bay
  const padX = Math.round(w * 0.055);
  const padY = Math.round(h * 0.14);
  const bx = x + padX;
  const by = y + padY;
  const bw = w - padX * 2;
  const bh = h - padY * 2;

  // Deterministic Code-128 style bar pattern from code string
  const rand = seededRand(hash(`barcode:${code || "ID0000"}`));
  const modules = [2, 1, 1, 2, 3, 2]; // start guard
  const text = String(code || "B1123036");
  for (let i = 0; i < Math.max(12, text.length + 4); i++) {
    const ch = text.charCodeAt(i % text.length);
    const a = 1 + ((ch + i) % 3);
    const b = 1 + (Math.floor(rand() * 3) % 3);
    const c = 1 + ((ch >> 2) % 2);
    const d = 1 + (Math.floor(rand() * 2) % 2);
    modules.push(a, b, c, d);
  }
  modules.push(2, 3, 3, 1, 1, 1, 2); // stop guard

  const totalUnits = modules.reduce((s, v) => s + v, 0);
  const unitW = bw / totalUnits;
  let cursor = bx;
  ctx.fillStyle = inkColor;
  for (let i = 0; i < modules.length; i++) {
    const mw = modules[i] * unitW;
    if (i % 2 === 0) {
      ctx.fillRect(cursor, by, Math.max(1.2, mw - 0.15), bh);
    }
    cursor += mw;
  }
  ctx.restore();
}

function drawIdCardToCanvas(canvas, note, image = null) {
  const width = canvas.width;
  const height = canvas.height;
  const ctx = canvas.getContext("2d", { colorSpace: "srgb" });
  const seed = hash(note?.id);
  const rand = seededRand(seed ^ 0x49444344);
  const pal = idCardPalette(note?.color);
  const fields = parseIdCardFields(note);
  const cornerR = Math.round(height * 0.062);

  // Transparent outer canvas so alphaTest carves genuine 3D rounded PVC corners!
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  drawRoundedRectPath(ctx, 2, 2, width - 4, height - 4, cornerR);
  ctx.clip();

  // Base laminated PVC gradient
  const baseGrad = ctx.createLinearGradient(0, 0, width, height);
  baseGrad.addColorStop(0, pal.baseTop);
  baseGrad.addColorStop(0.52, pal.baseMid);
  baseGrad.addColorStop(1, pal.baseBot);
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle diagonal glossy PVC reflection sweep
  const sheen = ctx.createLinearGradient(width * 0.08, 0, width * 0.92, height);
  sheen.addColorStop(0, "rgba(255, 255, 255, 0.18)");
  sheen.addColorStop(0.36, "rgba(255, 255, 255, 0.03)");
  sheen.addColorStop(0.62, "rgba(255, 255, 255, 0.10)");
  sheen.addColorStop(1, "rgba(18, 32, 48, 0.06)");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, width, height);

  // Top-left emblem
  drawIdEmblem(ctx, 102, 88, 45, pal.brand, pal.baseMid);

  // Institution Chinese title + tracked English subtitle
  ctx.save();
  ctx.fillStyle = pal.brand;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  const headerX = 162;
  const headerMaxW = 472;
  let orgSize = 54;
  ctx.font = `700 ${orgSize}px "Songti SC", "STSong", "Noto Serif TC", "Noto Serif SC", Georgia, serif`;
  while (orgSize > 28 && ctx.measureText(fields.org).width > headerMaxW) {
    orgSize -= 2;
    ctx.font = `700 ${orgSize}px "Songti SC", "STSong", "Noto Serif TC", "Noto Serif SC", Georgia, serif`;
  }
  ctx.fillText(fields.org, headerX, 104, headerMaxW);

  let enSize = 14.5;
  ctx.font = `600 ${enSize}px "Archivo", "Helvetica Neue", Arial, sans-serif`;
  while (enSize > 10 && ctx.measureText(fields.en).width > headerMaxW) {
    enSize -= 0.5;
    ctx.font = `600 ${enSize}px "Archivo", "Helvetica Neue", Arial, sans-serif`;
  }
  ctx.fillText(fields.en, headerX, 128, headerMaxW);
  ctx.restore();

  // Left identity typography block
  const leftX = 58;
  const leftMaxW = 550;
  const hasEnrolled = Boolean(fields.enrolledAt);
  ctx.save();
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  // Holder Name (note.title)
  const holderName = String(note?.title || "未命名持證人").trim();
  ctx.fillStyle = pal.ink;
  let nameSize = 54;
  ctx.font = `600 ${nameSize}px "PingFang TC", "PingFang SC", "Noto Sans TC", sans-serif`;
  while (nameSize > 30 && ctx.measureText(holderName).width > leftMaxW) {
    nameSize -= 2;
    ctx.font = `600 ${nameSize}px "PingFang TC", "PingFang SC", "Noto Sans TC", sans-serif`;
  }
  ctx.fillText(holderName, leftX, hasEnrolled ? 248 : 268, leftMaxW);

  // Student / ID number
  ctx.fillStyle = pal.subInk;
  ctx.font = '500 30px "Archivo", "PingFang SC", ui-monospace, sans-serif';
  ctx.fillText(fields.idNo, leftX, hasEnrolled ? 304 : 330, leftMaxW);

  // Program / Department 2 lines
  ctx.fillStyle = pal.ink;
  ctx.font = '500 31px "PingFang TC", "PingFang SC", "Noto Sans TC", sans-serif';
  ctx.fillText(fields.line1, leftX, hasEnrolled ? 388 : 434, leftMaxW);
  ctx.fillText(fields.line2, leftX, hasEnrolled ? 434 : 484, leftMaxW);

  // Enrollment date line (aligned cleanly above barcode & level with portrait bottom)
  if (hasEnrolled) {
    const enrolledText = fields.enrolledAt;
    const enrolledY = 492;
    if (/入[学學]/.test(enrolledText)) {
      ctx.fillStyle = pal.subInk;
      ctx.font = '500 26px "PingFang TC", "PingFang SC", "Archivo", sans-serif';
      ctx.fillText(enrolledText, leftX, enrolledY, leftMaxW);
    } else {
      const label = fields.enrolledLabel || "入学时间";
      ctx.save();
      ctx.fillStyle = pal.subInk;
      ctx.globalAlpha = 0.88;
      ctx.font = '500 25px "PingFang TC", "PingFang SC", "Noto Sans TC", sans-serif';
      const labelW = ctx.measureText(label).width;
      ctx.fillText(label, leftX, enrolledY);
      ctx.restore();

      const valueX = leftX + labelW + 14;
      const valueMaxW = Math.max(120, leftMaxW - labelW - 14);
      ctx.fillStyle = pal.ink;
      ctx.font = '500 26px "Archivo", "PingFang SC", ui-monospace, sans-serif';
      ctx.fillText(enrolledText, valueX, enrolledY, valueMaxW);
    }
  }

  // Bottom-left card type footer (e.g. 學生證 STUDENT ID)
  ctx.fillStyle = pal.brand;
  ctx.font = '500 28px "PingFang TC", "PingFang SC", "Archivo", sans-serif';
  ctx.fillText(fields.kind, leftX, 594, 420);
  ctx.restore();

  // Right portrait photo bay (white studio mat + real photo or studio silhouette)
  const photoX = 654;
  const photoY = 148;
  const photoW = 296;
  const photoH = 342;
  ctx.save();
  ctx.fillStyle = "#f5f7f9";
  ctx.fillRect(photoX, photoY, photoW, photoH);
  if (image) {
    const scale = Math.max(photoW / image.width, photoH / image.height);
    const dw = image.width * scale;
    const dh = image.height * scale;
    ctx.beginPath();
    ctx.rect(photoX, photoY, photoW, photoH);
    ctx.clip();
    ctx.drawImage(
      image,
      photoX + (photoW - dw) / 2,
      photoY + (photoH - dh) * 0.22,
      dw,
      dh,
    );
    // Subtle laminate reflection across photo
    const photoSheen = ctx.createLinearGradient(photoX, photoY, photoX + photoW, photoY + photoH);
    photoSheen.addColorStop(0, "rgba(255, 255, 255, 0.12)");
    photoSheen.addColorStop(0.5, "rgba(255, 255, 255, 0.0)");
    photoSheen.addColorStop(1, "rgba(18, 28, 40, 0.08)");
    ctx.fillStyle = photoSheen;
    ctx.fillRect(photoX, photoY, photoW, photoH);
  } else {
    drawIdPortraitPlaceholder(ctx, photoX, photoY, photoW, photoH);
  }
  ctx.strokeStyle = "rgba(40, 74, 108, 0.10)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(photoX + 0.75, photoY + 0.75, photoW - 1.5, photoH - 1.5);
  ctx.restore();

  // Bottom-right barcode strip (extends slightly left of photo, flush right with photo)
  drawIdBarcode(ctx, 498, 510, 452, 104, fields.idNo, pal.barcode);

  // Delicate pocket-wear micro-scuffs on PVC laminate
  ctx.save();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  for (let i = 0; i < 14; i++) {
    const sx = rand() * width;
    const sy = rand() * height;
    const len = 24 + rand() * 88;
    const ang = (rand() - 0.5) * 0.9;
    ctx.lineWidth = 0.6 + rand() * 0.7;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    ctx.stroke();
  }
  ctx.restore();

  // Crisp beveled PVC rim highlight & soft bottom-right edge thickness
  ctx.save();
  drawRoundedRectPath(ctx, 3, 3, width - 6, height - 6, cornerR - 1);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.42)";
  ctx.lineWidth = 3;
  ctx.stroke();
  drawRoundedRectPath(ctx, 2, 2, width - 4, height - 4, cornerR);
  ctx.strokeStyle = "rgba(30, 56, 82, 0.20)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

function drawTerminalFileCardToCanvas(canvas, note, image = null, options = {}) {
  const width = canvas.width;
  const height = canvas.height;
  const ctx = canvas.getContext("2d", { colorSpace: "srgb" });
  const pal = options.terminalPalette ?? {
    bg: "#030a05",
    panel: "#06150b",
    cardBg: "#041108",
    ink: "#3dff7f",
    dim: "#27a457",
    bright: "#d4ffe2",
    danger: "#ff6b52",
  };
  const isUrgent = note.cardStyle === "urgent";
  const isDossier = note.cardStyle === "dossier";
  const isPolaroid = note.cardStyle === "polaroid";
  const isIdCard = note.cardStyle === "id_card";
  const isSealedStub =
    note.title === "机密便签" &&
    !note.body &&
    (note.capabilities ?? []).some(
      (c) => c.type === "secret" && c.enabled && c.data?.scope !== "all",
    );

  const accent = isUrgent || isSealedStub ? pal.danger : pal.ink;
  const softWash =
    isUrgent || isSealedStub
      ? "rgba(255, 107, 82, 0.14)"
      : options.terminalMode === "amber"
        ? "rgba(255, 181, 59, 0.11)"
        : options.terminalMode === "ice"
          ? "rgba(98, 216, 255, 0.11)"
          : "rgba(61, 255, 127, 0.11)";
  const scanShade =
    options.terminalMode === "amber"
      ? "rgba(255, 181, 59, 0.032)"
      : options.terminalMode === "ice"
        ? "rgba(98, 216, 255, 0.032)"
        : "rgba(61, 255, 127, 0.032)";

  // 1. Dark CRT terminal file window base
  ctx.fillStyle = pal.cardBg || pal.panel;
  ctx.fillRect(0, 0, width, height);

  // Subtle horizontal phosphor scanlines inside the electronic file window
  ctx.fillStyle = scanShade;
  for (let y = 0; y < height; y += 6) {
    ctx.fillRect(0, y, width, 2);
  }

  // Subtle top-to-bottom CRT screen sheen
  const vig = ctx.createLinearGradient(0, 0, 0, height);
  vig.addColorStop(0, softWash);
  vig.addColorStop(0.28, "rgba(0, 0, 0, 0)");
  vig.addColorStop(1, "rgba(0, 0, 0, 0.28)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  // 2. Crisp DOS window double frame + corner brackets
  ctx.save();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, width - 20, height - 20);
  ctx.strokeStyle = pal.dim;
  ctx.setLineDash([12, 8]);
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, width - 40, height - 40);
  ctx.setLineDash([]);
  ctx.restore();

  // 3. Inverted phosphor DOS window title bar (like a desktop file window!)
  const barX = 12;
  const barY = 12;
  const barW = width - 24;
  const barH = 58;
  ctx.save();
  ctx.fillStyle = accent;
  ctx.fillRect(barX, barY, barW, barH);

  const fileId = String(note.id ?? "0000").replace(/[^a-zA-Z0-9]/g, "").slice(-4).toUpperCase() || "0001";
  const headerTag = isSealedStub
    ? `LOCKED // CLEARANCE_${fileId}.SEC`
    : isUrgent
      ? `! ALERT // PRIORITY_${fileId}.ERR`
      : isDossier
        ? `DOSSIER // CASE_${fileId}.LOG`
        : isPolaroid
          ? `CAM_FEED // IMG_${fileId}.RAW`
          : isIdCard
            ? `CREDENTIAL // ID_${fileId}.KEY`
            : `FILE // NOTE_${fileId}.DAT`;

  ctx.fillStyle = pal.bg;
  ctx.font = `700 24px ${FONT_WENKAI_MONO}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(headerTag, barX + 20, barY + barH * 0.52);

  // Center link-port node reticle (aligned with pinHitTest at top-center!)
  if (!isIdCard) {
    const portX = width * 0.5;
    const portY = barY + barH * 0.52;
    ctx.strokeStyle = pal.bg;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(portX, portY, 11, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = pal.bg;
    ctx.beginPath();
    ctx.arc(portX, portY, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Right-side classic DOS window chrome glyphs
  ctx.textAlign = "right";
  ctx.font = `700 22px ${FONT_WENKAI_MONO}`;
  ctx.fillText("[_] [■] [×]", barX + barW - 18, barY + barH * 0.52);
  ctx.restore();

  const clockList = getClockStepUvRectsList(note);
  const clockCap = clockList.items[0]?.cap ?? null;
  const diceBtn = getDiceButtonUvRect(note);

  let top = 122;

  // 4. Photo telemetry bay (Polaroid or attached image) rendered as phosphor CRT feed
  if (image || isPolaroid) {
    const padX = isPolaroid ? Math.round(width * 0.068) : 44;
    const padTop = isPolaroid ? 88 : 88;
    const availW = width - padX * 2;
    const photoH = isPolaroid ? Math.round(height * 0.6) : Math.round(height * 0.34);

    ctx.save();
    ctx.fillStyle = pal.bg;
    ctx.fillRect(padX, padTop, availW, photoH);
    if (image) {
      const scale = Math.max(availW / image.width, photoH / image.height);
      ctx.beginPath();
      ctx.rect(padX, padTop, availW, photoH);
      ctx.clip();
      ctx.filter = "grayscale(100%) contrast(1.18) brightness(0.92)";
      ctx.drawImage(
        image,
        padX + (availW - image.width * scale) / 2,
        padTop + (photoH - image.height * scale) / 2,
        image.width * scale,
        image.height * scale,
      );
      ctx.filter = "none";
      // Phosphor monochrome multiply tint + fine scanlines over telemetry photo
      ctx.globalCompositeOperation = "multiply";
      ctx.fillStyle = pal.ink;
      ctx.fillRect(padX, padTop, availW, photoH);
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgba(0, 0, 0, 0.24)";
      for (let sy = padTop; sy < padTop + photoH; sy += 6) {
        ctx.fillRect(padX, sy, availW, 2);
      }
    } else {
      ctx.fillStyle = pal.dim;
      ctx.font = `600 24px ${FONT_WENKAI_MONO}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("[ NO SIGNAL // CLICK TO UPLOAD ]", width / 2, padTop + photoH / 2);
    }
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(padX, padTop, availW, photoH);
    // Corner reticle brackets
    const tick = 18;
    ctx.lineWidth = 4;
    ctx.strokeStyle = pal.bright;
    ctx.beginPath();
    ctx.moveTo(padX, padTop + tick); ctx.lineTo(padX, padTop); ctx.lineTo(padX + tick, padTop);
    ctx.moveTo(padX + availW - tick, padTop); ctx.lineTo(padX + availW, padTop); ctx.lineTo(padX + availW, padTop + tick);
    ctx.moveTo(padX, padTop + photoH - tick); ctx.lineTo(padX, padTop + photoH); ctx.lineTo(padX + tick, padTop + photoH);
    ctx.moveTo(padX + availW - tick, padTop + photoH); ctx.lineTo(padX + availW, padTop + photoH); ctx.lineTo(padX + availW, padTop + photoH - tick);
    ctx.stroke();
    ctx.restore();
    top = padTop + photoH + 54;
  }

  // 5. Sealed terminal stamp
  if (isSealedStub) {
    ctx.save();
    ctx.strokeStyle = pal.danger;
    ctx.lineWidth = 6;
    ctx.setLineDash([14, 8]);
    ctx.strokeRect(width * 0.16, height * 0.36, width * 0.68, 148);
    ctx.setLineDash([]);
    ctx.fillStyle = pal.danger;
    ctx.font = `700 46px ${FONT_WENKAI_MONO}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("ACCESS DENIED", width / 2, height * 0.36 + 56);
    ctx.font = `600 22px ${FONT_WENKAI_MONO}`;
    ctx.fillText("机密封条 · CLEARANCE REQUIRED", width / 2, height * 0.36 + 106);
    ctx.restore();
  }

  // 6. Electronic file title + dashed rule + Markdown body
  const bodyPalette = {
    mono: true,
    main: pal.ink,
    strong: pal.bright,
    muted: pal.dim,
    highlightBg: softWash,
    codeBg: softWash,
    codeBorder: pal.dim,
    hr: pal.dim,
    quote: pal.ink,
    checkBg: pal.bg,
  };

  ctx.save();
  ctx.fillStyle = pal.bright;
  ctx.shadowColor = accent;
  ctx.shadowBlur = 8;
  if (isPolaroid) {
    ctx.font = `700 42px ${FONT_WENKAI_MONO}`;
    const titleLines = wrapText(ctx, `> ${note.title || "UNTITLED"}`, width - 104, 1);
    titleLines.forEach((line, i) => ctx.fillText(line, 52, top + i * 50));
    ctx.shadowBlur = 0;
    if (note.body && !image) {
      drawRichBody(ctx, note.body, {
        x: 52,
        y: top + 46,
        maxW: width - 104,
        maxLines: 1,
        lineH: 48,
        dark: true,
        palette: bodyPalette,
      });
    }
  } else {
    ctx.font = `700 48px ${FONT_WENKAI_MONO}`;
    const title = wrapText(ctx, `> ${note.title || "UNTITLED"}`, width - 96, 2);
    title.forEach((line, i) => ctx.fillText(line, 44, top + i * 58));
    ctx.shadowBlur = 0;

    const ruleY = top + title.length * 58 - 10;
    ctx.strokeStyle = pal.dim;
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(44, ruleY);
    ctx.lineTo(width - 44, ruleY);
    ctx.stroke();
    ctx.setLineDash([]);

    top = ruleY + 42;
    const footerReserve =
      clockList.items.length >= 2
        ? 176
        : clockCap || diceBtn
          ? 110
          : 44;
    const maxLines = Math.max(
      0,
      Math.min(5, Math.floor((height - top - footerReserve) / 54)),
    );
    drawRichBody(ctx, note.body, {
      x: 44,
      y: top,
      maxW: width - 92,
      maxLines,
      lineH: 54,
      dark: true,
      palette: bodyPalette,
    });
  }
  ctx.restore();

  // 7. Interactive segmented phosphor progress clocks (exact same UV rects!)
  if (clockList.items.length > 0 && !isPolaroid) {
    const activeCapId =
      typeof options?.activeClockCapId === "string"
        ? options.activeClockCapId
        : options?.clockProjected
          ? clockList.items[0]?.cap?.id ?? null
          : null;

    const drawStepBtn = (rect, glyph, disabled) => {
      ctx.save();
      ctx.globalAlpha = disabled ? 0.34 : 0.96;
      ctx.fillStyle = softWash;
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = accent;
      ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
      ctx.fillStyle = pal.bright;
      ctx.font = `700 ${rect.h <= 44 ? 28 : 30}px ${FONT_WENKAI_MONO}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(glyph, rect.x + rect.w * 0.5, rect.y + rect.h * 0.52);
      ctx.restore();
    };

    for (const clockLayout of clockList.items) {
      const cap = clockLayout.cap;
      const segs = Math.max(2, Math.min(24, Number(cap.data?.segments) || 6));
      const val = Math.max(0, Math.min(segs, Number(cap.data?.value) || 0));
      const barH = clockList.items.length >= 2 ? 15 : 18;
      const by = clockLayout.btnY + clockLayout.btnSize - barH - 4;
      const segGap = segs > 10 ? 3 : 5;
      const sw = (clockLayout.barW - segGap * (segs - 1)) / segs;
      const isProjected = Boolean(activeCapId && cap.id === activeCapId);
      const barColor = val >= segs || segs - val === 1 ? pal.danger : accent;

      ctx.save();
      const clockLabel = String(cap.data?.name || "CLOCK").trim();
      ctx.font = `700 ${clockList.items.length >= 2 ? 18 : 20}px ${FONT_WENKAI_MONO}`;
      ctx.fillStyle = isProjected ? pal.bright : pal.ink;
      ctx.textBaseline = "bottom";
      ctx.textAlign = "left";
      const prefix = isProjected ? "[*] " : "> ";
      let shownName = `${prefix}${clockLabel}`;
      const maxNameW = clockLayout.barW - 58;
      while (shownName.length > 4 && ctx.measureText(shownName).width > maxNameW) {
        shownName = `${shownName.slice(0, -2)}…`;
      }
      ctx.fillText(shownName, clockLayout.barX, by - 5);
      ctx.textAlign = "right";
      ctx.fillStyle = barColor;
      ctx.fillText(`[${val}/${segs}]`, clockLayout.barX + clockLayout.barW, by - 5);

      for (let i = 0; i < segs; i++) {
        const sx = clockLayout.barX + i * (sw + segGap);
        if (i < val) {
          ctx.fillStyle = barColor;
          ctx.fillRect(sx, by, sw, barH);
        } else {
          ctx.strokeStyle = pal.dim;
          ctx.lineWidth = 2;
          ctx.strokeRect(sx + 1, by + 1, sw - 2, barH - 2);
        }
      }
      drawStepBtn(clockLayout.minus, "−", val <= 0);
      drawStepBtn(clockLayout.plus, "+", val >= segs);
      ctx.restore();
    }
  }

  // 8. Interactive DOS dice command button (exact same UV rect!)
  if (diceBtn) {
    const notation = String(diceBtn.cap.data?.notation || "1d20").trim();
    const label = String(diceBtn.cap.data?.label || "").trim();
    const primaryText = label ? `${label} :: ${notation}` : `ROLL :: ${notation}`;
    const last = diceBtn.cap.data?.last;
    const pillText = last != null ? `[ ${primaryText} = ${last} ]` : `[ ${primaryText} ]`;

    ctx.save();
    ctx.font = `700 ${isPolaroid ? 21 : 23}px ${FONT_WENKAI_MONO}`;
    const textW = ctx.measureText(pillText).width;
    const drawnW = Math.min(diceBtn.w, Math.max(190, textW + 34));
    ctx.fillStyle = softWash;
    ctx.fillRect(diceBtn.x, diceBtn.y, drawnW, diceBtn.h);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.4;
    ctx.strokeRect(diceBtn.x, diceBtn.y, drawnW, diceBtn.h);
    ctx.fillStyle = pal.bright;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(pillText, diceBtn.x + 16, diceBtn.y + diceBtn.h * 0.52, drawnW - 30);
    ctx.restore();
  }
}

function drawNoteToCanvas(canvas, note, image = null, options = {}) {
  if (options?.terminalMode) {
    drawTerminalFileCardToCanvas(canvas, note, image, options);
    return;
  }
  if (options?.renderStyle === "noir_comic") {
    drawNoirComicCardToCanvas(canvas, note, image, options);
    return;
  }
  if (note?.cardStyle === "id_card") {
    drawIdCardToCanvas(canvas, note, image);
    return;
  }
  const width = canvas.width;
  const height = canvas.height;
  const ctx = canvas.getContext("2d", { colorSpace: "srgb" });
  const seed = hash(note.id);
  const isPolaroid = note.cardStyle === "polaroid";
  const color = isPolaroid ? "#f2eee4" : paperColor(note.color);
  const dark = darkPaper(color);

  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, height);

  paintCardstockGrain(ctx, width, height, seed, dark);
  paintPolaroidAging(ctx, {
    width,
    height,
    wear: isPolaroid ? 0.22 : 0.32,
    seed,
    window: { x: 0, y: 0, w: 0, h: 0 },
  });
  paintPolaroidCrease(ctx, { width, height, wear: 0.22, seed });

  let top = 114;
  const enabledCaps = (note.capabilities ?? []).filter((c) => c.enabled);
  const clockList = getClockStepUvRectsList(note);
  const clockCap = clockList.items[0]?.cap ?? null;
  const diceBtn = getDiceButtonUvRect(note);

  if (note.cardStyle === "dossier") {
    // Classic index dossier header band + faint ruled lines
    ctx.fillStyle = "rgba(145, 62, 46, 0.08)";
    ctx.fillRect(36, 36, width - 72, 42);
    ctx.strokeStyle = "rgba(145, 62, 46, 0.34)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(36, 78);
    ctx.lineTo(width - 36, 78);
    ctx.stroke();

    ctx.strokeStyle = dark
      ? "rgba(241, 229, 203, 0.12)"
      : "rgba(68, 60, 48, 0.15)";
    ctx.lineWidth = 1.6;
    const ruleStop =
      height -
      (clockList.items.length >= 2
        ? 174
        : clockCap || diceBtn
          ? 106
          : 44);
    for (let y = 196; y < ruleStop; y += 64) {
      ctx.beginPath();
      ctx.moveTo(44, y);
      ctx.lineTo(width - 44, y);
      ctx.stroke();
    }
    ctx.fillStyle = dark ? "#e59a86" : "#963f31";
    ctx.font = `600 22px ${FONT_WENKAI_MONO}`;
    ctx.fillText(`DOSSIER // ${String(note.id ?? "NEW").slice(-6).toUpperCase()}`, 48, 64);
    top = 142;
  }

  if (note.cardStyle === "urgent") {
    ctx.strokeStyle = "rgba(167, 66, 46, 0.82)";
    ctx.lineWidth = 10;
    ctx.strokeRect(22, 22, width - 44, height - 44);
    ctx.strokeStyle = "rgba(167, 66, 46, 0.32)";
    ctx.lineWidth = 2;
    ctx.strokeRect(34, 34, width - 68, height - 68);
    ctx.fillStyle = "#9b3c2b";
    ctx.font = `700 22px ${FONT_WENKAI}`;
    ctx.fillText("URGENT · 紧急线索", 48, 66);
    top = 136;
  }

  // Photo window (Polaroid authentic framing vs inline photo on other cards)
  if (image || isPolaroid) {
    const padX = isPolaroid ? Math.round(width * 0.068) : 44;
    const padTop = isPolaroid ? Math.round(height * 0.062) : 64;
    const availW = width - padX * 2;
    const photoH = isPolaroid ? Math.round(height * 0.66) : Math.round(height * 0.36);

    if (image) {
      const scale = Math.max(availW / image.width, photoH / image.height);
      ctx.save();
      ctx.beginPath();
      ctx.rect(padX, padTop, availW, photoH);
      ctx.clip();
      ctx.drawImage(
        image,
        padX + (availW - image.width * scale) / 2,
        padTop + (photoH - image.height * scale) / 2,
        image.width * scale,
        image.height * scale,
      );
      // Warm darkroom film emulsion vignette & micro-dust overlay
      const filmVig = ctx.createRadialGradient(
        padX + availW / 2,
        padTop + photoH / 2,
        Math.min(availW, photoH) * 0.25,
        padX + availW / 2,
        padTop + photoH / 2,
        Math.max(availW, photoH) * 0.72,
      );
      filmVig.addColorStop(0, "rgba(255, 246, 232, 0.04)");
      filmVig.addColorStop(1, "rgba(16, 12, 8, 0.28)");
      ctx.fillStyle = filmVig;
      ctx.fillRect(padX, padTop, availW, photoH);
      ctx.globalCompositeOperation = "soft-light";
      paintPhotoOverlay(ctx, {
        window: { x: padX, y: padTop, w: availW, h: photoH },
        wear: 0.22,
        seed,
      });
      ctx.restore();
    } else {
      // Polaroid darkroom unexposed emulsion bay
      ctx.save();
      const grad = ctx.createLinearGradient(padX, padTop, padX + availW, padTop + photoH);
      grad.addColorStop(0, "#23201c");
      grad.addColorStop(1, "#171512");
      ctx.fillStyle = grad;
      ctx.fillRect(padX, padTop, availW, photoH);
      ctx.fillStyle = "rgba(232, 220, 200, 0.36)";
      ctx.font = `500 24px ${FONT_WENKAI}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("点击投射线索影像", width / 2, padTop + photoH / 2);
      ctx.restore();
    }
    // Recessed lip border around photo window
    ctx.save();
    ctx.strokeStyle = "rgba(32, 24, 16, 0.28)";
    ctx.lineWidth = 3;
    ctx.strokeRect(padX + 1, padTop + 1, availW - 2, photoH - 2);
    ctx.restore();
    top = padTop + photoH + (isPolaroid ? 58 : 56);
  }

  const isSealedStub =
    note.title === "机密便签" &&
    !note.body &&
    (note.capabilities ?? []).some(
      (c) => c.type === "secret" && c.enabled && c.data?.scope !== "all",
    );
  if (isSealedStub) {
    ctx.save();
    ctx.translate(width / 2, height * 0.52);
    ctx.rotate(-0.24);
    ctx.strokeStyle = "rgba(154, 48, 36, 0.78)";
    ctx.lineWidth = 8;
    ctx.strokeRect(-220, -64, 440, 128);
    ctx.fillStyle = "rgba(154, 48, 36, 0.82)";
    ctx.font = `700 54px ${FONT_WENKAI}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("机密封条", 0, -4);
    ctx.font = `600 20px ${FONT_WENKAI_MONO}`;
    ctx.fillText("SEALED · RESTRICTED", 0, 38);
    ctx.restore();
  }

  // Tactile horizontal segmented tally bars (up to 2 stacked) + direct [-] / [+] step buttons on the card
  if (clockList.items.length > 0 && !isPolaroid) {
    const accentStroke = dark
      ? "rgba(233, 123, 104, 0.86)"
      : "rgba(156, 47, 34, 0.82)";
    const accentFill = dark ? "#e97b68" : "#9c2f22";
    const accentWash = dark
      ? "rgba(233, 123, 104, 0.16)"
      : "rgba(156, 47, 34, 0.10)";
    const activeCapId =
      typeof options?.activeClockCapId === "string"
        ? options.activeClockCapId
        : options?.clockProjected
          ? clockList.items[0]?.cap?.id ?? null
          : null;

    const drawStepBtn = (rect, glyph, disabled) => {
      ctx.save();
      ctx.globalAlpha = disabled ? 0.34 : 0.96;
      drawRoundedRectPath(ctx, rect.x, rect.y, rect.w, rect.h, 7);
      ctx.fillStyle = accentWash;
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = accentStroke;
      ctx.stroke();
      ctx.fillStyle = accentFill;
      ctx.font = `700 ${rect.h <= 44 ? 29 : 32}px ${FONT_WENKAI_MONO}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(glyph, rect.x + rect.w * 0.5, rect.y + rect.h * 0.52);
      ctx.restore();
    };

    for (const clockLayout of clockList.items) {
      const cap = clockLayout.cap;
      const segs = Math.max(2, Math.min(24, Number(cap.data?.segments) || 6));
      const val = Math.max(0, Math.min(segs, Number(cap.data?.value) || 0));
      const barH = clockList.items.length >= 2 ? 15 : 18;
      const by = clockLayout.btnY + clockLayout.btnSize - barH - 4;
      const segGap = segs > 10 ? 3 : 5;
      const sw = (clockLayout.barW - segGap * (segs - 1)) / segs;
      const isProjected = Boolean(activeCapId && cap.id === activeCapId);

      ctx.save();
      const clockLabel = String(cap.data?.name || "事件钟").trim();
      ctx.font = `700 ${clockList.items.length >= 2 ? 18 : 20}px ${FONT_WENKAI}`;
      ctx.fillStyle = isProjected
        ? accentFill
        : dark
          ? "rgba(243, 232, 208, 0.82)"
          : "rgba(62, 50, 36, 0.78)";
      ctx.textBaseline = "bottom";
      ctx.textAlign = "left";
      const prefix = isProjected ? "● " : "";
      const maxNameW = clockLayout.barW - 50;
      let shownName = `${prefix}${clockLabel}`;
      while (shownName.length > 3 && ctx.measureText(shownName).width > maxNameW) {
        shownName = `${shownName.slice(0, -2)}…`;
      }
      ctx.fillText(shownName, clockLayout.barX, by - 5);
      ctx.textAlign = "right";
      ctx.fillStyle = accentFill;
      ctx.font = `700 ${clockList.items.length >= 2 ? 18 : 20}px ${FONT_WENKAI_MONO}`;
      ctx.fillText(`${val}/${segs}`, clockLayout.barX + clockLayout.barW, by - 5);

      for (let i = 0; i < segs; i++) {
        const x = clockLayout.barX + i * (sw + segGap);
        if (i < val) {
          ctx.fillStyle = accentFill;
          ctx.fillRect(x, by, sw, barH);
        } else {
          ctx.strokeStyle = accentStroke;
          ctx.lineWidth = 2;
          ctx.strokeRect(x + 1, by + 1, sw - 2, barH - 2);
        }
      }

      drawStepBtn(clockLayout.minus, "−", val <= 0);
      drawStepBtn(clockLayout.plus, "+", val >= segs);
      ctx.restore();
    }

    // Compact "+N 进度钟" overflow badge when a note holds more than 2 clocks
    if (clockList.overflowCount > 0) {
      ctx.save();
      const badgeText = `+${clockList.overflowCount} 进度钟`;
      ctx.font = `700 18px ${FONT_WENKAI}`;
      const tw = ctx.measureText(badgeText).width;
      const bw = tw + 22;
      const bh = 30;
      const bx = 44;
      const by = clockList.items[0].btnY + (clockList.items[0].btnSize - bh) * 0.5;
      drawRoundedRectPath(ctx, bx, by, bw, bh, 6);
      ctx.fillStyle = accentWash;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = accentStroke;
      ctx.stroke();
      ctx.fillStyle = accentFill;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badgeText, bx + bw * 0.5, by + bh * 0.53);
      ctx.restore();
    }
  }

  // Ink absorption pass
  ctx.save();
  ctx.globalAlpha = 0.94;
  ctx.fillStyle = dark ? "#f3e8d0" : "#2c251c";
  if (isPolaroid) {
    // Classic Polaroid handwritten/editorial bottom caption
    ctx.font = `600 46px ${FONT_WENKAI}`;
    const titleLines = wrapText(ctx, note.title, width - 104, 1);
    titleLines.forEach((line, i) => ctx.fillText(line, 52, top + i * 54));
    if (note.body && !image) {
      drawRichBody(ctx, note.body, {
        x: 52,
        y: top + 44,
        maxW: width - 104,
        maxLines: 1,
        lineH: 48,
        dark,
      });
    }
  } else {
    ctx.font = `700 52px ${FONT_WENKAI}`;
    const title = wrapText(ctx, note.title, width - 92, 2);
    title.forEach((line, i) => ctx.fillText(line, 46, top + i * 62));
    top += title.length * 62 + 22;
    const footerReserve =
      clockList.items.length >= 2
        ? 174
        : clockCap || diceBtn
          ? 108
          : 44;
    const maxLines = Math.max(
      0,
      Math.min(5, Math.floor((height - top - footerReserve) / 56)),
    );
    drawRichBody(ctx, note.body, {
      x: 46,
      y: top,
      maxW: width - 98,
      maxLines,
      lineH: 56,
      dark,
    });
  }
  ctx.restore();

  // Tactile stamped dice-roll trigger button directly on the card
  if (diceBtn) {
    const notation = String(diceBtn.cap.data?.notation || "1d20").trim();
    const label = String(diceBtn.cap.data?.label || "").trim();
    const last = diceBtn.cap.data?.last;
    const primaryText = label ? `${label} · ${notation}` : `投掷 ${notation}`;
    const pillText =
      last != null ? `${primaryText} (${last})` : primaryText;

    ctx.save();
    ctx.font = `700 ${isPolaroid ? 22 : 25}px ${FONT_WENKAI}`;
    const iconW = 30;
    const textW = ctx.measureText(pillText).width;
    const drawnW = Math.min(diceBtn.w, Math.max(180, textW + iconW + 46));
    const bx = diceBtn.x;
    const by = diceBtn.y;
    const bh = diceBtn.h;

    drawRoundedRectPath(ctx, bx, by, drawnW, bh, 8);
    ctx.fillStyle = dark
      ? "rgba(232, 186, 114, 0.18)"
      : "rgba(156, 47, 34, 0.11)";
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = dark
      ? "rgba(242, 206, 146, 0.72)"
      : "rgba(156, 47, 34, 0.68)";
    ctx.stroke();

    // Inner hairline accent for vintage ticket/stamp feel
    drawRoundedRectPath(ctx, bx + 4, by + 4, drawnW - 8, bh - 8, 5);
    ctx.lineWidth = 1;
    ctx.strokeStyle = dark
      ? "rgba(242, 206, 146, 0.28)"
      : "rgba(156, 47, 34, 0.24)";
    ctx.stroke();

    ctx.fillStyle = dark ? "#f5e3be" : "#88251a";
    ctx.textBaseline = "middle";
    ctx.font = `700 ${isPolaroid ? 24 : 27}px ${FONT_WENKAI}`;
    ctx.fillText("⚄", bx + 16, by + bh * 0.52);

    ctx.font = `700 ${isPolaroid ? 21 : 24}px ${FONT_WENKAI}`;
    let shownText = pillText;
    const maxTextW = drawnW - iconW - 30;
    while (shownText.length > 3 && ctx.measureText(shownText).width > maxTextW) {
      shownText = `${shownText.slice(0, -2)}…`;
    }
    ctx.fillText(shownText, bx + 16 + iconW, by + bh * 0.52);
    ctx.restore();
  }
}

export function createNoteTexture(note, image = null, options = {}) {
  const width = note?.cardStyle === "id_card" ? 1024 : 768,
    height = Math.round(width / cardAspect(note));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  drawNoteToCanvas(canvas, note, image, options);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  return texture;
}

/**
 * @param {any} note
 * @param {HTMLImageElement | null} [image]
 * @param {any} [options]
 * @returns {string}
 */
export function renderNotePreviewDataUrl(note, image = null, options = {}) {
  const aspect = cardAspect(note);
  const isIdCard = note?.cardStyle === "id_card";
  const width = isIdCard ? 512 : 384;
  const height = Math.round(width / aspect);
  const fullW = isIdCard ? 1024 : 768;
  const full = document.createElement("canvas");
  full.width = fullW;
  full.height = Math.round(fullW / aspect);
  drawNoteToCanvas(full, note, image, options);
  const thumb = document.createElement("canvas");
  thumb.width = width;
  thumb.height = height;
  const tctx = thumb.getContext("2d", { colorSpace: "srgb" });
  tctx.drawImage(full, 0, 0, width, height);
  return thumb.toDataURL("image/webp", 0.9);
}

export function buildNoteCardTextureKey(note, activeClockCapId, surfaceInk) {
  return JSON.stringify([
    note.title,
    note.body,
    note.cardStyle,
    note.color,
    note.capabilities,
    note.imageUrl,
    activeClockCapId,
    surfaceInk?.terminalMode ?? null,
    surfaceInk?.renderStyle ?? "default",
  ]);
}

function paintNoirHalftoneBand(ctx, x, y, w, h, dotColor, spacing = 10, radius = 2.1) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = dotColor;
  const diag = Math.hypot(w, h);
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  ctx.translate(cx, cy);
  ctx.rotate(Math.PI / 4);
  for (let gx = -diag; gx <= diag; gx += spacing) {
    for (let gy = -diag; gy <= diag; gy += spacing) {
      ctx.beginPath();
      ctx.arc(gx, gy, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function applyNoirDuotoneToRect(ctx, x, y, w, h) {
  const ix = Math.max(0, Math.floor(x));
  const iy = Math.max(0, Math.floor(y));
  const iw = Math.min(ctx.canvas.width - ix, Math.ceil(w));
  const ih = Math.min(ctx.canvas.height - iy, Math.ceil(h));
  if (iw <= 0 || ih <= 0) return;
  try {
    const img = ctx.getImageData(ix, iy, iw, ih);
    const data = img.data;
    for (let idx = 0; idx < data.length; idx += 4) {
      const luma =
        (0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2]) /
        255;
      const contrast = Math.max(0, Math.min(1, (luma - 0.5) * 1.25 + 0.5));
      data[idx] = Math.round(22 + (232 - 22) * contrast);
      data[idx + 1] = Math.round(26 + (228 - 26) * contrast);
      data[idx + 2] = Math.round(36 + (216 - 36) * contrast);
    }
    ctx.putImageData(img, ix, iy);
  } catch {
    ctx.save();
    ctx.fillStyle = "rgba(22, 26, 36, 0.24)";
    ctx.fillRect(ix, iy, iw, ih);
    ctx.restore();
  }
}

function drawNoirWedgeDial(ctx, cx, cy, radius, value, segments, accentColor) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = "#f2ede2";
  ctx.fill();
  const step = (Math.PI * 2) / Math.max(2, segments);
  for (let idx = 0; idx < segments; idx++) {
    const start = -Math.PI / 2 + idx * step;
    const end = start + step;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius - 1.5, start, end);
    ctx.closePath();
    ctx.fillStyle = idx < value ? accentColor : "#ebe5d8";
    ctx.fill();
    ctx.strokeStyle = "#0d1018";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = "#0d1018";
  ctx.lineWidth = 3.2;
  ctx.stroke();
  ctx.restore();
}

function drawNoirIdCardToCanvas(canvas, note, image = null) {
  const width = canvas.width;
  const height = canvas.height;
  const ctx = canvas.getContext("2d", { colorSpace: "srgb" });
  const fields = parseIdCardFields(note);
  const cornerR = Math.round(height * 0.056);

  ctx.clearRect(0, 0, width, height);
  ctx.save();
  drawRoundedRectPath(ctx, 14, 14, width - 18, height - 18, cornerR);
  ctx.fillStyle = "#0b0e14";
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRectPath(ctx, 4, 4, width - 20, height - 20, cornerR);
  ctx.clip();
  ctx.fillStyle = "#efeae0";
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = "#121622";
  ctx.fillRect(0, 0, width, 128);
  paintNoirHalftoneBand(ctx, 0, 0, width, 128, "rgba(56, 189, 248, 0.28)", 12, 2.3);
  ctx.fillStyle = "#38bdf8";
  ctx.fillRect(0, 120, width, 10);

  ctx.fillStyle = "#f2ede2";
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = `700 44px ${FONT_WENKAI}`;
  ctx.fillText(fields.org, 44, 72, 600);
  ctx.fillStyle = "#38bdf8";
  ctx.font = `700 18px ${FONT_WENKAI_MONO}`;
  ctx.fillText(`PRESS BADGE // ${fields.en}`, 44, 106, 620);

  const leftX = 48;
  const leftMaxW = 540;
  const holderName = String(note?.title || "未命名持证人").trim();
  ctx.fillStyle = "#0d1018";
  let nameSize = 52;
  ctx.font = `700 ${nameSize}px ${FONT_WENKAI}`;
  while (nameSize > 28 && ctx.measureText(holderName).width > leftMaxW) {
    nameSize -= 2;
    ctx.font = `700 ${nameSize}px ${FONT_WENKAI}`;
  }
  ctx.fillText(holderName, leftX, 232, leftMaxW);

  ctx.fillStyle = "#333c4e";
  ctx.font = `700 28px ${FONT_WENKAI_MONO}`;
  ctx.fillText(fields.idNo, leftX, 290, leftMaxW);

  ctx.fillStyle = "#141824";
  ctx.font = `600 30px ${FONT_WENKAI}`;
  ctx.fillText(fields.line1, leftX, 372, leftMaxW);
  ctx.fillText(fields.line2, leftX, 420, leftMaxW);
  if (fields.enrolledAt) {
    ctx.fillStyle = "#3b4456";
    ctx.font = `600 24px ${FONT_WENKAI_MONO}`;
    ctx.fillText(fields.enrolledAt, leftX, 478, leftMaxW);
  }

  ctx.fillStyle = "#0d1018";
  ctx.fillRect(leftX, 530, 310, 44);
  ctx.fillStyle = "#f5b942";
  ctx.font = `700 24px ${FONT_WENKAI_MONO}`;
  ctx.fillText(fields.kind, leftX + 14, 560, 282);

  const photoX = 648;
  const photoY = 158;
  const photoW = 296;
  const photoH = 342;
  ctx.fillStyle = "#0b0e14";
  ctx.fillRect(photoX + 8, photoY + 8, photoW, photoH);
  ctx.fillStyle = "#e8e4d8";
  ctx.fillRect(photoX, photoY, photoW, photoH);
  if (image) {
    const scale = Math.max(photoW / image.width, photoH / image.height);
    const dw = image.width * scale;
    const dh = image.height * scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(photoX, photoY, photoW, photoH);
    ctx.clip();
    ctx.drawImage(
      image,
      photoX + (photoW - dw) / 2,
      photoY + (photoH - dh) / 2,
      dw,
      dh,
    );
    ctx.restore();
    applyNoirDuotoneToRect(ctx, photoX, photoY, photoW, photoH);
  } else {
    drawIdPortraitPlaceholder(ctx, photoX, photoY, photoW, photoH);
  }
  ctx.strokeStyle = "#0d1018";
  ctx.lineWidth = 6;
  ctx.strokeRect(photoX, photoY, photoW, photoH);
  drawIdBarcode(ctx, 648, 524, 296, 56, fields.idNo, "#0d1018");
  ctx.restore();

  ctx.save();
  drawRoundedRectPath(ctx, 4, 4, width - 20, height - 20, cornerR);
  ctx.strokeStyle = "#0d1018";
  ctx.lineWidth = 10;
  ctx.stroke();
  ctx.restore();
}

function drawNoirComicCardToCanvas(canvas, note, image = null, options = {}) {
  if (note?.cardStyle === "id_card") {
    drawNoirIdCardToCanvas(canvas, note, image);
    return;
  }
  const width = canvas.width;
  const height = canvas.height;
  const ctx = canvas.getContext("2d", { colorSpace: "srgb" });
  const style = note?.cardStyle || "note";
  const isPolaroid = style === "polaroid";
  const paletteByStyle = {
    note: {
      paper: "#f3efe4",
      accent: "#f5b942",
      bandBg: "#171c28",
      bandInk: "#f5b942",
      tag: "CLUE // 线索",
    },
    polaroid: {
      paper: "#ede8dc",
      accent: "#38bdf8",
      bandBg: "#121723",
      bandInk: "#38bdf8",
      tag: "PHOTO PANEL // 影像",
    },
    dossier: {
      paper: "#ede7f4",
      accent: "#c084fc",
      bandBg: "#1b1429",
      bandInk: "#d8b4fe",
      tag: `DOSSIER // ${String(note?.id ?? "NEW").slice(-6).toUpperCase()}`,
    },
    urgent: {
      paper: "#f7eaec",
      accent: "#f43f5e",
      bandBg: "#260f16",
      bandInk: "#fb7185",
      tag: "URGENT // 危险线索",
    },
  };
  const pal = paletteByStyle[style] ?? paletteByStyle.note;
  const frameX = 10;
  const frameY = 10;
  const frameW = width - 26;
  const frameH = height - 26;

  ctx.fillStyle = "#161a24";
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = "#080a0f";
  ctx.fillRect(frameX + 12, frameY + 12, frameW, frameH);

  ctx.fillStyle = pal.paper;
  ctx.fillRect(frameX, frameY, frameW, frameH);

  const headerH = isPolaroid ? 48 : 66;
  ctx.fillStyle = pal.bandBg;
  ctx.fillRect(frameX, frameY, frameW, headerH);
  paintNoirHalftoneBand(
    ctx,
    frameX,
    frameY,
    frameW,
    headerH,
    "rgba(255, 255, 255, 0.14)",
    10,
    2.0,
  );
  ctx.fillStyle = pal.accent;
  ctx.fillRect(frameX, frameY + headerH - 7, frameW, 7);

  ctx.fillStyle = pal.bandInk;
  ctx.font = `700 ${isPolaroid ? 19 : 23}px ${FONT_WENKAI_MONO}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(pal.tag, frameX + 24, frameY + (headerH - 7) * 0.52);

  const clockList = getClockStepUvRectsList(note);
  const clockCap = clockList.items[0]?.cap ?? null;
  const diceBtn = getDiceButtonUvRect(note);

  if (style === "dossier") {
    ctx.strokeStyle = "rgba(192, 132, 252, 0.25)";
    ctx.lineWidth = 2;
    const ruleStop =
      height -
      (clockList.items.length >= 2
        ? 182
        : clockCap || diceBtn
          ? 114
          : 44);
    for (let y = 196; y < ruleStop; y += 64) {
      ctx.beginPath();
      ctx.moveTo(frameX + 28, y);
      ctx.lineTo(frameX + frameW - 28, y);
      ctx.stroke();
    }
  }

  let top = frameY + headerH + 46;

  if (image || isPolaroid) {
    const padX = isPolaroid ? Math.round(width * 0.068) : 44;
    const padTop = isPolaroid ? frameY + headerH + 18 : frameY + headerH + 20;
    const availW = width - padX * 2 - 12;
    const photoH = isPolaroid
      ? Math.round(height * 0.62)
      : Math.round(height * 0.34);

    ctx.fillStyle = "#0b0e14";
    ctx.fillRect(padX + 7, padTop + 7, availW, photoH);
    if (image) {
      const scale = Math.max(availW / image.width, photoH / image.height);
      ctx.save();
      ctx.beginPath();
      ctx.rect(padX, padTop, availW, photoH);
      ctx.clip();
      ctx.drawImage(
        image,
        padX + (availW - image.width * scale) / 2,
        padTop + (photoH - image.height * scale) / 2,
        image.width * scale,
        image.height * scale,
      );
      ctx.restore();
      applyNoirDuotoneToRect(ctx, padX, padTop, availW, photoH);
    } else {
      ctx.fillStyle = "#161a24";
      ctx.fillRect(padX, padTop, availW, photoH);
      paintNoirHalftoneBand(
        ctx,
        padX,
        padTop,
        availW,
        photoH,
        "rgba(232, 228, 216, 0.14)",
        14,
        2.2,
      );
      ctx.fillStyle = "#e8e4d8";
      ctx.font = `700 24px ${FONT_WENKAI}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("点击投射线索影像", padX + availW * 0.5, padTop + photoH * 0.5);
    }
    ctx.strokeStyle = "#0d1018";
    ctx.lineWidth = 6;
    ctx.strokeRect(padX, padTop, availW, photoH);
    top = padTop + photoH + (isPolaroid ? 52 : 50);
  }

  const enabledCaps = (note?.capabilities ?? []).filter((cap) => cap.enabled);
  const hasSecretCap = enabledCaps.some(
    (cap) => cap.type === "secret" && cap.data?.scope !== "all",
  );
  const isSealedStub = note?.title === "机密便签" && !note?.body && hasSecretCap;

  if (hasSecretCap) {
    ctx.save();
    const stripY = frameY + headerH + 6;
    ctx.fillStyle = "#0d1018";
    ctx.fillRect(frameX + frameW - 228, stripY, 212, 30);
    ctx.fillStyle = "#f43f5e";
    ctx.fillRect(frameX + frameW - 228, stripY, 8, 30);
    ctx.fillStyle = "#f2ede2";
    ctx.font = `700 15px ${FONT_WENKAI_MONO}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("REDACTED // 机密", frameX + frameW - 210, stripY + 16);
    ctx.restore();
  }

  if (isSealedStub) {
    ctx.save();
    ctx.translate(width * 0.5, height * 0.54);
    ctx.rotate(-0.2);
    ctx.fillStyle = "#0d1018";
    ctx.fillRect(-218, -60, 436, 120);
    ctx.strokeStyle = "#f43f5e";
    ctx.lineWidth = 6;
    ctx.strokeRect(-212, -54, 424, 108);
    ctx.fillStyle = "#f43f5e";
    ctx.font = `700 48px ${FONT_WENKAI}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("机密封条", 0, -8);
    ctx.fillStyle = "#f2ede2";
    ctx.font = `700 18px ${FONT_WENKAI_MONO}`;
    ctx.fillText("REDACTED // EYES ONLY", 0, 34);
    ctx.restore();
  }

  if (clockList.items.length > 0 && !isPolaroid) {
    const activeCapId =
      typeof options?.activeClockCapId === "string"
        ? options.activeClockCapId
        : options?.clockProjected
          ? clockList.items[0]?.cap?.id ?? null
          : null;
    const drawStepBtn = (rect, glyph, disabled) => {
      ctx.save();
      ctx.globalAlpha = disabled ? 0.35 : 1;
      ctx.fillStyle = "#0d1018";
      ctx.fillRect(rect.x + 3, rect.y + 3, rect.w, rect.h);
      ctx.fillStyle = pal.paper;
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      ctx.strokeStyle = "#0d1018";
      ctx.lineWidth = 3;
      ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
      ctx.fillStyle = "#0d1018";
      ctx.font = `700 ${rect.h <= 44 ? 28 : 30}px ${FONT_WENKAI_MONO}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(glyph, rect.x + rect.w * 0.5, rect.y + rect.h * 0.52);
      ctx.restore();
    };

    for (const clockLayout of clockList.items) {
      const cap = clockLayout.cap;
      const segs = Math.max(2, Math.min(24, Number(cap.data?.segments) || 6));
      const val = Math.max(0, Math.min(segs, Number(cap.data?.value) || 0));
      const barH = clockList.items.length >= 2 ? 16 : 18;
      const by = clockLayout.btnY + clockLayout.btnSize - barH - 4;
      const segGap = segs > 10 ? 3 : 5;
      const dialR = clockList.items.length >= 2 ? 15 : 18;
      const dialCx = clockLayout.barX + dialR;
      const dialCy = clockLayout.btnY + clockLayout.btnSize * 0.5;
      drawNoirWedgeDial(ctx, dialCx, dialCy, dialR, val, segs, pal.accent);
      const barStartX = clockLayout.barX + dialR * 2 + 12;
      const barAvailW = Math.max(80, clockLayout.barW - dialR * 2 - 12);
      const sw = (barAvailW - segGap * (segs - 1)) / segs;
      const isProjected = Boolean(activeCapId && cap.id === activeCapId);

      ctx.save();
      const clockLabel = String(cap.data?.name || "事件钟").trim();
      ctx.font = `700 ${clockList.items.length >= 2 ? 18 : 20}px ${FONT_WENKAI}`;
      ctx.fillStyle = "#0d1018";
      ctx.textBaseline = "bottom";
      ctx.textAlign = "left";
      const prefix = isProjected ? "● " : "";
      let shownName = `${prefix}${clockLabel}`;
      const maxNameW = barAvailW - 56;
      while (shownName.length > 3 && ctx.measureText(shownName).width > maxNameW) {
        shownName = `${shownName.slice(0, -2)}…`;
      }
      ctx.fillText(shownName, barStartX, by - 5);
      ctx.textAlign = "right";
      ctx.fillStyle = "#0d1018";
      ctx.font = `700 ${clockList.items.length >= 2 ? 18 : 20}px ${FONT_WENKAI_MONO}`;
      ctx.fillText(`${val}/${segs}`, barStartX + barAvailW, by - 5);

      for (let idx = 0; idx < segs; idx++) {
        const sx = barStartX + idx * (sw + segGap);
        ctx.fillStyle = idx < val ? pal.accent : "#ffffff";
        ctx.fillRect(sx, by, sw, barH);
        ctx.strokeStyle = "#0d1018";
        ctx.lineWidth = 2.4;
        ctx.strokeRect(sx, by, sw, barH);
      }
      drawStepBtn(clockLayout.minus, "−", val <= 0);
      drawStepBtn(clockLayout.plus, "+", val >= segs);
      ctx.restore();
    }
  }

  ctx.save();
  ctx.fillStyle = "#0d1018";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  if (isPolaroid) {
    ctx.font = `700 44px ${FONT_WENKAI}`;
    const titleLines = wrapText(ctx, note.title, width - 110, 1);
    titleLines.forEach((line, idx) => ctx.fillText(line, 48, top + idx * 52));
  } else {
    ctx.font = `700 50px ${FONT_WENKAI}`;
    const titleLines = wrapText(ctx, note.title, width - 104, 2);
    titleLines.forEach((line, idx) => ctx.fillText(line, 44, top + idx * 58));
    top += titleLines.length * 58 + 20;
    const footerReserve =
      clockList.items.length >= 2
        ? 182
        : clockCap || diceBtn
          ? 116
          : 46;
    const maxLines = Math.max(
      0,
      Math.min(5, Math.floor((height - top - footerReserve) / 54)),
    );
    drawRichBody(ctx, note.body, {
      x: 44,
      y: top,
      maxW: width - 108,
      maxLines,
      lineH: 54,
      dark: false,
    });
  }
  ctx.restore();

  if (diceBtn) {
    const notation = String(diceBtn.cap.data?.notation || "2d6").trim();
    const label = String(diceBtn.cap.data?.label || "").trim();
    const last = diceBtn.cap.data?.last;
    const primaryText = label ? `${label} · ${notation}` : `投掷 ${notation}`;
    const pillText = last != null ? `${primaryText} (${last})` : primaryText;
    ctx.save();
    ctx.font = `700 ${isPolaroid ? 22 : 24}px ${FONT_WENKAI}`;
    const drawnW = Math.min(
      diceBtn.w,
      Math.max(180, ctx.measureText(pillText).width + 76),
    );
    ctx.fillStyle = "#0d1018";
    ctx.fillRect(diceBtn.x + 4, diceBtn.y + 4, drawnW, diceBtn.h);
    ctx.fillStyle = pal.accent;
    ctx.fillRect(diceBtn.x, diceBtn.y, drawnW, diceBtn.h);
    ctx.strokeStyle = "#0d1018";
    ctx.lineWidth = 3.2;
    ctx.strokeRect(diceBtn.x, diceBtn.y, drawnW, diceBtn.h);
    ctx.fillStyle = "#0d1018";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText("⚄", diceBtn.x + 14, diceBtn.y + diceBtn.h * 0.52);
    let shownText = pillText;
    const maxTextW = drawnW - 56;
    while (shownText.length > 3 && ctx.measureText(shownText).width > maxTextW) {
      shownText = `${shownText.slice(0, -2)}…`;
    }
    ctx.fillText(shownText, diceBtn.x + 44, diceBtn.y + diceBtn.h * 0.52);
    ctx.restore();
  }

  ctx.strokeStyle = "#0d1018";
  ctx.lineWidth = 8;
  ctx.strokeRect(frameX, frameY, frameW, frameH);
  if (style === "urgent") {
    ctx.strokeStyle = "#f43f5e";
    ctx.lineWidth = 4;
    ctx.strokeRect(frameX + 10, frameY + 10, frameW - 20, frameH - 20);
  }
}

const roughMaps = new Map();
export function noteRoughnessMap(note, photo = false) {
  const aspect = cardAspect(note);
  const key = `${note.cardStyle}:${photo}:${Math.round(aspect * 20)}`;
  if (roughMaps.has(key)) return roughMaps.get(key);
  const canvas = document.createElement("canvas");
  canvas.width = 192;
  canvas.height = Math.round(192 / aspect);
  const ctx = canvas.getContext("2d", { colorSpace: "srgb" });
  const isPolaroid = note.cardStyle === "polaroid";
  const isIdCard = note.cardStyle === "id_card";
  if (isIdCard) {
    // Smooth laminated PVC finish with faint micro-wear and extra-gloss photo bay
    ctx.fillStyle = "#484848";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const rand = seededRand(hash(key));
    for (let i = 0; i < 45; i++) {
      const shade = 62 + Math.floor(rand() * 26);
      ctx.fillStyle = `rgba(${shade},${shade},${shade},0.22)`;
      ctx.beginPath();
      ctx.arc(rand() * canvas.width, rand() * canvas.height, 4 + rand() * 16, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#262626";
    ctx.fillRect(
      (654 / 1024) * canvas.width,
      (148 / 646) * canvas.height,
      (296 / 1024) * canvas.width,
      (342 / 646) * canvas.height,
    );
  } else {
    // Satin-matte cardstock base with gentle organic variation
    ctx.fillStyle = isPolaroid ? "#b8b8b8" : "#d4d4d4";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const rand = seededRand(hash(key));
    for (let i = 0; i < 90; i++) {
      const shade = (isPolaroid ? 172 : 196) + Math.floor(rand() * 34);
      ctx.fillStyle = `rgba(${shade},${shade},${shade},0.28)`;
      ctx.beginPath();
      ctx.arc(rand() * canvas.width, rand() * canvas.height, 4 + rand() * 14, 0, Math.PI * 2);
      ctx.fill();
    }
    if (photo || isPolaroid) {
      // Glossy photo emulsion region
      const padX = isPolaroid ? canvas.width * 0.068 : (44 / 768) * canvas.width;
      const padTop = isPolaroid ? canvas.height * 0.062 : (64 / (768 / aspect)) * canvas.height;
      const availW = canvas.width - padX * 2;
      const photoH = canvas.height * (isPolaroid ? 0.66 : 0.36);
      ctx.fillStyle = photo ? "#1c1c1c" : "#444444";
      ctx.fillRect(padX, padTop, availW, photoH);
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = NoColorSpace;
  texture.anisotropy = 4;
  roughMaps.set(key, texture);
  return texture;
}

let cachedPaperNormal = null;
/**
 * Shared procedural tangent-space paper fiber micro-normal map.
 * Gives every note realistic cotton-cardstock tooth under directional lighting.
 */
export function notePaperNormalMap() {
  if (cachedPaperNormal) return cachedPaperNormal;
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(size, size);
  const h = new Float32Array(size * size);
  const rand = seededRand(0x517cc1b7);
  // Tileable multi-scale fiber heightfield
  for (let i = 0; i < size * size; i++) {
    h[i] = (rand() - 0.5) * 0.45;
  }
  // Directional cotton fibers wrapped across tile borders
  for (let k = 0; k < 220; k++) {
    const x0 = Math.floor(rand() * size);
    const y0 = Math.floor(rand() * size);
    const len = 8 + Math.floor(rand() * 24);
    const horiz = rand() > 0.45;
    const amp = (rand() > 0.5 ? 1 : -1) * (0.25 + rand() * 0.35);
    for (let s = 0; s < len; s++) {
      const x = (x0 + (horiz ? s : 0)) & (size - 1);
      const y = (y0 + (horiz ? 0 : s)) & (size - 1);
      h[y * size + x] += amp;
    }
  }
  // One box-blur pass to smooth pixel noise into soft paper grain
  const blur = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1) & (size - 1);
    const yp = (y + 1) & (size - 1);
    for (let x = 0; x < size; x++) {
      const xm = (x - 1) & (size - 1);
      const xp = (x + 1) & (size - 1);
      blur[y * size + x] =
        (h[y * size + x] * 4 +
          h[y * size + xm] +
          h[y * size + xp] +
          h[ym * size + x] +
          h[yp * size + x]) /
        8;
    }
  }
  const strength = 1.65;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1) & (size - 1);
    const yp = (y + 1) & (size - 1);
    for (let x = 0; x < size; x++) {
      const xm = (x - 1) & (size - 1);
      const xp = (x + 1) & (size - 1);
      const dx = (blur[y * size + xp] - blur[y * size + xm]) * strength;
      const dy = (blur[yp * size + x] - blur[ym * size + x]) * strength;
      const invLen = 1 / Math.hypot(dx, dy, 1);
      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = invLen;
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      img.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = NoColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(2.5, 3.0);
  tex.anisotropy = 4;
  cachedPaperNormal = tex;
  return tex;
}
