"use client";
import { useEffect, useState } from "react";

const ROWS: { label: string; page: string; widths: number[] }[] = [
  { label: "Overview", page: "overview", widths: [360, 375, 412] },
  { label: "Last 7 days", page: "week", widths: [360] },
  { label: "People", page: "users", widths: [360] },
  { label: "Support", page: "support", widths: [360] },
  { label: "Reports", page: "reports", widths: [360] },
  { label: "AI reports", page: "ai", widths: [360] },
  { label: "Invites", page: "invites", widths: [360] },
  { label: "Settings", page: "settings", widths: [360] },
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
        const wide = (Array.from(d.querySelectorAll("*")) as HTMLElement[]).filter((e) => {
          if (e.getBoundingClientRect().right <= f.clientWidth + 1) return false;
          return !e.closest(".overflow-x-auto"); // the section row and filter chips scroll sideways on purpose
        });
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
        {ROWS.flatMap((r) =>
          r.widths.map((w) => <iframe key={r.label + w} title={r.label} src={`/admin-mock?theme=dark&page=${r.page}`} width={w} height={640} style={{ border: "1px solid #888" }} />),
        )}
      </div>
    </div>
  );
}
