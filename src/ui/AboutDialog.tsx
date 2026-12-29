import { useEffect, useState } from "react";
import type { IndentRect } from "./PaperDialog";
import { TrayOverlay } from "./TrayOverlay";
import { USER_GUIDE_SECTIONS } from "../features/onboarding/welcomeGuide";

/**
 * 创作者个人资料配置：后续只需修改此处的署名、简介与交流群号即可同步更新「关于」页面。
 */
const ABOUT_CREATOR_PROFILE = {
  authorName: "DamianD1cky",
  authorRole: "独立开发者 · TRPG 跑团爱好者",
  bio: "你好，我是 DamianD1cky，也是 OpenVeilBoard 的作者。",
  qqGroup: "1132331763",
} as const;

export type AboutDialogTab = "guide" | "about";

export function AboutDialog({
  onClose,
  onSpawnGuideNote,
  initialTab = "guide",
  indentRect = null,
  exiting = false,
}: {
  onClose: () => void;
  onSpawnGuideNote?: () => void | Promise<void>;
  initialTab?: AboutDialogTab;
  indentRect?: IndentRect | null;
  exiting?: boolean;
}) {
  const [tab, setTab] = useState<AboutDialogTab>(initialTab);
  const [copied, setCopied] = useState(false);
  const [spawning, setSpawning] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const handleCopyQqGroup = async () => {
    try {
      await navigator.clipboard.writeText(ABOUT_CREATOR_PROFILE.qqGroup);
      setCopied(true);
    } catch {
      // Fallback: ignore if clipboard is unavailable
    }
  };

  const handleSpawnNote = async () => {
    if (!onSpawnGuideNote || spawning) return;
    setSpawning(true);
    try {
      await onSpawnGuideNote();
    } finally {
      setSpawning(false);
    }
  };

  const headerTabs = (
    <div className="tray-tabs" role="tablist" aria-label="使用指南与关于">
      <button
        type="button"
        role="tab"
        aria-selected={tab === "guide"}
        className={`tray-tab ${tab === "guide" ? "active" : ""}`}
        onClick={() => setTab("guide")}
      >
        使用指南
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={tab === "about"}
        className={`tray-tab ${tab === "about" ? "active" : ""}`}
        onClick={() => setTab("about")}
      >
        关于
      </button>
    </div>
  );

  return (
    <TrayOverlay
      menu="about"
      title={tab === "guide" ? "使用指南" : "关于"}
      headerContent={headerTabs}
      onClose={onClose}
      indentRect={indentRect}
      exiting={exiting}
    >
      {tab === "guide" ? (
        <div className="about-dialog about-guide-panel">
          <p className="about-guide-lead">
            新房间与试玩台面会自动摆放一张实体<strong>《新手入桌指南》</strong>便签，可直接拖拽、阅读与试投；以下是完整速查：
          </p>

          <div className="about-guide-sections">
            {USER_GUIDE_SECTIONS.map((section) => (
              <section
                key={section.id}
                className="about-guide-card"
                aria-label={section.title}
              >
                <div className="about-guide-card-head">
                  <span className="about-kicker">{section.kicker}</span>
                  <h4 className="about-guide-card-title">{section.title}</h4>
                </div>
                <dl className="about-guide-list">
                  {section.items.map((item) => (
                    <div key={item.action} className="about-guide-row">
                      <dt>{item.action}</dt>
                      <dd>{item.detail}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>

          <footer className="about-footer">
            {onSpawnGuideNote ? (
              <button
                type="button"
                className="about-copy-btn"
                disabled={spawning}
                onClick={() => void handleSpawnNote()}
              >
                {spawning ? "正在放置…" : "在台面放一张指南便签"}
              </button>
            ) : (
              <span>随时可通过右上角重新打开本指南</span>
            )}
            <button
              type="button"
              className="about-link-inline"
              onClick={() => setTab("about")}
            >
              关于作者与 QQ 反馈群 →
            </button>
          </footer>
        </div>
      ) : (
        <div className="about-dialog">
          <section className="about-hero">
            <div className="about-monogram" aria-hidden="true">
              <span>D</span>
            </div>
            <div className="about-identity">
              <span className="about-kicker">CREATOR · 作者档案</span>
              <h3 className="about-name">
                {ABOUT_CREATOR_PROFILE.authorName}
              </h3>
              <p className="about-role">{ABOUT_CREATOR_PROFILE.authorRole}</p>
            </div>
          </section>

          <section className="about-section" aria-label="个人简介">
            <h4 className="about-section-title">关于我</h4>
            <div className="about-bio">
              <p>{ABOUT_CREATOR_PROFILE.bio}</p>
            </div>
          </section>

          <section className="about-section" aria-label="反馈交流群">
            <h4 className="about-section-title">反馈交流</h4>
            <div className="about-qq-row">
              <div className="about-qq-info">
                <span className="about-qq-label">QQ 反馈群</span>
                <strong className="about-qq-number">
                  {ABOUT_CREATOR_PROFILE.qqGroup}
                </strong>
              </div>
              <button
                type="button"
                className="about-copy-btn"
                onClick={() => void handleCopyQqGroup()}
              >
                {copied ? "已复制" : "复制群号"}
              </button>
            </div>
          </section>

          <footer className="about-footer">
            <span>© 2026 {ABOUT_CREATOR_PROFILE.authorName}</span>
            <span>感谢每一位在这张台面上开启故事的朋友</span>
          </footer>
        </div>
      )}
    </TrayOverlay>
  );
}
