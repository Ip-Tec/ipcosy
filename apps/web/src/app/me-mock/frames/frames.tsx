"use client";
import { useEffect, useState } from "react";

const WIDTHS = [360, 375, 412];
export function Frames() {
  const [premium, setPremium] = useState(false);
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
      <button onClick={() => setPremium(!premium)} style={{ padding: "4px 8px", border: "1px solid #888" }}>{premium ? "premium" : "free"}</button>
      <pre style={{ fontSize: 12 }}>{report.join("\n")}</pre>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
        {WIDTHS.map((w) => (
          <iframe key={w + String(premium)} title={`${w}px`} src={`/me-mock?theme=dark${premium ? "&premium=1" : ""}`} width={w} height={760} style={{ border: "1px solid #888" }} />
        ))}
      </div>
    </div>
  );
}
