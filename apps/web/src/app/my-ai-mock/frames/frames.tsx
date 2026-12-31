"use client";
import { useEffect, useState } from "react";

const WIDTHS = [360, 375, 412];
export function Frames() {
  const [tab, setTab] = useState("channels");
  const [report, setReport] = useState<string[]>([]);
  useEffect(() => {
    const t = setInterval(() => {
      const out: string[] = [];
      document.querySelectorAll("iframe").forEach((f) => {
        const d = f.contentDocument;
        if (!d) return;
        const all = Array.from(d.querySelectorAll("*")) as HTMLElement[];
        const wide = all.filter((e) => e.getBoundingClientRect().right > f.clientWidth + 1).length;
        out.push(`${f.clientWidth}px: scrollWidth ${d.documentElement.scrollWidth}, elements past the edge ${wide}`);
      });
      setReport(out);
    }, 1500);
    return () => clearInterval(t);
  }, []);
  return (
    <div style={{ padding: 8, fontFamily: "sans-serif" }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
        {["channels", "agents", "social", "tasks", "more", "open"].map((t) => (
          <button key={t} onClick={() => setTab(t)} style={{ padding: "4px 8px", border: "1px solid #888", fontWeight: t === tab ? 700 : 400 }}>{t}</button>
        ))}
      </div>
      <pre id="report" style={{ fontSize: 12 }}>{report.join("\n")}</pre>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
        {WIDTHS.map((w) => (
          <iframe key={w + tab} title={`${w}px`} src={`/my-ai-mock?tab=${tab === "open" ? "channels&open=1" : tab}`} width={w} height={780} style={{ border: "1px solid #888" }} />
        ))}
      </div>
    </div>
  );
}
