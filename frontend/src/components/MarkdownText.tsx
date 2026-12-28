import { Fragment } from "react";

function renderCodeAndEmphasis(text: string) {
  const parts = text.split(/(`[^`]+`|\*[^*\n]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={i}
          className="font-mono-num rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[12.5px] font-normal text-[var(--text-primary)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2 && !part.startsWith("**")) {
      return (
        <em key={i} className="italic text-[var(--text-primary)]">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

function renderInline(text: string) {
  const tokens = text.split(/(\*\*[^*]+\*\*)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
      return (
        <strong key={i} className="font-semibold text-[var(--text-primary)]">
          {renderCodeAndEmphasis(tok.slice(2, -2))}
        </strong>
      );
    }
    return <Fragment key={i}>{renderCodeAndEmphasis(tok)}</Fragment>;
  });
}

export function MarkdownText({ content }: { content: string }) {
  const lines = content.split("\n");
  const blocks: Array<{ type: "heading" | "bullet" | "paragraph"; text: string }> = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line === ":" || line === "---") continue;
    if (/^#{1,4}\s+/.test(line)) {
      blocks.push({
        type: "heading",
        text: line.replace(/^#{1,4}\s+/, "").replace(/^\*\*|\*\*$/g, ""),
      });
    } else if (/^[-*•]\s+/.test(line)) {
      blocks.push({ type: "bullet", text: line.replace(/^[-*•]\s+/, "") });
    } else {
      blocks.push({ type: "paragraph", text: line });
    }
  }

  return (
    <div className="max-w-[65ch] space-y-2.5 text-[15px] leading-[1.62] text-[var(--text-primary)]">
      {blocks.map((b, idx) => {
        if (b.type === "heading") {
          return (
            <h3 key={idx} className="pt-1 text-[14px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              {renderInline(b.text)}
            </h3>
          );
        }
        if (b.type === "bullet") {
          return (
            <div key={idx} className="flex items-start gap-2.5 pl-0.5">
              <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-tertiary)]" />
              <span className="text-pretty">{renderInline(b.text)}</span>
            </div>
          );
        }
        return (
          <p key={idx} className="text-pretty">
            {renderInline(b.text)}
          </p>
        );
      })}
    </div>
  );
}
