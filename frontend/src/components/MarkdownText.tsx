import { Fragment } from "react";

/** Lightweight zero-dependency Markdown renderer for crisp agent responses. */
function renderInline(text: string) {
  // Split on `code` and **bold** spans
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
      return (
        <code
          key={i}
          className="font-mono-tech rounded bg-[#0B0D10] px-1.5 py-0.5 text-[11px] text-emerald-300"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
      return (
        <strong key={i} className="font-semibold text-[#F3F1EC]">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    return <Fragment key={i}>{tok}</Fragment>;
  });
}

export function MarkdownText({ content }: { content: string }) {
  const lines = content.split("\n");
  const blocks: Array<{ type: "heading" | "bullet" | "paragraph"; text: string }> = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (/^#{1,4}\s+/.test(line)) {
      blocks.push({ type: "heading", text: line.replace(/^#{1,4}\s+/, "").replace(/^\*\*|\*\*$/g, "") });
    } else if (/^[-*•]\s+/.test(line)) {
      blocks.push({ type: "bullet", text: line.replace(/^[-*•]\s+/, "") });
    } else {
      blocks.push({ type: "paragraph", text: line });
    }
  }

  return (
    <div className="space-y-1.5">
      {blocks.map((b, idx) => {
        if (b.type === "heading") {
          return (
            <p
              key={idx}
              className="pt-1 font-mono-tech text-[11px] font-semibold uppercase tracking-wider text-emerald-300"
            >
              {renderInline(b.text)}
            </p>
          );
        }
        if (b.type === "bullet") {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-emerald-400" />
              <span>{renderInline(b.text)}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInline(b.text)}</p>;
      })}
    </div>
  );
}
