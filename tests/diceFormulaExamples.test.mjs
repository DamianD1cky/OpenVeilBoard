import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { DICE_FORMULA_EXAMPLES } from "../src/features/dice/formulaExamples.ts";

let server;
let DiceFormulaExamples;
let DiceActionPanel;

before(async () => {
  server = await createServer({
    configFile: false,
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  ({ DiceFormulaExamples } = await server.ssrLoadModule(
    "/src/ui/DiceFormulaExamples.tsx",
  ));
  ({ DiceActionPanel } = await server.ssrLoadModule(
    "/src/ui/capabilities/DiceActionPanel.tsx",
  ));
});

after(async () => {
  await server?.close();
});

test("formula picker explains selection and marks the selected example", () => {
  const html = renderToStaticMarkup(
    createElement(DiceFormulaExamples, {
      notation: "2d20kl1",
      onSelect() {},
    }),
  );
  assert.match(html, /取高 \/ 取低 · 跑团公式示例/);
  assert.match(html, /保留多颗时求和/);
  assert.match(html, /被舍弃，不计入总和/);
  assert.equal((html.match(/aria-pressed="true"/g) ?? []).length, 1);
  assert.match(html, /aria-pressed="true"><code>2d20kl1<\/code>/);
  for (const example of DICE_FORMULA_EXAMPLES) {
    assert.ok(html.includes(`<code>${example.notation}</code>`));
    assert.ok(html.includes(example.label));
  }
  assert.equal(
    (html.match(/type="button"/g) ?? []).length,
    DICE_FORMULA_EXAMPLES.length,
  );
});

test("note dice actions offer the same examples without changing the saved formula", () => {
  const html = renderToStaticMarkup(
    createElement(DiceActionPanel, {
      data: { notation: "4d6kh3", label: "属性生成" },
      readonly: false,
      onChange() {},
    }),
  );
  assert.match(html, /dice-formula-examples/);
  assert.match(html, /value="4d6kh3"/);
  assert.match(html, /value="属性生成"/);
});

test("readonly note dice actions do not expose formula-changing controls", () => {
  const html = renderToStaticMarkup(
    createElement(DiceActionPanel, {
      data: { notation: "2d20kl1" },
      readonly: true,
      onChange() {},
    }),
  );
  assert.doesNotMatch(html, /dice-formula-examples|<button/);
  assert.match(html, /readOnly=""/);
});
