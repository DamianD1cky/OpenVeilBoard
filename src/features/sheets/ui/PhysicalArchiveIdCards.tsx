import { useMemo, useState } from "react";
import { getIdCardIdentity, ID_CARD_KINDS } from "../domain/idCard";
import type { SheetEnvelope, SheetKind } from "../domain/types";
import { PhysicalPvcIdCard } from "./PhysicalPvcIdCard";

const PAGE_SIZE = 8;

export function PhysicalArchiveIdCards({
  sheets,
  loading,
  error,
  onOpen,
}: {
  sheets: SheetEnvelope[];
  loading: boolean;
  error: string;
  onOpen: (sheetId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<SheetKind | "">("");
  const [page, setPage] = useState(0);

  const filtered = useMemo(
    () =>
      sheets.filter((sheet) => {
        if (kind && sheet.kind !== kind) return false;
        const card = getIdCardIdentity(sheet);
        const cainSearch = card.cainCard
          ? `${card.cainCard.latinName} ${card.cainCard.agenda} CAT ${card.cainCard.category} ${card.cainCard.blasphemy.roman} ${card.cainCard.blasphemy.zh} ${card.cainCard.blasphemy.en}`
          : "";
        return `${card.name} ${card.serial} ${card.subtitle} ${card.intro} ${card.threatTag} ${cainSearch}`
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

  return (
    <>
      <div className="archive-id-toolbar phys-id-toolbar">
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
        <span className="archive-id-count">
          {filtered.length} 张 · 点击查阅角色卡
        </span>
      </div>
      <div className="archive-id-scroll phys-id-scroll">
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
        <div className="archive-id-grid phys-id-grid">
          {pageItems.map((sheet, index) => {
            const card = getIdCardIdentity(sheet);
            return (
              <button
                key={sheet.id}
                className="archive-id-card-button phys-id-card-btn"
                data-card-rot={index % 2 === 0 ? "-0.6" : "0.7"}
                type="button"
                aria-label={`查阅${card.label}证件：${card.name}`}
                onClick={() => onOpen(sheet.id)}
              >
                <PhysicalPvcIdCard sheet={sheet} interactive />
              </button>
            );
          })}
        </div>
      </div>
      <footer className="archive-id-bottom phys-id-bottom">
        <span>证件自动收录 · 可见范围与角色卡权限一致</span>
        {pageCount > 1 && (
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
        )}
      </footer>
    </>
  );
}
