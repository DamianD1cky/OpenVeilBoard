import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { getIdCardIdentity } from "../domain/idCard";
import type { SheetEnvelope } from "../domain/types";
import {
  CainExorcistIdCard,
  type CainBurstHandle,
} from "./CainExorcistIdCard";
import { CocInvestigatorIdCard } from "./CocInvestigatorIdCard";
import { DndGuildIdCard, type DndCardTiltHandle } from "./DndGuildIdCard";
import { TabletopCardLightLayer } from "./TabletopCardLightLayer";
import { useTabletopLighting } from "./tabletopLightingContext";
import "./idCards.css";
import "./physicalSheets.css";

interface BarcodeBar {
  x: number;
  width: number;
  height: number;
}

function buildSerialBarcode(serial: string): BarcodeBar[] {
  const bars: BarcodeBar[] = [];
  let cursor = 1;
  const pushBar = (width: number, gap: number, tall = false) => {
    bars.push({ x: cursor, width, height: tall ? 18 : 15 });
    cursor += width + gap;
  };
  pushBar(1.3, 1.2, true);
  pushBar(1.3, 2, true);
  const source = serial.padEnd(8, "0");
  for (let index = 0; index < source.length; index++) {
    const code = Number.parseInt(source[index] ?? "0", 16) || 0;
    const widthA = 1 + (code & 1) * 1.1;
    const gapA = 1.2 + ((code >> 1) & 1) * 0.9;
    const widthB = 1.1 + ((code >> 2) & 1) * 1.2;
    const gapB = 1.3 + ((code >> 3) & 1) * 1;
    pushBar(widthA, gapA);
    pushBar(widthB, gapB);
  }
  pushBar(1.3, 1.2, true);
  pushBar(1.3, 0, true);
  return bars;
}

function canUseFinePointerTilt(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return false;
  }
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

export interface PhysicalPvcIdCardHandle {
  setExternalTilt: (nx: number, ny: number, active: boolean) => void;
  triggerHover: () => void;
  stopHover: () => void;
  triggerManual: () => void;
}

export const PhysicalPvcIdCard = forwardRef<
  PhysicalPvcIdCardHandle,
  {
    sheet: SheetEnvelope;
    interactive?: boolean;
    previewDraft?: boolean;
    detailTrigger?: boolean;
    managed3d?: boolean;
  }
