import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getIdCardIdentity, ID_CARD_KINDS } from "../domain/idCard";
import type { SheetEnvelope, SheetKind } from "../domain/types";
import { PvcIdCard } from "./PvcIdCard";

const PAGE_SIZE = 8;

export function ArchiveIdCards({
  sheets,
  loading,
  error,
  onOpen,
  focusSheetId = null,
  terminal = false,
  leadingAction = null,
  trailingAction = null,
}: {
  sheets: SheetEnvelope[];
  loading: boolean;
  error: string;
  onOpen: (sheetId: string) => void;
  focusSheetId?: string | null;
  terminal?: boolean;
  leadingAction?: ReactNode;
  trailingAction?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<SheetKind | "">("");
  const [page, setPage] = useState(() => {
    if (!focusSheetId) return 0;
    const idx = sheets.findIndex((sheet) => sheet.id === focusSheetId);
    return idx >= 0 ? Math.floor(idx / PAGE_SIZE) : 0;
  });
  const lastFocusedIdRef = useRef<string | null>(focusSheetId);
  const filtered = useMemo(
    () =>
      sheets.filter((sheet) => {
        if (kind && sheet.kind !== kind) return false;
        const card = getIdCardIdentity(sheet);
        return `${card.name} ${card.serial} ${card.subtitle} ${card.intro} ${card.threatTag}`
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

  useEffect(() => {
    if (!focusSheetId || focusSheetId === lastFocusedIdRef.current) return;
    lastFocusedIdRef.current = focusSheetId;
    const idx = filtered.findIndex((sheet) => sheet.id === focusSheetId);
    if (idx >= 0) {
      setPage(Math.floor(idx / PAGE_SIZE));
    }
  }, [focusSheetId, filtered]);

  if (terminal) {
    return (
      <>
        <div className="term-archive-toolbar archive-id-toolbar--terminal">
          {leadingAction}
          <div className="term-archive-filters">
            <label className="term-archive-search">
              <span className="term-archive-prompt">FIND&gt;</span>
              <input
                aria-label="搜索证件"
                placeholder="姓名 / 编号 / 身份…"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(0);
                }}
              />
              {query && (
                <button
                  type="button"
                  className="term-archive-clear-btn"
                  aria-label="清空搜索"
                  onClick={() => {
                    setQuery("");
                    setPage(0);
                  }}
                >
                  CLR
                </button>
              )}
            </label>
            <select
              className="term-archive-select"
              aria-label="证件类型"
              value={kind}
              onChange={(event) => {
                setKind(event.target.value as SheetKind | "");
                setPage(0);
              }}
            >
              <option value="">[ ALL TYPES ]</option>
              {Object.entries(ID_CARD_KINDS).map(([value, info]) => (
                <option key={value} value={value}>
                  [{info.code}] {info.label}
                </option>
              ))}
            </select>
          </div>
          <div className="term-archive-nav-right">
            {pageCount > 1 && (
              <div className="term-archive-pager">
                <button
                  type="button"
                  aria-label="上一页证件"
                  disabled={currentPage === 0}
                  onClick={() => setPage(currentPage - 1)}
                >
                  &lt; PREV
                </button>
                <span>
                  P{currentPage + 1}/{pageCount}
                </span>
                <button
                  type="button"
                  aria-label="下一页证件"
                  disabled={currentPage === pageCount - 1}
                  onClick={() => setPage(currentPage + 1)}
                >
                  NEXT &gt;
                </button>
              </div>
            )}
            {trailingAction}
          </div>
        </div>

        <div className="term-archive-body archive-id-scroll archive-id-scroll--terminal">
          {loading && (
            <p role="status" className="term-id-status">
              [IO] 正在读取 PERSONNEL.DB 档案索引…
            </p>
          )}
          {error && (
            <p role="alert" className="term-archive-error">
              [ERR] {error}
            </p>
          )}
          {!loading && !error && !filtered.length && (
            <div className="term-archive-empty archive-id-empty">
              <div className="term-archive-empty-box">
                {sheets.length ? "[ NO MATCH ]" : "[ DB EMPTY ]"}
              </div>
              <strong>
                {sheets.length ? "没有匹配的证件" : "还没有可查看的证件"}
              </strong>
              <span>
                {sheets.length
                  ? "清空检索词或切换类型筛选，或按 ESC 返回上一层"
                  : "GM 点击右上角 [ + NEW ] 创建角色卡或档案后会自动收录"}
              </span>
            </div>
          )}
          {filtered.length > 0 && (
            <div className="archive-id-grid archive-id-grid--terminal">
              {pageItems.map((sheet) => {
                const card = getIdCardIdentity(sheet);
                return (
                  <button
                    key={sheet.id}
                    className="archive-id-card-button archive-id-card-button--terminal"
                    type="button"
                    aria-label={`查阅${card.label}证件：${card.name}`}
                    onClick={() => onOpen(sheet.id)}
                  >
                    <PvcIdCard sheet={sheet} terminal />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <footer className="term-archive-footer archive-id-bottom--terminal">
          <span>
            SHOWN {pageItems.length}/{filtered.length} · TOTAL {sheets.length} · CLEARANCE SYNCED
          </span>
          <span>CLICK=OPEN RECORD · ESC=BACK</span>
        </footer>
      </>
    );
  }

  return (
    <>
      <div className="archive-id-toolbar">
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
      <div className="archive-id-scroll">
        {loading && <p role="status">正在读取证件档案…</p>}
        {error && <p role="alert">{error}</p>}
        {!loading && !error && !filtered.length && (
          <div className="archive-id-empty">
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
        <div className="archive-id-grid">
          {pageItems.map((sheet, index) => (
            <button
              key={sheet.id}
              className="archive-id-card-button"
              data-card-rot={index % 2 === 0 ? "-0.6" : "0.7"}
              type="button"
              aria-label={`查阅${getIdCardIdentity(sheet).label}证件：${getIdCardIdentity(sheet).name}`}
              onClick={() => onOpen(sheet.id)}
            >
              <PvcIdCard sheet={sheet} />
            </button>
          ))}
        </div>
      </div>
      {pageCount > 1 && (
        <footer className="archive-id-bottom">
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
