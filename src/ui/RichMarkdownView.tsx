import type { ReactNode } from "react";

export function renderInlineMarkdown(
  text: string,
  keyPrefix: string,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  let index = 0;
  let plain = "";
  let token = 0;
  const flush = () => {
    if (plain) {
      nodes.push(plain);
      plain = "";
    }
  };
  const rules = [
    { open: "`", close: "`", tag: "code", recurse: false },
    { open: "==", close: "==", tag: "mark", recurse: true },
    { open: "~~", close: "~~", tag: "del", recurse: true },
    { open: "**", close: "**", tag: "strong", recurse: true },
    { open: "*", close: "*", tag: "em", recurse: true },
  ] as const;

  while (index < text.length) {
    let matched = false;
    for (const rule of rules) {
      if (!text.startsWith(rule.open, index)) continue;
      if (rule.open === "*" && text.startsWith("**", index)) continue;
      const start = index + rule.open.length;
      const end = text.indexOf(rule.close, start);
      if (end > start) {
        flush();
        const inner = text.slice(start, end);
        const key = `${keyPrefix}-${token++}`;
        const children = rule.recurse
          ? renderInlineMarkdown(inner, key)
          : inner;
        if (rule.tag === "code") nodes.push(<code key={key}>{children}</code>);
        else if (rule.tag === "mark")
          nodes.push(<mark key={key}>{children}</mark>);
        else if (rule.tag === "del")
          nodes.push(<del key={key}>{children}</del>);
        else if (rule.tag === "strong")
          nodes.push(<strong key={key}>{children}</strong>);
        else nodes.push(<em key={key}>{children}</em>);
        index = end + rule.close.length;
        matched = true;
        break;
      }
    }
    if (!matched) {
      plain += text[index];
      index += 1;
    }
  }
  flush();
  return nodes;
}

export function RichMarkdownView({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const rawLines = String(text ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n");
  const blocks: ReactNode[] = [];

  rawLines.forEach((raw, idx) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      if (idx > 0 && rawLines[idx - 1].trim()) {
        blocks.push(<div key={`sp-${idx}`} className="reader-md-spacer" />);
      }
      return;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${idx}`} className="reader-md-hr" />);
      return;
    }
    const hMatch = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    if (hMatch) {
      const level = hMatch[1].length;
      blocks.push(
        <p key={`h-${idx}`} className={`reader-md-heading level-${level}`}>
          {renderInlineMarkdown(hMatch[2], `h-${idx}`)}
        </p>,
      );
      return;
    }
    const taskMatch = /^[-*+]\s+\[([ xX])\]\s*(.*)$/.exec(trimmed);
    if (taskMatch) {
      const checked = taskMatch[1].toLowerCase() === "x";
      blocks.push(
        <div
          key={`t-${idx}`}
          className={`reader-md-task ${checked ? "checked" : ""}`}
        >
          <input type="checkbox" checked={checked} readOnly tabIndex={-1} />
          <span>{renderInlineMarkdown(taskMatch[2], `t-${idx}`)}</span>
        </div>,
      );
      return;
    }
    const quoteMatch = /^>\s*(.*)$/.exec(trimmed);
    if (quoteMatch) {
      blocks.push(
        <blockquote key={`q-${idx}`} className="reader-md-quote">
          {renderInlineMarkdown(quoteMatch[1], `q-${idx}`)}
        </blockquote>,
      );
      return;
    }
    const bulletMatch = /^[-*+]\s+(.*)$/.exec(trimmed);
    if (bulletMatch) {
      blocks.push(
        <p key={`b-${idx}`} className="reader-md-list">
          <span className="reader-md-bullet" aria-hidden="true">
            •
          </span>
          <span>{renderInlineMarkdown(bulletMatch[1], `b-${idx}`)}</span>
        </p>,
      );
      return;
    }
    const orderedMatch = /^(\d+\.)\s+(.*)$/.exec(trimmed);
    if (orderedMatch) {
      blocks.push(
        <p key={`o-${idx}`} className="reader-md-list">
          <span className="reader-md-bullet">{orderedMatch[1]}</span>
          <span>{renderInlineMarkdown(orderedMatch[2], `o-${idx}`)}</span>
        </p>,
      );
      return;
    }
    blocks.push(
      <p key={`p-${idx}`} className="reader-md-p">
        {renderInlineMarkdown(raw, `p-${idx}`)}
      </p>,
    );
  });

  return (
    <div className={className ? `phys-dossier-md ${className}` : "phys-dossier-md"}>
      {blocks}
    </div>
  );
}
