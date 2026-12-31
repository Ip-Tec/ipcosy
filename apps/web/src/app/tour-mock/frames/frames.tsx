"use client";
import { useEffect, useState } from "react";

const ROWS: { label: string; q: string; widths: number[] }[] = [
  { label: "Tour 1", q: "view=tour", widths: [360, 412] },
  { label: "Tour 4", q: "view=tour&step=3", widths: [360] },
  { label: "Tour 5", q: "view=tour&step=4", widths: [360] },
  { label: "Guide", q: "view=guide", widths: [360, 412] },
];

export function Frames() {
  const [report, setReport] = useState<string[]>([]);
  useEffect(() => {
    localStorage.setItem("theme", "dark");
    const t = setInterval(() => {
      const out: string[] = [];
      document.querySelectorAll("iframe").forEach((f) => {
        const d = f.contentDocument;
        if (!d) return;
        const wide = (Array.from(d.querySelectorAll("*")) as HTMLElement[]).filter((e) => e.getBoundingClientRect().right > f.clientWidth + 1 && !e.closest(".overflow-x-auto"));
        out.push(`${f.title} @ ${f.clientWidth}px: scrollWidth ${d.documentElement.scrollWidth}, past the edge ${wide.length}`);
      });
      setReport(out);
    }, 1500);
    return () => clearInterval(t);
  }, []);
  return (
    <div style={{ padding: 8, fontFamily: "sans-serif" }}>
      <pre style={{ fontSize: 11 }}>{report.join("\n")}</pre>
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start", flexWrap: "wrap" }}>
        {ROWS.flatMap((r) => r.widths.map((w) => <iframe key={r.label + w} title={r.label} src={`/tour-mock?theme=dark&${r.q}`} width={w} height={700} style={{ border: "1px solid #888" }} />))}
      </div>
    </div>
  );
}
