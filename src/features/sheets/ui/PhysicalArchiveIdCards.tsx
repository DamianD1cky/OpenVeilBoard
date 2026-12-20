import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  type AvoidCardInput,
  type NormalizedRect,
} from "../../../domain/avoidance";
import { computeIdCardPartingOffsets } from "../domain/idCardParting";
import { playSound } from "../../audio/audioEngine.js";
import type { IndentRect } from "../../../ui/PaperDialog";
import { getIdCardIdentity, ID_CARD_KINDS } from "../domain/idCard";
import type { SheetEnvelope, SheetKind } from "../domain/types";
import { PhysicalPvcIdCard } from "./PhysicalPvcIdCard";
import { useTabletopLighting } from "./tabletopLightingContext";

const PAGE_SIZE = 10;

interface CardAvoidanceOffset {
  dxPx: number;
  dyPx: number;
  yawDeg: number;
  scale: number;
}

export function PhysicalArchiveIdCards({
  sheets,
  loading,
  error,
  onOpen,
  focusSheetId = null,
  avoidanceZone = null,
  avoidanceStageRect = null,
}: {
  sheets: SheetEnvelope[];
  loading: boolean;
  error: string;
  onOpen: (sheetId: string) => void;
  focusSheetId?: string | null;
  avoidanceZone?: NormalizedRect | null;
  avoidanceStageRect?: IndentRect | null;
}) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<SheetKind | "">("");
  const [page, setPage] = useState(() => {
    if (!focusSheetId) return 0;
    const idx = sheets.findIndex((sheet) => sheet.id === focusSheetId);
    return idx >= 0 ? Math.floor(idx / PAGE_SIZE) : 0;
  });
  const { scene } = useTabletopLighting();
  const gridRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const hadAvoidanceRef = useRef(false);
  const lastFocusedIdRef = useRef<string | null>(focusSheetId);
  const [avoidOffsets, setAvoidOffsets] = useState<
    Record<string, CardAvoidanceOffset>
  >({});

  const filtered = useMemo(
    () =>
      sheets.filter((sheet) => {
        if (kind && sheet.kind !== kind) return false;
        const card = getIdCardIdentity(sheet);
        const cainSearch = card.cainCard
          ? `${card.cainCard.variant === "obsidian" ? "CAIN 黑卡 obsidian" : "CAIN 白卡 classic"} ${card.cainCard.latinName} ${card.cainCard.agenda} CAT ${card.cainCard.category} ${card.cainCard.blasphemy.roman} ${card.cainCard.blasphemy.zh} ${card.cainCard.blasphemy.en} ${card.cainCard.blasphemy.source}`
          : "";
        const cocSearch = card.cocCard
          ? `${card.cocCard.era === "modern" ? "CoC 7e 现代 modern" : "CoC 7e 1920s 复古"} ${card.cocCard.occupation} ${card.cocCard.latinName} ${card.cocCard.residence}`
          : "";
        const dndSearch = card.dndCard
          ? `${card.dndCard.variant === "obsidian" ? "D&D 2024 黑金 obsidian" : "D&D 2024 经典 parchment"} ${card.dndCard.derived.cls.zh} ${card.dndCard.derived.cls.en} ${card.dndCard.derived.species.zh} ${card.dndCard.derived.species.en} ${card.dndCard.derived.background.zh} ${card.dndCard.derived.background.en} ${card.dndCard.latinName}`
          : "";
        return `${card.name} ${card.serial} ${card.subtitle} ${card.intro} ${card.threatTag} ${cainSearch} ${cocSearch} ${dndSearch}`
          .toLowerCase()
          .includes(query.trim().toLowerCase());
      }),
    [sheets, query, kind],
  );

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pageItems = filtered.slice(
    currentPage * PAGE_SIZE,
    (currentPage + 1) * PAGE_SIZE,
  );
  const pageIdsKey = pageItems.map((sheet) => sheet.id).join(",");

  useEffect(() => {
    if (!focusSheetId || focusSheetId === lastFocusedIdRef.current) return;
    lastFocusedIdRef.current = focusSheetId;
    const idx = filtered.findIndex((sheet) => sheet.id === focusSheetId);
    if (idx >= 0) {
      setPage(Math.floor(idx / PAGE_SIZE));
    }
  }, [focusSheetId, filtered]);

  useLayoutEffect(() => {
    if (!avoidanceZone) {
      if (hadAvoidanceRef.current) {
        hadAvoidanceRef.current = false;
        playSound("polaroid.shuffle", { volume: 0.14, pan: 0 });
      }
      setAvoidOffsets({});
      scene?.tabletopLighting?.repaintForMs?.(480);
      return;
    }

    const compute = (withSound: boolean) => {
      const grid = gridRef.current;
      if (!grid) {
        setAvoidOffsets({});
        return;
      }
      const gridRect = grid.getBoundingClientRect();
      const fallbackInset = Math.min(
        52,
        Math.max(28, window.innerWidth * 0.044),
      );
      const measuredStage = !avoidanceStageRect
        ? (document
            .querySelector<HTMLElement>(".tray-overlay-stage")
            ?.getBoundingClientRect() ?? null)
        : null;
      const stageLeft =
        avoidanceStageRect?.left ?? measuredStage?.left ?? fallbackInset;
      const stageTop =
        avoidanceStageRect?.top ?? measuredStage?.top ?? fallbackInset;
      const stageWidth = Math.max(
        1,
        avoidanceStageRect?.width ??
          measuredStage?.width ??
          window.innerWidth - fallbackInset * 2,
      );
      const stageHeight = Math.max(
        1,
        avoidanceStageRect?.height ??
          measuredStage?.height ??
          window.innerHeight - fallbackInset * 2,
      );

      const inputs: AvoidCardInput[] = [];
      for (const sheet of pageItems) {
        const el = cardRefs.current.get(sheet.id);
        if (!el) continue;
        const cardW = el.offsetWidth;
        const cardH = el.offsetHeight;
        if (cardW <= 0 || cardH <= 0) continue;
        const restCenterX = gridRect.left + el.offsetLeft + cardW * 0.5;
        const restCenterY = gridRect.top + el.offsetTop + cardH * 0.5;
        inputs.push({
          id: sheet.id,
          x: (restCenterX - stageLeft) / stageWidth - 0.5,
          y: (restCenterY - stageTop) / stageHeight - 0.5,
          halfW: (cardW * 0.5) / stageWidth,
          halfH: (cardH * 0.5) / stageHeight,
        });
      }

      const wellTopNorm = avoidanceStageRect?.well
        ? (avoidanceStageRect.well.top - stageTop) / stageHeight - 0.5
        : null;
      const safeBottom =
        wellTopNorm !== null
          ? Math.max(-0.05, Math.min(0.42, wellTopNorm - 0.03))
          : 0.42;
      const solved = computeIdCardPartingOffsets(inputs, avoidanceZone, {
        safeBottom,
      });
      const next: Record<string, CardAvoidanceOffset> = {};
      let anyMoved = false;
      for (const [id, off] of solved) {
        const dxPx = Math.round(off.dx * stageWidth * 10) / 10;
        const dyPx = Math.round(off.dy * stageHeight * 10) / 10;
        if (Math.hypot(dxPx, dyPx) > 1 || off.scale !== 1) {
          anyMoved = true;
          next[id] = { dxPx, dyPx, yawDeg: off.yawDeg, scale: off.scale };
        }
      }
      if (withSound && anyMoved && !hadAvoidanceRef.current) {
        playSound("polaroid.shuffle", { volume: 0.16, pan: -0.15 });
      }
      hadAvoidanceRef.current = anyMoved;
      setAvoidOffsets(next);
      scene?.tabletopLighting?.repaintForMs?.(480);
    };

    compute(true);
    const onResize = () => compute(false);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
    };
  }, [
    avoidanceZone,
    avoidanceStageRect?.left,
    avoidanceStageRect?.top,
    avoidanceStageRect?.width,
    avoidanceStageRect?.height,
    avoidanceStageRect?.well?.top,
    pageIdsKey,
  ]);

  const isAvoiding = Boolean(avoidanceZone);

  return (
    <>
      <div className={`archive-id-toolbar phys-id-toolbar${isAvoiding ? " is-receded" : ""}`}>
        <label>
          <span>检索证件</span>
          <input
            aria-label="搜索证件"
            placeholder="姓名 / 编号 / 身份…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(0);
            }}
          />
        </label>
        <select
          aria-label="证件类型"
          value={kind}
          onChange={(event) => {
            setKind(event.target.value as SheetKind | "");
            setPage(0);
          }}
        >
          <option value="">全部证件</option>
          {Object.entries(ID_CARD_KINDS).map(([value, info]) => (
            <option key={value} value={value}>
              {info.label}
            </option>
          ))}
        </select>
      </div>
      <div
        className={`archive-id-scroll phys-id-scroll${isAvoiding ? " is-avoiding" : ""}`}
      >
        {loading && <p role="status">正在读取证件档案…</p>}
        {error && <p role="alert">{error}</p>}
        {!loading && !error && !filtered.length && (
          <div className={`archive-id-empty${isAvoiding ? " is-receded" : ""}`}>
            <strong>
              {sheets.length ? "没有匹配的证件" : "还没有可查看的证件"}
            </strong>
            <p>
              {sheets.length
                ? "试试其他姓名或证件类型。"
                : "GM 点击右上角「+ 新建」创建角色卡或档案后，证件会自动收录。"}
            </p>
          </div>
        )}
        <div
          ref={gridRef}
          className={`archive-id-grid phys-id-grid${isAvoiding ? " is-avoiding" : ""}`}
        >
          {pageItems.map((sheet, index) => {
            const card = getIdCardIdentity(sheet);
            const baseRot = index % 2 === 0 ? -0.6 : 0.7;
            const avoid = avoidOffsets[sheet.id];
            const cardStyle = {
              "--card-base-rot": `${baseRot}deg`,
              "--avoid-x": `${avoid?.dxPx ?? 0}px`,
              "--avoid-y": `${avoid?.dyPx ?? 0}px`,
              "--avoid-rot": `${avoid?.yawDeg ?? 0}deg`,
              "--avoid-scale": String(avoid?.scale ?? 1),
            } as CSSProperties;
            return (
              <button
                key={sheet.id}
                ref={(el) => {
                  if (el) cardRefs.current.set(sheet.id, el);
                  else cardRefs.current.delete(sheet.id);
                }}
                className={`archive-id-card-button phys-id-card-btn${avoid ? " is-parted" : ""}`}
                data-sheet-id={sheet.id}
                data-card-rot={String(baseRot)}
                data-avoid-parted={avoid ? "true" : undefined}
                style={cardStyle}
                type="button"
                aria-label={`查阅${card.label}证件：${card.name}`}
                onClick={() => onOpen(sheet.id)}
              >
                <PhysicalPvcIdCard sheet={sheet} interactive={!isAvoiding} />
              </button>
            );
          })}
        </div>
      </div>
      {pageCount > 1 && (
        <footer
          className={`archive-id-bottom phys-id-bottom${isAvoiding ? " is-receded" : ""}`}
        >
          <div className="archive-id-pager">
            <button
              type="button"
              aria-label="上一页证件"
              disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}
            >
              ‹
            </button>
            <span>
              {currentPage + 1} / {pageCount}
            </span>
            <button
              type="button"
              aria-label="下一页证件"
              disabled={currentPage === pageCount - 1}
              onClick={() => setPage(currentPage + 1)}
            >
              ›
            </button>
          </div>
        </footer>
      )}
    </>
  );
}
