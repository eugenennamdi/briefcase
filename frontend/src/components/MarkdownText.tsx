import { Fragment } from "react";

function renderCodeAndEmphasis(text: string) {
  const parts = text.split(/(`[^`]+`|\*[^*\n]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={i}
          className="font-mono-num break-words rounded-[5px] bg-[var(--bg-subtle)] px-[5px] py-[1px] text-[13.5px] font-normal text-[var(--text-primary)]"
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

type Block =
  | { type: "heading"; text: string }
  | { type: "bullet"; text: string }
  | { type: "numbered"; num: string; text: string }
  | { type: "paragraph"; text: string };

export function MarkdownText({ content }: { content: string }) {
  const lines = content.split("\n");
  const blocks: Block[] = [];
  let sawBlank = true;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line === ":" || line === "---") {
      sawBlank = true;
      continue;
    }
    if (/^#{1,4}\s+/.test(line)) {
      blocks.push({
        type: "heading",
        text: line.replace(/^#{1,4}\s+/, "").replace(/^\*\*|\*\*$/g, ""),
      });
    } else if (/^[-*•]\s+/.test(line)) {
      blocks.push({ type: "bullet", text: line.replace(/^[-*•]\s+/, "") });
    } else if (/^\d+\.\s+/.test(line)) {
      const m = line.match(/^(\d+)\.\s+(.+)$/);
      if (m) blocks.push({ type: "numbered", num: m[1], text: m[2] });
    } else if (!sawBlank && blocks.length > 0 && blocks[blocks.length - 1].type !== "heading") {
      // Soft line break inside an existing bullet/numbered/paragraph block
      const prev = blocks[blocks.length - 1];
      const sep = prev.text.endsWith("(") || prev.text.endsWith("/") ? "" : " ";
      prev.text = `${prev.text}${sep}${line}`;
    } else {
      blocks.push({ type: "paragraph", text: line });
    }
    sawBlank = false;
  }

  return (
    <div className="space-y-3 text-[15px] leading-[1.65] text-[var(--text-primary)]">
      {blocks.map((b, idx) => {
        if (b.type === "heading") {
          return (
            <h3
              key={idx}
              className="pt-1.5 text-[14.5px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]"
            >
              {renderInline(b.text)}
            </h3>
          );
        }
        if (b.type === "bullet") {
          return (
            <div key={idx} className="flex items-start gap-2.5 pl-0.5">
              <span className="mt-[10px] h-[5px] w-[5px] shrink-0 rounded-full bg-[var(--text-tertiary)]" />
              <span className="text-pretty flex-1">{renderInline(b.text)}</span>
            </div>
          );
        }
        if (b.type === "numbered") {
          return (
            <div key={idx} className="flex items-start gap-2.5 pl-0.5">
              <span className="font-mono-num mt-[2px] w-4 shrink-0 text-[13px] font-medium text-[var(--text-tertiary)]">
                {b.num}.
              </span>
              <span className="text-pretty flex-1">{renderInline(b.text)}</span>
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
