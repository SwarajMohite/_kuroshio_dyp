"use client";

import type { ReactNode } from "react";

function renderInlineBold(line: string): ReactNode[] {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-navy">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part;
  });
}

export function FormattedMessage({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);

  return (
    <div className="flex flex-col gap-2 text-[14px] text-slate-700 leading-relaxed">
      {lines.map((raw, idx) => {
        const line = raw.trim();
        if (!line) return <div key={idx} className="h-1" />;

        if (/^[-*•]\s+/.test(line)) {
          const content = line.replace(/^[-*•]\s+/, "");
          return (
            <div key={idx} className="flex items-start gap-2.5 pl-1">
              <span className="w-1.5 h-1.5 rounded-full bg-gov-primary mt-2 shrink-0" aria-hidden="true" />
              <span>{renderInlineBold(content)}</span>
            </div>
          );
        }

        return <p key={idx}>{renderInlineBold(line)}</p>;
      })}
    </div>
  );
}
