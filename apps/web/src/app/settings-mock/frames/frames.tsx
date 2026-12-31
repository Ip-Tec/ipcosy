"use client";
import { useEffect, useState } from "react";

const WIDTHS = [360, 375, 412];
export function Frames() {
  const [deleting, setDeleting] = useState(false);
  const [report, setReport] = useState<string[]>([]);
  useEffect(() => {
    const t = setInterval(() => {
      const out: string[] = [];
      document.querySelectorAll("iframe").forEach((f) => {
        const d = f.contentDocument;
        if (!d) return;
        const wide = (Array.from(d.querySelectorAll("*")) as HTMLElement[]).filter((e) => e.getBoundingClientRect().right > f.clientWidth + 1);
        out.push(`${f.clientWidth}px: scrollWidth ${d.documentElement.scrollWidth}, elements past the edge ${wide.length}`);
      });
      setReport(out);
    }, 1500);
    return () => clearInterval(t);
  }, []);
  return (
    <div style={{ padding: 8, fontFamily: "sans-serif" }}>
      <button onClick={() => setDeleting(!deleting)} style={{ padding: "4px 8px", border: "1px solid #888" }}>{deleting ? "deletion pending" : "normal"}</button>
      <pre style={{ fontSize: 12 }}>{report.join("\n")}</pre>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
        {WIDTHS.map((w) => (
          <iframe key={w + String(deleting)} title={`${w}px`} src={`/settings-mock?theme=dark${deleting ? "&deleting=1" : ""}`} width={w} height={760} style={{ border: "1px solid #888" }} />
        ))}
      </div>
    </div>
  );
}
