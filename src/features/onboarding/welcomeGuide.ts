import type { NotePatch } from "../../domain/types";

export const WELCOME_GUIDE_NOTE_TITLE = "新手入桌指南";

export const WELCOME_GUIDE_NOTE_BODY = [
  "欢迎入座 **OpenVeilBoard**！这张便签本身就可以拖拽、阅读与投骰——熟悉后可直接拖进右下角**归档盒**收纳或烧掉。",
  "",
  "### 1. 线索台面",
  "- [ ] **拖动与缩放**：按住便签自由摆放；滚轮 / 双指缩放视野",
  "- [ ] **点图钉拉红线**：点便签顶部的图钉，再点另一张便签即可拉线关联",
  "- [ ] **阅读与归档**：单击便签原地推近阅读；拖进右下角**归档盒**收纳",
  "",
  "### 2. 跑团工具",
  "- [ ] **3D 投骰**：点下方按钮试试投骰，或点顶栏 `投骰`（支持 `2d20kh1`、`4d6kh3`、`1d100`）",
  "- [ ] **事件钟 / 封条**：编辑便签时可挂载进度钟（可投影到台面）与保密封条",
  "- [ ] **白幕地图**：按 `G` 可用两点快速对齐地图网格",
  "",
  "### 3. 台面剧场 & 外观",
  "- [ ] **小剧场**：点顶栏 `剧场` 拉幕放映，进 `导演台` 拖入卡司 / 道具 / 剪纸白边背景",
  "- [ ] **外观与光影**：点顶栏 `外观` 混搭台面材质、幕布织物与实时主光",
  "",
  "> 随时可点右上角 **「关于 → 使用指南」** 查看完整速查与快捷键。",
].join("\n");

export function createWelcomeGuideNoteDraft(
  position?: { x: number; y: number },
): NotePatch {
  return {
    title: WELCOME_GUIDE_NOTE_TITLE,
    body: WELCOME_GUIDE_NOTE_BODY,
    cardStyle: "dossier",
    color: "yellow",
    pinColor: "blue",
    rotation: -1.5,
    ...(position ? { x: position.x, y: position.y } : {}),
    capabilities: [
      {
        id: `guide-dice-${Date.now().toString(36)}`,
        type: "dice_action",
        enabled: true,
        data: {
          notation: "1d100",
          label: "试试投骰",
          last: null,
        },
      },
    ],
  };
}

export interface UserGuideItem {
  action: string;
  detail: string;
}

export interface UserGuideSection {
  id: string;
  title: string;
  kicker: string;
  items: readonly UserGuideItem[];
}

export const USER_GUIDE_SECTIONS: readonly UserGuideSection[] = [
  {
    id: "tabletop",
    title: "线索台面",
    kicker: "BOARD",
    items: [
      {
        action: "建签与编辑",
        detail: "点击顶栏「＋ 便签」新建纸卡，支持拍立得、便签、档案与紧急件四种纸张形态。",
      },
      {
        action: "点图钉拉红线",
        detail: "点击便签顶部图钉再点目标便签即可拉起物理连线，点击线体可改关系标签与线材。",
      },
      {
        action: "阅读与收纳",
        detail: "单击便签原地推近阅读；把便签拖向右下角归档盒即可归档，点归档盒可随时取回。",
      },
    ],
  },
  {
    id: "trpg",
    title: "跑团工具",
    kicker: "TRPG",
    items: [
      {
        action: "3D 物理投骰",
        detail: "支持 d4–d100 与 dF，以及取高低公式（如 2d20kh1、4d6kh3）；投完可拍立得定格成签。",
      },
      {
        action: "事件钟与封条",
        detail: "在便签检视器中添加进度钟（卡片上直接 +/- 推进并投影台面）或仅 GM/指定人可见的保密封条。",
      },
      {
        action: "白幕战术地图",
        detail: "上传地图后按 G 键，在原网格横线上点选两点即可快速对齐网格。",
      },
    ],
  },
  {
    id: "theater",
    title: "台面小剧场",
    kicker: "THEATER",
    items: [
      {
        action: "拉幕与导演台",
        detail: "点击顶栏「剧场」直接在当前台面拉幕放映；展开「导演台」即可自由编排多幕分镜。",
      },
      {
        action: "拖放与剪纸白边",
        detail: "左侧「卡司 / 道具 / 背景」导入图片自动烘焙为剪纸白边，可直接拖进舞台任意位置或时间线。",
      },
      {
        action: "时间线与团录导入",
        detail: "拖拽时间线色条左右两端即可裁剪出场起止拍；支持粘贴跑团记录自动成剧或导出 .veilplay.zip。",
      },
    ],
  },
  {
    id: "shortcuts",
    title: "外观与快捷键",
    kicker: "KEYS",
    items: [
      {
        action: "外观与光影",
        detail: "点右上角「外观」可自由混搭外框/内槽材质、切换剧场丝绒幕布，并拖动罗盘调节实时主光与树影。",
      },
      {
        action: "Ctrl / ⌘ + K",
        detail: "全局快速检索台面与归档盒中的线索便签。",
      },
      {
        action: "← / → / Space / Esc",
        detail: "剧场放映中切换上一拍 / 下一拍 / 自动放映，Esc 关闭当前弹窗或落幕回台面。",
      },
    ],
  },
] as const;

const WELCOME_SEEDED_PREFIX = "veilboard:welcome-seeded:";

export function hasSeededWelcomeGuide(campaignId: string): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(`${WELCOME_SEEDED_PREFIX}${campaignId}`) === "1";
  } catch {
    return true;
  }
}

export function markWelcomeGuideSeeded(campaignId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${WELCOME_SEEDED_PREFIX}${campaignId}`, "1");
  } catch {
    // ignore storage quota errors
  }
}
