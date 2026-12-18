import { useState } from "react";
import {
  registerSheetPluginView,
  type SheetPluginViewProps,
  type SheetRulePlugin,
} from "../domain/pluginRegistry";
import type { GenericAttributeItem, ModulePatchOp } from "../domain/types";
import {
  GENERIC_MODULE_KEY,
  composeGenericRoll,
  genericPluginCore,
  validateAttributeFormula,
} from "./genericPluginCore";
import { usePhysicalSheetMode } from "../ui/physicalSheetContext";

function sortAttributes(
  items: Record<string, GenericAttributeItem>,
): GenericAttributeItem[] {
  return Object.values(items).sort(
    (left, right) =>
      left.sortOrder - right.sortOrder || left.id.localeCompare(right.id),
  );
}

function applySecretOps(
  rawModules: Record<string, unknown>,
  ops: ModulePatchOp[],
): Record<string, unknown> {
  const currentMod =
    rawModules[GENERIC_MODULE_KEY] &&
    typeof rawModules[GENERIC_MODULE_KEY] === "object" &&
    !Array.isArray(rawModules[GENERIC_MODULE_KEY])
      ? (rawModules[GENERIC_MODULE_KEY] as Record<string, unknown>)
      : {};
  const currentItems =
    currentMod.items &&
    typeof currentMod.items === "object" &&
    !Array.isArray(currentMod.items)
      ? { ...(currentMod.items as Record<string, Record<string, unknown>>) }
      : {};
  for (const op of ops) {
    const existing = currentItems[op.itemId];
    if (op.op === "upsert_item") {
      const prevV = typeof existing?.v === "number" ? existing.v : 0;
      currentItems[op.itemId] = {
        ...(existing ?? {}),
        ...op.fields,
        v: prevV + 1,
      };
    } else if (op.op === "remove_item") {
      delete currentItems[op.itemId];
    } else if (op.op === "delta_value" && existing) {
      const prevVal = typeof existing.value === "number" ? existing.value : 0;
      const prevV = typeof existing.v === "number" ? existing.v : 0;
      currentItems[op.itemId] = {
        ...existing,
        value: prevVal + op.delta,
        v: prevV + 1,
      };
    }
  }
  return {
    ...rawModules,
    [GENERIC_MODULE_KEY]: {
      ...currentMod,
      items: currentItems,
    },
  };
}

