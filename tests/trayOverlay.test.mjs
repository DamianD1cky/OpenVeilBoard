import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

let server;
let TrayOverlay;
before(async () => {
  server = await createServer({
    configFile: false,
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  ({ TrayOverlay } = await server.ssrLoadModule("/src/ui/TrayOverlay.tsx"));
});
after(async () => {
  await server?.close();
});

const render = (props = {}) =>
  renderToStaticMarkup(
    createElement(
      TrayOverlay,
      {
        menu: "dice",
        title: "投掷骰子",
        onClose() {},
        ...props,
      },
      createElement("p", null, "骰子公式"),
    ),
  );

test("普通台面投骰浮层默认保留透明印漆样式", () => {
  const html = render();
  assert.doesNotMatch(html, /over-map/);
  assert.match(html, /role="dialog" aria-label="投掷骰子"/);
});

test("白幕投骰使用独立配色且退出动画期间保持背景", () => {
  for (const exiting of [false, true]) {
    const html = render({ overMap: true, exiting });
    assert.match(html, /class="tray-overlay-stage over-map/);
    assert.match(html, /tray-overlay-panel tray-overlay-dice/);
    assert.match(
      html,
      new RegExp(`data-state="${exiting ? "exiting" : "open"}"`),
    );
    assert.match(html, /aria-label="关闭"/);
  }
});

test("白幕配色不改变浮层边界与内容，非白幕菜单可保留原样", () => {
  const html = render({
    overMap: true,
    indentRect: { left: 60, top: 50, width: 1200, height: 800, radius: 18 },
  });
  assert.match(html, /left:60px;top:50px;width:1200px;height:800px/);
  assert.match(html, /骰子公式/);
  assert.doesNotMatch(render({ menu: "search", overMap: false }), /over-map/);
});
