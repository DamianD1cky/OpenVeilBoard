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
import { getPcCardStyleLabel } from "../domain/cardStyle";
import {
  DOSSIER_SYSTEM_LIST,
  flattenIssuedCards,
  getDossierSystemMeta,
  type IssuedIdCardInstance,
} from "../domain/dossier";
import { getIdCardIdentity, ID_CARD_KINDS } from "../domain/idCard";
import type {
  DossierSystemId,
  SheetEnvelope,
  SheetKind,
} from "../domain/types";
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
  sheets = [],
  cards,
  loading,
  error,
  onOpen,
  focusSheetId = null,
  avoidanceZone = null,
  avoidanceStageRect = null,
}: {
  sheets?: SheetEnvelope[];
  cards?: IssuedIdCardInstance[];
  loading: boolean;
  error: string;
  onOpen: (cardKeyOrSheetId: string) => void;
  focusSheetId?: string | null;
  avoidanceZone?: NormalizedRect | null;
  avoidanceStageRect?: IndentRect | null;
}) {
  const resolvedCards = useMemo<IssuedIdCardInstance[]>(
    () => cards ?? flattenIssuedCards(sheets, "gm"),
    [cards, sheets],
  );
  const [query, setQuery] = useState("");
  const [system, setSystem] = useState<DossierSystemId | "">("");
  const [kind, setKind] = useState<SheetKind | "">("");
  const [page, setPage] = useState(() => {
    if (!focusSheetId) return 0;
    const idx = resolvedCards.findIndex(
      (item) =>
        item.instanceKey === focusSheetId || item.sheetId === focusSheetId,
    );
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
      resolvedCards.filter((instance) => {
        if (system && instance.system !== system) return false;
        if (kind && instance.dossier.kind !== kind) return false;
        const card = getIdCardIdentity(instance.projectedSheet);
        const systemMeta = getDossierSystemMeta(instance.system);
        const cainSearch = card.cainCard
          ? `${card.cainCard.variant === "obsidian" ? "CAIN 黑卡 obsidian" : "CAIN 白卡 classic"} ${card.cainCard.latinName} ${card.cainCard.agenda} CAT ${card.cainCard.category} ${card.cainCard.blasphemy.roman} ${card.cainCard.blasphemy.zh} ${card.cainCard.blasphemy.en} ${card.cainCard.blasphemy.source}`
          : "";
        const cocSearch = card.cocCard
          ? `${card.cocCard.era === "modern" ? "CoC 7e 现代 modern" : "CoC 7e 1920s 复古"} ${card.cocCard.occupation} ${card.cocCard.latinName} ${card.cocCard.residence}`
          : "";
        const dndSearch = card.dndCard
          ? `${card.dndCard.variant === "obsidian" ? "D&D 2024 黑金 obsidian" : "D&D 2024 经典 parchment"} ${card.dndCard.derived.cls.zh} ${card.dndCard.derived.cls.en} ${card.dndCard.derived.species.zh} ${card.dndCard.derived.species.en} ${card.dndCard.derived.background.zh} ${card.dndCard.derived.background.en} ${card.dndCard.latinName}`
          : "";
        return `${card.name} ${card.serial} ${card.subtitle} ${card.intro} ${card.threatTag} ${systemMeta.label} ${getPcCardStyleLabel(instance.style)} ${cainSearch} ${cocSearch} ${dndSearch}`
          .toLowerCase()
          .includes(query.trim().toLowerCase());
      }),
    [resolvedCards, query, system, kind],
  );

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pageItems = filtered.slice(
    currentPage * PAGE_SIZE,
    (currentPage + 1) * PAGE_SIZE,
  );
  const pageIdsKey = pageItems.map((item) => item.instanceKey).join(",");

  useEffect(() => {
    if (!focusSheetId || focusSheetId === lastFocusedIdRef.current) return;
    lastFocusedIdRef.current = focusSheetId;
    const idx = filtered.findIndex(
      (item) =>
        item.instanceKey === focusSheetId || item.sheetId === focusSheetId,
    );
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
      for (const item of pageItems) {
        const el = cardRefs.current.get(item.instanceKey);
        if (!el) continue;
        const cardW = el.offsetWidth;
        const cardH = el.offsetHeight;
        if (cardW <= 0 || cardH <= 0) continue;
        const restCenterX = gridRect.left + el.offsetLeft + cardW * 0.5;
        const restCenterY = gridRect.top + el.offsetTop + cardH * 0.5;
        inputs.push({
          id: item.instanceKey,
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
          aria-label="所属体系"
          value={system}
          onChange={(event) => {
            setSystem(event.target.value as DossierSystemId | "");
            setPage(0);
          }}
        >
          <option value="">全部体系</option>
          {DOSSIER_SYSTEM_LIST.map((item) => (
            <option key={item.id} value={item.id}>
              {item.shortLabel}
            </option>
          ))}
        </select>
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
              {resolvedCards.length ? "没有匹配的证件" : "还没有已签发的实体证件"}
            </strong>
            <p>
              {resolvedCards.length
                ? "试试其他姓名、体系或证件类型。"
                : "先在主台面「档案」中新建角色档案，或点击右上角「+ 签发证件」从已有档案制证。"}
            </p>
          </div>
        )}
        <div
          ref={gridRef}
          className={`archive-id-grid phys-id-grid${isAvoiding ? " is-avoiding" : ""}`}
        >
          {pageItems.map((instance, index) => {
            const card = getIdCardIdentity(instance.projectedSheet);
            const baseRot = index % 2 === 0 ? -0.6 : 0.7;
            const avoid = avoidOffsets[instance.instanceKey];
            const cardStyle = {
              "--card-base-rot": `${baseRot}deg`,
              "--avoid-x": `${avoid?.dxPx ?? 0}px`,
              "--avoid-y": `${avoid?.dyPx ?? 0}px`,
              "--avoid-rot": `${avoid?.yawDeg ?? 0}deg`,
              "--avoid-scale": String(avoid?.scale ?? 1),
            } as CSSProperties;
            const openTarget = cards ? instance.instanceKey : instance.sheetId;
            return (
              <button
                key={instance.instanceKey}
                ref={(el) => {
                  if (el) cardRefs.current.set(instance.instanceKey, el);
                  else cardRefs.current.delete(instance.instanceKey);
                }}
                className={`archive-id-card-button phys-id-card-btn${avoid ? " is-parted" : ""}`}
                data-sheet-id={instance.sheetId}
                data-card-id={instance.cardId}
                data-card-style={instance.style}
                data-card-rot={String(baseRot)}
                data-avoid-parted={avoid ? "true" : undefined}
                style={cardStyle}
                type="button"
                aria-label={`查阅${card.label}证件：${card.name}（${getPcCardStyleLabel(instance.style)}）`}
                onClick={() => onOpen(openTarget)}
              >
                <PhysicalPvcIdCard
                  sheet={instance.projectedSheet}
                  interactive={!isAvoiding}
                />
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