function GenericAttributesCompactView({
  sheet,
  normalized,
  canEdit,
  isSecretMode = false,
  onPatchModule,
  onSaveSecretModules,
  onRoll,
}: SheetPluginViewProps) {
  const [rollError, setRollError] = useState("");
  const isQuarantined = normalized.quarantinedModules.includes(GENERIC_MODULE_KEY);
  const effectiveEditable = canEdit && !isQuarantined;
  const items = sortAttributes(normalized.modules.generic_attributes.items);

  function emitOps(ops: ModulePatchOp[]) {
    if (!effectiveEditable) return;
    if (isSecretMode && onSaveSecretModules) {
      const secretModules =
        (sheet.secretOverlay?.secretModules as Record<string, unknown> | undefined) ??
        {};
      void onSaveSecretModules(applySecretOps(secretModules, ops));
      return;
    }
    void onPatchModule(GENERIC_MODULE_KEY, ops);
  }

  function triggerRoll(item: GenericAttributeItem) {
    try {
      setRollError("");
      const virtualSheet = isSecretMode
        ? { ...sheet, modules: normalized.modules }
        : sheet;
      onRoll(composeGenericRoll(virtualSheet, { itemId: item.id }));
    } catch (cause) {
      setRollError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  return (
    <div className="sheet-attr-list sheet-attr-list--compact">
      {isQuarantined && (
        <div className="sheet-banner sheet-banner--warn" role="status">
          属性数据格式受保护（只读模式），原始数据未改动。
        </div>
      )}
      {rollError && (
        <div className="sheet-banner sheet-banner--error" role="alert">
          {rollError}
        </div>
      )}
      {!items.length && (
        <div className="sheet-empty-hint">暂无属性项</div>
      )}
      {items.map((item) => (
        <div key={item.id} className="sheet-attr-row sheet-attr-row--compact">
          <span className="sheet-attr-name" title={item.name}>
            {item.name}
          </span>
          <div className="sheet-attr-stepper">
            {effectiveEditable && (
              <button
                type="button"
                className="sheet-step-btn"
                aria-label={`减少 ${item.name}`}
                onClick={() =>
                  emitOps([{ op: "delta_value", itemId: item.id, delta: -1 }])
                }
              >
                -
              </button>
            )}
            <span className="sheet-attr-val">
              {item.value}
              {typeof item.max === "number" ? `/${item.max}` : ""}
            </span>
            {effectiveEditable && (
              <button
                type="button"
                className="sheet-step-btn"
                aria-label={`增加 ${item.name}`}
                onClick={() =>
                  emitOps([{ op: "delta_value", itemId: item.id, delta: 1 }])
                }
              >
                +
              </button>
            )}
          </div>
          <button
            type="button"
            className="sheet-roll-btn"
            onClick={() => triggerRoll(item)}
            title={item.diceFormula || (item.value >= 0 ? `2d6+${item.value}` : `2d6${item.value}`)}
          >
            投骰
          </button>
        </div>
      ))}
    </div>
  );
}

function GenericAttributesFullView({
  sheet,
  normalized,
  canEdit,
  isSecretMode = false,
  onPatchModule,
  onSaveSecretModules,
  onRoll,
}: SheetPluginViewProps) {
  const [newName, setNewName] = useState("");
  const [newValue, setNewValue] = useState("0");
  const [newFormula, setNewFormula] = useState("");
  const [formError, setFormError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editMax, setEditMax] = useState("");
  const [editFormula, setEditFormula] = useState("");
  const isPhysical = usePhysicalSheetMode();

  const isQuarantined = normalized.quarantinedModules.includes(GENERIC_MODULE_KEY);
  const effectiveEditable = canEdit && !isQuarantined;
  const items = sortAttributes(normalized.modules.generic_attributes.items);

  function emitOps(ops: ModulePatchOp[]) {
    if (!effectiveEditable) return;
    if (isSecretMode && onSaveSecretModules) {
      const secretModules =
        (sheet.secretOverlay?.secretModules as Record<string, unknown> | undefined) ??
        {};
      void onSaveSecretModules(applySecretOps(secretModules, ops));
      return;
    }
    void onPatchModule(GENERIC_MODULE_KEY, ops);
  }

  function handleAdd() {
    const trimmedName = newName.trim();
    if (!trimmedName) {
      setFormError("请输入属性名称。");
      return;
    }
    if (items.length >= 24) {
      setFormError("单张角色卡最多支持 24 条属性。");
      return;
    }
    const numericVal = Number(newValue);
    if (!Number.isFinite(numericVal)) {
      setFormError("属性值必须是有效数字。");
      return;
    }
    let validatedFormula = "";
    try {
      validatedFormula = validateAttributeFormula(newFormula);
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause));
      return;
    }
    setFormError("");
    const itemId = `attr_${crypto.randomUUID().slice(0, 8)}`;
    const nextOrder =
      items.length > 0 ? Math.max(...items.map((item) => item.sortOrder)) + 1 : 0;
    emitOps([
      {
        op: "upsert_item",
        itemId,
        fields: {
          id: itemId,
          name: trimmedName,
          value: numericVal,
          sortOrder: nextOrder,
          ...(validatedFormula ? { diceFormula: validatedFormula } : {}),
        },
        expectedItemVersion: null,
      },
    ]);
    setNewName("");
    setNewValue("0");
    setNewFormula("");
  }

  function startEdit(item: GenericAttributeItem) {
    setEditingId(item.id);
    setEditName(item.name);
    setEditMax(typeof item.max === "number" ? String(item.max) : "");
    setEditFormula(item.diceFormula ?? "");
    setFormError("");
  }

  function saveEdit(item: GenericAttributeItem) {
    const trimmedName = editName.trim();
    if (!trimmedName) {
      setFormError("属性名称不能为空。");
      return;
    }
    let parsedMax: number | undefined;
    if (editMax.trim() !== "") {
      const num = Number(editMax);
      if (!Number.isFinite(num)) {
        setFormError("上限必须是数字。");
        return;
      }
      parsedMax = num;
    }
    let validatedFormula = "";
    try {
      validatedFormula = validateAttributeFormula(editFormula);
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause));
      return;
    }
    setFormError("");
    const fields: Record<string, unknown> = {
      id: item.id,
      name: trimmedName,
      value: item.value,
      sortOrder: item.sortOrder,
      max: parsedMax ?? null,
      diceFormula: validatedFormula || null,
    };
    emitOps([
      {
        op: "upsert_item",
        itemId: item.id,
        fields,
        expectedItemVersion: item.v,
      },
    ]);
    setEditingId(null);
  }

  function triggerRoll(item: GenericAttributeItem) {
    try {
      setFormError("");
      const virtualSheet = isSecretMode
        ? { ...sheet, modules: normalized.modules }
        : sheet;
      onRoll(composeGenericRoll(virtualSheet, { itemId: item.id }));
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  if (isPhysical) {
    return (
      <div
        className={`sheet-attr-list sheet-attr-list--full phys-ledger ${effectiveEditable ? "" : "phys-ledger--readonly"}`}
      >
        {(isQuarantined || formError) && (
          <div className="phys-ledger-banners">
            {isQuarantined && (
              <div className="sheet-banner sheet-banner--warn" role="status">
                属性数据格式受保护（只读模式），原始数据未被覆盖。
              </div>
            )}
            {formError && (
              <div className="sheet-banner sheet-banner--error" role="alert">
                {formError}
              </div>
            )}
          </div>
        )}
        <div className="phys-ledger-head" aria-hidden="true">
          <span>项目 ({items.length}/24)</span>
          <span>公式</span>
          <span className="phys-ledger-col-num">数值 / 上限</span>
          <span className="phys-ledger-col-act">掷骰</span>
        </div>
        {!items.length && (
          <div className="phys-ledger-empty">
            尚未登记属性项{effectiveEditable ? "，可在下方直接录入。" : "。"}
          </div>
        )}
        <div className="phys-ledger-grid">
        {items.map((item) => {
          const isEditing = editingId === item.id;
          const formulaText =
            item.diceFormula ||
            (item.value >= 0 ? `2d6+${item.value}` : `2d6${item.value}`);
          if (isEditing) {
            return (
              <div key={item.id} className="phys-ledger-edit-row">
                <input
                  type="text"
                  aria-label="编辑属性名"
                  value={editName}
                  maxLength={32}
                  placeholder="属性名"
                  onChange={(event) => setEditName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") saveEdit(item);
                    if (event.key === "Escape") setEditingId(null);
                  }}
                />
                <input
                  type="number"
                  aria-label="编辑属性上限"
                  value={editMax}
                  placeholder="上限(可选)"
                  onChange={(event) => setEditMax(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") saveEdit(item);
                    if (event.key === "Escape") setEditingId(null);
                  }}
                />
                <input
                  type="text"
                  aria-label="编辑掷骰公式"
                  value={editFormula}
                  placeholder="自定义公式 如 1d20+2"
                  onChange={(event) => setEditFormula(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") saveEdit(item);
                    if (event.key === "Escape") setEditingId(null);
                  }}
                />
                <div className="phys-ledger-edit-actions">
                  <button
                    type="button"
                    className="phys-ledger-save-btn"
                    onClick={() => saveEdit(item)}
                  >
                    保存
                  </button>
                  <button
                    type="button"
                    className="phys-ledger-cancel-btn"
                    onClick={() => setEditingId(null)}
                  >
                    取消
                  </button>
                </div>
              </div>
            );
          }
          return (
            <div key={item.id} className="phys-ledger-row">
              <span className="sheet-attr-name phys-ledger-name" title={item.name}>
                {item.name}
              </span>
              <span className="sheet-attr-formula phys-ledger-formula" title={formulaText}>
                {formulaText}
              </span>
              <div className="sheet-attr-stepper phys-ledger-stepper">
                {effectiveEditable && (
                  <button
                    type="button"
                    className="sheet-step-btn phys-ledger-step-btn"
                    aria-label={`减少 ${item.name}`}
                    onClick={() =>
                      emitOps([{ op: "delta_value", itemId: item.id, delta: -1 }])
                    }
                  >
                    -
                  </button>
                )}
                <span className="sheet-attr-val phys-ledger-val">
                  {item.value}
                  {typeof item.max === "number" ? `/${item.max}` : ""}
                </span>
                {effectiveEditable && (
                  <button
                    type="button"
                    className="sheet-step-btn phys-ledger-step-btn"
                    aria-label={`增加 ${item.name}`}
                    onClick={() =>
                      emitOps([{ op: "delta_value", itemId: item.id, delta: 1 }])
                    }
                  >
                    +
                  </button>
                )}
              </div>
              <div className="sheet-attr-actions phys-ledger-actions">
                <button
                  type="button"
                  className="sheet-roll-btn phys-ledger-roll-btn"
                  onClick={() => triggerRoll(item)}
                  title={formulaText}
                >
                  投骰
                </button>
                {effectiveEditable && (
                  <span className="phys-ledger-row-tools">
                    <button
                      type="button"
                      className="sheet-icon-btn phys-ledger-tool-btn"
                      onClick={() => startEdit(item)}
                      aria-label={`编辑 ${item.name}`}
                    >
                      改
                    </button>
                    <button
                      type="button"
                      className="sheet-icon-btn sheet-icon-btn--danger phys-ledger-tool-btn phys-ledger-tool-btn--danger"
                      onClick={() =>
                        emitOps([
                          {
                            op: "remove_item",
                            itemId: item.id,
                            expectedItemVersion: item.v,
                          },
                        ])
                      }
                      aria-label={`删除 ${item.name}`}
                    >
                      删
                    </button>
                  </span>
                )}
              </div>
            </div>
          );
        })}
        </div>
        {effectiveEditable && items.length < 24 && (
          <div className="phys-ledger-add-row">
            <input
              type="text"
              aria-label="新属性名"
              value={newName}
              maxLength={32}
              placeholder="新属性名"
              onChange={(event) => setNewName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") handleAdd();
              }}
            />
            <input
              type="text"
              aria-label="新属性公式"
              value={newFormula}
              placeholder="公式(默认2d6+值)"
              onChange={(event) => setNewFormula(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") handleAdd();
              }}
            />
            <input
              type="number"
              aria-label="初始属性值"
              value={newValue}
              onChange={(event) => setNewValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") handleAdd();
              }}
            />
            <button
              type="button"
              className="phys-ledger-add-btn"
              onClick={handleAdd}
            >
              添加
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="sheet-attr-list sheet-attr-list--full">
      <div className="sheet-section-head">
        <span>属性点数 ({items.length}/24)</span>
      </div>
      {isQuarantined && (
        <div className="sheet-banner sheet-banner--warn" role="status">
          属性数据格式受保护（只读模式），原始数据未被覆盖。
        </div>
      )}
      {formError && (
        <div className="sheet-banner sheet-banner--error" role="alert">
          {formError}
        </div>
      )}
      {!items.length && <div className="sheet-empty-hint">还没有属性项</div>}
      {items.map((item) => {
        const isEditing = editingId === item.id;
        return (
          <div key={item.id} className="sheet-attr-card">
            {isEditing ? (
              <div className="sheet-attr-edit">
                <input
                  type="text"
                  className="sheet-input"
                  value={editName}
                  maxLength={32}
                  placeholder="属性名"
                  onChange={(event) => setEditName(event.target.value)}
                />
                <div className="sheet-attr-edit-row">
                  <input
                    type="number"
                    className="sheet-input sheet-input--sm"
                    value={editMax}
                    placeholder="上限(可选)"
                    onChange={(event) => setEditMax(event.target.value)}
                  />
                  <input
                    type="text"
                    className="sheet-input"
                    value={editFormula}
                    placeholder="自定义公式 如 1d20+2"
                    onChange={(event) => setEditFormula(event.target.value)}
                  />
                </div>
                <div className="sheet-attr-edit-actions">
                  <button
                    type="button"
                    className="sheet-btn sheet-btn--primary"
                    onClick={() => saveEdit(item)}
                  >
                    保存
                  </button>
                  <button
                    type="button"
                    className="sheet-btn"
                    onClick={() => setEditingId(null)}
                  >
                    取消
                  </button>
                </div>
              </div>
            ) : (
              <div className="sheet-attr-row">
                <div className="sheet-attr-meta">
                  <span className="sheet-attr-name">{item.name}</span>
                  <span className="sheet-attr-formula">
                    {item.diceFormula ||
                      (item.value >= 0 ? `2d6+${item.value}` : `2d6${item.value}`)}
                  </span>
                </div>
                <div className="sheet-attr-stepper">
                  {effectiveEditable && (
                    <button
                      type="button"
                      className="sheet-step-btn"
                      aria-label={`减少 ${item.name}`}
                      onClick={() =>
                        emitOps([
                          { op: "delta_value", itemId: item.id, delta: -1 },
                        ])
                      }
                    >
                      -
                    </button>
                  )}
                  <span className="sheet-attr-val">
                    {item.value}
                    {typeof item.max === "number" ? `/${item.max}` : ""}
                  </span>
                  {effectiveEditable && (
                    <button
                      type="button"
                      className="sheet-step-btn"
                      aria-label={`增加 ${item.name}`}
                      onClick={() =>
                        emitOps([
                          { op: "delta_value", itemId: item.id, delta: 1 },
                        ])
                      }
                    >
                      +
                    </button>
                  )}
                </div>
                <div className="sheet-attr-actions">
                  <button
                    type="button"
                    className="sheet-roll-btn"
                    onClick={() => triggerRoll(item)}
                  >
                    投骰
                  </button>
                  {effectiveEditable && (
                    <>
                      <button
                        type="button"
                        className="sheet-icon-btn"
                        onClick={() => startEdit(item)}
                        aria-label={`编辑 ${item.name}`}
                      >
                        改
                      </button>
                      <button
                        type="button"
                        className="sheet-icon-btn sheet-icon-btn--danger"
                        onClick={() =>
                          emitOps([
                            {
                              op: "remove_item",
                              itemId: item.id,
                              expectedItemVersion: item.v,
                            },
                          ])
                        }
                        aria-label={`删除 ${item.name}`}
                      >
                        删
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
      {effectiveEditable && items.length < 24 && (
        <div className="sheet-attr-add">
          <input
            type="text"
            className="sheet-input"
            value={newName}
            maxLength={32}
            placeholder="新属性名"
            onChange={(event) => setNewName(event.target.value)}
          />
          <input
            type="number"
            className="sheet-input sheet-input--sm"
            value={newValue}
            onChange={(event) => setNewValue(event.target.value)}
          />
          <input
            type="text"
            className="sheet-input"
            value={newFormula}
            placeholder="公式(默认2d6+值)"
            onChange={(event) => setNewFormula(event.target.value)}
          />
          <button
            type="button"
            className="sheet-btn sheet-btn--primary"
            onClick={handleAdd}
          >
            添加
          </button>
        </div>
      )}
    </div>
  );
}

registerSheetPluginView("generic", {
  CompactView: GenericAttributesCompactView,
  FullView: GenericAttributesFullView,
});

export const genericSheetPlugin: SheetRulePlugin = {
  ...genericPluginCore,
  CompactView: GenericAttributesCompactView,
  FullView: GenericAttributesFullView,
};
