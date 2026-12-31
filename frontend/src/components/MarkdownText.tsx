import { Fragment, type ReactNode } from "react";

function renderCodeOrText(text: string): ReactNode[] {
  const segments = text.split(/(`[^`\n]+`)/g);
  return segments.map((seg, i) => {
    if (seg.startsWith("`") && seg.endsWith("`") && seg.length > 2) {
      return (
        <code
          key={i}
          className="font-mono-num break-words rounded-[5px] bg-[var(--bg-subtle)] px-[5px] py-[1px] text-[13.5px] font-normal text-[var(--text-primary)]"
        >
          {seg.slice(1, -1)}
        </code>
      );
    }
    const subPattern =
      /(\[[^\]\n]+\]\((?:https?:\/\/|mailto:)[^)\s]+\)|\*[^\s*](?:[^*\n]*[^\s*])?\*)/g;
    const parts = seg.split(subPattern);
    return (
      <Fragment key={i}>
        {parts.map((part, j) => {
          const linkMatch = part.match(/^\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^)\s]+)\)$/);
          if (linkMatch) {
            return (
              <a
                key={j}
                href={linkMatch[2]}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-[var(--accent-text)] underline decoration-[var(--accent-solid)]/40 underline-offset-2 hover:decoration-[var(--accent-solid)]"
              >
                {linkMatch[1]}
              </a>
            );
          }
          if (part.startsWith("*") && part.endsWith("*") && part.length > 2 && !part.startsWith("**")) {
            return (
              <em key={j} className="italic text-[var(--text-primary)]">
                {part.slice(1, -1)}
              </em>
            );
          }
          return <Fragment key={j}>{part}</Fragment>;
        })}
      </Fragment>
    );
  });
}

function renderInline(text: string): ReactNode[] {
  // Handle **bold** spans (even when containing `code` spans) while ignoring ** inside standalone `code`
  const tokens = text.split(/(`[^`\n]+`|\*\*(?:[^*\n]|\*(?!\*))+\*\*)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
      return (
        <code
          key={i}
          className="font-mono-num break-words rounded-[5px] bg-[var(--bg-subtle)] px-[5px] py-[1px] text-[13.5px] font-normal text-[var(--text-primary)]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
      return (
        <strong key={i} className="font-semibold text-[var(--text-primary)]">
          {renderCodeOrText(tok.slice(2, -2))}
        </strong>
      );
    }
    return <Fragment key={i}>{renderCodeOrText(tok)}</Fragment>;
  });
}

type Block =
  | { type: "heading"; text: string }
  | { type: "bullet"; text: string; nested?: boolean }
  | { type: "numbered"; num: string; text: string }
  | { type: "code"; lang: string; text: string }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "paragraph"; text: string };

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((c) => c.trim());
}

export function MarkdownText({ content }: { content: string }) {
  const lines = content.split("\n");
  const blocks: Block[] = [];
  let sawBlank = true;
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const line = raw.trim();

    // Fenced code blocks ```
    if (line.startsWith("```")) {
      const lang = line.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1; // skip closing fence
      blocks.push({ type: "code", lang, text: codeLines.join("\n") });
      sawBlank = true;
      continue;
    }

    // Markdown pipe tables
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      /^\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1].trim()) &&
      lines[i + 1].includes("-")
    ) {
      const headers = splitTableRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().includes("|")) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push({ type: "table", headers, rows });
      sawBlank = true;
      continue;
    }

    if (!line || line === ":" || line === "---") {
      sawBlank = true;
      i += 1;
      continue;
    }

    const leadingSpaces = raw.length - raw.trimStart().length;
    if (/^#{1,4}\s+/.test(line)) {
      blocks.push({
        type: "heading",
        text: line.replace(/^#{1,4}\s+/, "").replace(/^\*\*|\*\*$/g, ""),
      });
    } else if (/^[-*•]\s+/.test(line)) {
      blocks.push({
        type: "bullet",
        text: line.replace(/^[-*•]\s+/, ""),
        nested: leadingSpaces >= 2,
      });
    } else if (/^\d+\.\s+/.test(line)) {
      const m = line.match(/^(\d+)\.\s+(.+)$/);
      if (m) blocks.push({ type: "numbered", num: m[1], text: m[2] });
    } else if (
      !sawBlank &&
      blocks.length > 0 &&
      (blocks[blocks.length - 1].type === "paragraph" ||
        blocks[blocks.length - 1].type === "bullet" ||
        blocks[blocks.length - 1].type === "numbered")
    ) {
      const prev = blocks[blocks.length - 1] as { text: string };
      const sep = prev.text.endsWith("(") || prev.text.endsWith("/") ? "" : " ";
      prev.text = `${prev.text}${sep}${line}`;
    } else {
      blocks.push({ type: "paragraph", text: line });
    }
    sawBlank = false;
    i += 1;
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
        if (b.type === "code") {
          return (
            <pre
              key={idx}
              className="font-mono-num overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 text-[12.5px] leading-relaxed text-[var(--text-primary)]"
            >
              <code>{b.text}</code>
            </pre>
          );
        }
        if (b.type === "table") {
          return (
            <div
              key={idx}
              className="overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            >
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
                    {b.headers.map((h, hi) => (
                      <th
                        key={hi}
                        className="px-3 py-2 text-[11.5px] font-semibold text-[var(--text-secondary)]"
                      >
                        {renderInline(h)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {b.rows.map((row, ri) => (
                    <tr key={ri}>
                      {row.map((cell, ci) => (
                        <td
                          key={ci}
                          className={`px-3 py-2 text-[var(--text-primary)] ${
                            /^\$?[\d,.]+%?$/.test(cell) ? "font-mono-num whitespace-nowrap" : ""
                          }`}
                        >
                          {renderInline(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (b.type === "bullet") {
          return (
            <div
              key={idx}
              className={`flex items-start gap-2.5 ${b.nested ? "pl-5" : "pl-0.5"}`}
            >
              <span className="mt-[10px] h-[5px] w-[5px] shrink-0 rounded-full bg-[var(--text-tertiary)]" />
              <span className="text-pretty min-w-0 flex-1">{renderInline(b.text)}</span>
            </div>
          );
        }
        if (b.type === "numbered") {
          return (
            <div key={idx} className="flex items-start gap-2.5 pl-0.5">
              <span className="font-mono-num mt-[2px] min-w-5 shrink-0 text-[13px] font-medium text-[var(--text-tertiary)]">
                {b.num}.
              </span>
              <span className="text-pretty min-w-0 flex-1">{renderInline(b.text)}</span>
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
