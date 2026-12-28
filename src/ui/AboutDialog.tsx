import { useEffect, useState } from "react";
import type { IndentRect } from "./PaperDialog";
import { TrayOverlay } from "./TrayOverlay";

/**
 * 创作者个人资料配置：后续只需修改此处的署名、简介与交流群号即可同步更新「关于」页面。
 */
const ABOUT_CREATOR_PROFILE = {
  authorName: "DamianD1cky",
  authorRole: "独立开发者 · TRPG 跑团爱好者",
  bio: "你好，我是 DamianD1cky，也是 OpenVeilBoard 的作者。",
  qqGroup: "1132331763",
} as const;

export function AboutDialog({
  onClose,
  indentRect = null,
  exiting = false,
}: {
  onClose: () => void;
  indentRect?: IndentRect | null;
  exiting?: boolean;
}) {
  const [copied, setCopied] = useState(false);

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

  return (
    <TrayOverlay
      menu="about"
      title="关于"
      onClose={onClose}
      indentRect={indentRect}
      exiting={exiting}
    >
      <div className="about-dialog">
        <section className="about-hero">
          <div className="about-monogram" aria-hidden="true">
            <span>D</span>
          </div>
          <div className="about-identity">
            <span className="about-kicker">CREATOR · 作者档案</span>
            <h3 className="about-name">{ABOUT_CREATOR_PROFILE.authorName}</h3>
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
    </TrayOverlay>
  );
}
