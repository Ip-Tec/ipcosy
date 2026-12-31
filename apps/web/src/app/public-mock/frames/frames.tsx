"use client";
import { useEffect, useState } from "react";

const WIDTHS = [360, 375, 412];
export function Frames() {
  const [report, setReport] = useState<string[]>([]);
  useEffect(() => {
    const t = setInterval(() => {
      const out: string[] = [];
      document.querySelectorAll("iframe").forEach((f) => {
        const d = f.contentDocument;
        if (!d) return;
        const wide = (Array.from(d.querySelectorAll("*")) as HTMLElement[]).filter((e) => {
          const r = e.getBoundingClientRect();
          if (r.right <= f.clientWidth + 1) return false;
          // chips row scrolls sideways on purpose
          return !e.closest(".overflow-x-auto");
        });
        out.push(`${f.clientWidth}px: scrollWidth ${d.documentElement.scrollWidth}, elements past the edge (outside the chip row) ${wide.length}`);
      });
      setReport(out);
    }, 1500);
    return () => clearInterval(t);
  }, []);
  return (
    <div style={{ padding: 8, fontFamily: "sans-serif" }}>
      <pre style={{ fontSize: 12 }}>{report.join("\n")}</pre>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
        {WIDTHS.map((w) => (
          <iframe key={w} title={`${w}px`} src="/public-mock?theme=dark" width={w} height={760} style={{ border: "1px solid #888" }} />
        ))}
      </div>
    </div>
  );
}