>(function PhysicalPvcIdCard(
  {
    sheet,
    interactive = false,
    previewDraft = false,
    detailTrigger = false,
    managed3d = false,
  },
  ref,
) {
  const card = getIdCardIdentity(sheet);
  const { scene } = useTabletopLighting();
  const hitboxRef = useRef<HTMLDivElement>(null);
  const tiltBodyRef = useRef<HTMLDivElement>(null);
  const cainBurstRef = useRef<CainBurstHandle>(null);
  const dndTiltRef = useRef<DndCardTiltHandle>(null);
  const rafRef = useRef<number | null>(null);
  const pendingCoordsRef = useRef<{ nx: number; ny: number } | null>(null);
  const pointerInsideRef = useRef(false);

  const barcodeBars = useMemo(
    () => buildSerialBarcode(card.serial),
    [card.serial],
  );

  const applyOpticalVars = useCallback(
    (nx: number, ny: number, active: boolean) => {
      const body = tiltBodyRef.current;
      if (!body) return;
      if (!active) {
        body.removeAttribute("data-tilting");
        body.style.setProperty("--phys-glare-pos", "22%");
        body.style.setProperty("--phys-glare-y", "50%");
        body.style.setProperty("--phys-glare-opacity", "0");
        body.style.setProperty("--phys-foil-shift", "50%");
        body.style.setProperty("--phys-foil-hue", "0deg");
        body.style.setProperty("--phys-portrait-glare", "18%");
        body.style.setProperty("--phys-tilt-shadow-dx", "0px");
        body.style.setProperty("--phys-tilt-shadow-dy", "0px");
        cainBurstRef.current?.setTilt?.(-0.18, 0);
        dndTiltRef.current?.setTilt(-0.18, 0);
        return;
      }
      const glarePos = (50 + nx * 36 + ny * 12).toFixed(1);
      const glareY = (50 - ny * 24).toFixed(1);
      const foilShift = (50 + nx * 42 - ny * 18).toFixed(1);
      const foilHue = (nx * 24 + ny * 10).toFixed(1);
      const portraitGlare = (46 + nx * 34).toFixed(1);
      const shadowDx = (-nx * 5).toFixed(1);
      const shadowDy = (-ny * 3.5).toFixed(1);
      body.setAttribute("data-tilting", "true");
      body.style.setProperty("--phys-glare-pos", `${glarePos}%`);
      body.style.setProperty("--phys-glare-y", `${glareY}%`);
      body.style.setProperty("--phys-glare-opacity", "1");
      body.style.setProperty("--phys-foil-shift", `${foilShift}%`);
      body.style.setProperty("--phys-foil-hue", `${foilHue}deg`);
      body.style.setProperty("--phys-portrait-glare", `${portraitGlare}%`);
      body.style.setProperty("--phys-tilt-shadow-dx", `${shadowDx}px`);
      body.style.setProperty("--phys-tilt-shadow-dy", `${shadowDy}px`);
      cainBurstRef.current?.setTilt?.(nx, ny);
      dndTiltRef.current?.setTilt(nx, ny);
    },
    [],
  );

  useImperativeHandle(
    ref,
    () => ({
      setExternalTilt(nx: number, ny: number, active: boolean) {
        applyOpticalVars(nx, ny, active);
      },
      triggerHover() {
        cainBurstRef.current?.triggerHover();
      },
      stopHover() {
        cainBurstRef.current?.stopHover();
      },
      triggerManual() {
        if (card.cainCard?.variant === "classic") {
          cainBurstRef.current?.triggerManual();
        }
      },
    }),
    [applyOpticalVars, card.cainCard?.variant],
  );

  const resetTilt = () => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    pendingCoordsRef.current = null;
    pointerInsideRef.current = false;
    applyOpticalVars(0, 0, false);
    const body = tiltBodyRef.current;
    if (!body) return;
    body.style.setProperty("--phys-tilt-rx", "0deg");
    body.style.setProperty("--phys-tilt-ry", "0deg");
    body.style.setProperty("--phys-tilt-lift", "0px");
    scene?.tabletopLighting?.repaintForMs?.(360);
  };

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    resetTilt();
  }, [sheet.id]);

  const flushTilt = () => {
    rafRef.current = null;
    const coords = pendingCoordsRef.current;
    const body = tiltBodyRef.current;
    if (!coords || !body) return;
    const { nx, ny } = coords;
    const rotateX = (-ny * 3).toFixed(2);
    const rotateY = (nx * 3).toFixed(2);
    body.style.setProperty("--phys-tilt-rx", `${rotateX}deg`);
    body.style.setProperty("--phys-tilt-ry", `${rotateY}deg`);
    body.style.setProperty("--phys-tilt-lift", "-5px");
    applyOpticalVars(nx, ny, true);
    scene?.tabletopLighting?.repaintCards?.();
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!interactive) return;
    if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
    if (!canUseFinePointerTilt()) return;
    const hitbox = hitboxRef.current;
    if (!hitbox || hitbox.closest(".is-flying")) return;
    const rect = hitbox.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(
      -1,
      Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1),
    );
    const ny = Math.max(
      -1,
      Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1),
    );
    if (card.cainCard && !pointerInsideRef.current) {
      pointerInsideRef.current = true;
      cainBurstRef.current?.triggerHover();
    }
    pendingCoordsRef.current = { nx, ny };
    if (rafRef.current === null) {
      rafRef.current = window.requestAnimationFrame(flushTilt);
    }
  };

  const handlePointerEnter = (event: PointerEvent<HTMLDivElement>) => {
    if (!interactive || !card.cainCard) return;
    if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
    if (!canUseFinePointerTilt()) return;
    const hitbox = hitboxRef.current;
    if (!hitbox || hitbox.closest(".is-flying")) return;
    pointerInsideRef.current = true;
    cainBurstRef.current?.triggerHover();
    const rect = hitbox.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const nx = Math.max(
        -1,
        Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1),
      );
      const ny = Math.max(
        -1,
        Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1),
      );
      cainBurstRef.current?.setTilt?.(nx, ny);
    }
  };

  const handlePointerLeave = () => {
    resetTilt();
    cainBurstRef.current?.stopHover();
  };

  const handlePointerCancel = () => {
    resetTilt();
    cainBurstRef.current?.stopAll();
  };

  const canManualTrigger =
    interactive && detailTrigger && card.cainCard?.variant === "classic";

  const handleManualClick = () => {
    if (!canManualTrigger) return;
    cainBurstRef.current?.triggerManual();
  };

  const handleManualKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!canManualTrigger) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      cainBurstRef.current?.triggerManual();
    }
  };

  const articleNode = card.cainCard ? (
    <CainExorcistIdCard
      ref={cainBurstRef}
      sheetId={sheet.id}
      name={card.name}
      serial={card.serial}
      portraitUrl={card.portraitUrl}
      privateCard={card.privateCard}
      previewDraft={previewDraft}
      cain={card.cainCard}
    />
  ) : card.cocCard ? (
    <CocInvestigatorIdCard
      sheetId={sheet.id}
      name={card.name}
      subtitle={card.subtitle}
      serial={card.serial}
      portraitUrl={card.portraitUrl}
      privateCard={card.privateCard}
      previewDraft={previewDraft}
      coc={card.cocCard}
    />
  ) : card.dndCard ? (
    <DndGuildIdCard
      ref={dndTiltRef}
      sheetId={sheet.id}
      name={card.name}
      serial={card.serial}
      portraitUrl={card.portraitUrl}
      privateCard={card.privateCard}
      previewDraft={previewDraft}
      dnd={card.dndCard}
    />
  ) : (
    <article
      className={[
        "pvc-id-card",
        `pvc-id-card--${sheet.kind}`,
        "phys-pvc-card",
        card.privateCard ? "phys-pvc-card--classified" : "",
        previewDraft ? "phys-pvc-card--draft" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      aria-label={`${card.title}：${card.name}`}
    >
      <span className="phys-id-print-grain" aria-hidden="true" />
      <svg
        className="pvc-id-guilloche phys-id-guilloche"
        viewBox="0 0 220 220"
        fill="none"
        aria-hidden="true"
      >
        {Array.from({ length: 19 }, (_, index) => (
          <ellipse
            key={index}
            cx="110"
            cy="110"
            rx={18 + index * 4.1}
            ry={24 + index * 5}
            transform={`rotate(${index * 7.5} 110 110)`}
            stroke="currentColor"
            strokeWidth="0.65"
          />
        ))}
        <circle
          cx="110"
          cy="110"
          r="92"
          stroke="currentColor"
          strokeWidth="0.5"
          strokeDasharray="2 3"
        />
      </svg>

      <header className="pvc-id-heading phys-id-heading">
        <strong>{card.title}</strong>
        <span>VEILBOARD / IDENTITY</span>
      </header>

      <div className="pvc-id-content phys-id-content">
        <div className="pvc-id-portrait phys-id-portrait">
          {card.portraitUrl ? (
            <img
              src={card.portraitUrl}
              alt={`${card.name}的立绘`}
              draggable={false}
            />
          ) : (
            <div
              className="pvc-id-silhouette phys-id-silhouette"
              aria-label="尚未设置立绘"
            >
              <svg viewBox="0 0 80 110" fill="currentColor" aria-hidden="true">
                <circle cx="40" cy="36" r="18" />
                <path d="M8 108V91C8 55 72 55 72 91V108Z" />
              </svg>
              <span>PHOTO</span>
            </div>
          )}
          <span className="phys-id-portrait-glare" aria-hidden="true" />
        </div>

        <div className="pvc-id-fields phys-id-fields">
          <div className="pvc-id-number phys-id-number" title={sheet.id}>
            XID: <b>{card.serial}</b>
          </div>
          <h3 title={card.name}>{card.name}</h3>
          <dl>
            <div>
              <dt>身份</dt>
              <dd title={card.subtitle}>{card.subtitle || "待填写"}</dd>
            </div>
            <div>
              <dt>权限</dt>
              <dd>{card.privateCard ? "仅 GM" : "公开"}</dd>
            </div>
            {card.threatTag && (
              <div>
                <dt>标记</dt>
                <dd title={card.threatTag}>{card.threatTag}</dd>
              </div>
            )}
          </dl>
          <div className="pvc-id-attributes phys-id-attributes">
            {card.attributes.slice(0, 4).map((attribute) => (
              <div key={attribute.id}>
                <span title={attribute.name}>{attribute.name}</span>
                <b>
                  {attribute.value}
                  {attribute.max !== null ? `/${attribute.max}` : ""}
                </b>
              </div>
            ))}
            {!card.attributes.length && (
              <span className="pvc-id-unfilled">属性尚未登记</span>
            )}
          </div>
        </div>

        <div className="pvc-id-authority phys-id-authority">
          <span className="pvc-id-seal phys-id-seal" aria-hidden="true">
            登<br />记
          </span>
          <strong className="pvc-id-kind phys-id-foil-badge">
            <span className="phys-id-foil-sheen" aria-hidden="true" />
            <span className="phys-id-foil-ring" aria-hidden="true" />
            <span className="phys-id-foil-code">{card.code}</span>
          </strong>
          <span className="phys-id-kind-caption">{card.label}档案</span>
        </div>
      </div>

      <footer className="pvc-id-footer phys-id-footer">
        <span className="pvc-id-intro phys-id-intro" title={card.intro}>
          {card.intro || "通用角色档案 · 不限定规则系统"}
        </span>
        <svg
          className="pvc-id-barcode phys-id-barcode"
          viewBox="0 0 92 18"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {barcodeBars.map((bar, index) => (
            <rect
              key={index}
              x={bar.x}
              y={0}
              width={bar.width}
              height={bar.height}
              fill="currentColor"
            />
          ))}
        </svg>
      </footer>

      <span className="phys-id-scuffs" aria-hidden="true" />
      <span className="phys-id-laminate" aria-hidden="true" />
      <TabletopCardLightLayer />
    </article>
  );

  if (managed3d) {
    return (
      <div
        ref={tiltBodyRef}
        className="phys-id-tilt-body phys-id-tilt-body--managed"
      >
        {articleNode}
      </div>
    );
  }

  if (!interactive) {
    return articleNode;
  }

  return (
    <div
      ref={hitboxRef}
      className="phys-id-hitbox"
      data-detail-trigger={canManualTrigger ? "true" : undefined}
      role={canManualTrigger ? "button" : undefined}
      tabIndex={canManualTrigger ? 0 : undefined}
      aria-label={
        canManualTrigger && card.cainCard
          ? `预览 ${card.name} 的 ${card.cainCard.blasphemy.roman} ${card.cainCard.blasphemy.zh} 视窗景深活画`
          : undefined
      }
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onPointerCancel={handlePointerCancel}
      onClick={canManualTrigger ? handleManualClick : undefined}
      onKeyDown={canManualTrigger ? handleManualKeyDown : undefined}
    >
      <div ref={tiltBodyRef} className="phys-id-tilt-body">
        {articleNode}
      </div>
    </div>
  );
});
