"use client";
import { useEffect, useState } from "react";

const WIDTHS = [360, 375, 412];
const VIEWS: Record<string, string> = { list: "", group: "open=1", anon: "open=anon&anon=1", info: "open=1&sheet=info", create: "sheet=create", join: "sheet=join", delete: "open=1&sheet=delete" };
export function Frames() {
  const [view, setView] = useState("list");
  const [report, setReport] = useState<string[]>([]);
  const theme = typeof window !== "undefined" && new URLSearchParams(location.search).get("theme") === "dark" ? "&theme=dark" : "";
  useEffect(() => {
    const t = setInterval(() => {
      const out: string[] = [];
      document.querySelectorAll("iframe").forEach((f) => {
        const d = f.contentDocument;
        if (!d) return;
        const all = Array.from(d.querySelectorAll("*")) as HTMLElement[];
        const wide = all.filter((e) => e.getBoundingClientRect().right > f.clientWidth + 1);
        out.push(`${f.clientWidth}px: scrollWidth ${d.documentElement.scrollWidth}, elements past the edge ${wide.length}${wide.length ? " (" + wide.slice(0, 3).map((e) => e.tagName + "." + String(e.className).slice(0, 40)).join(" | ") + ")" : ""}`);
      });
      setReport(out);
    }, 1500);
    return () => clearInterval(t);
  }, []);
  return (
    <div style={{ padding: 8, fontFamily: "sans-serif" }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
        {Object.keys(VIEWS).map((t) => (
          <button key={t} onClick={() => setView(t)} style={{ padding: "4px 8px", border: "1px solid #888", fontWeight: t === view ? 700 : 400 }}>{t}</button>
        ))}
      </div>
      <pre id="report" style={{ fontSize: 12, whiteSpace: "pre-wrap" }}>{report.join("\n")}</pre>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
        {WIDTHS.map((w) => (
          <iframe key={w + view} title={`${w}px`} src={`/chats-mock?${VIEWS[view]}${theme}`} width={w} height={760} style={{ border: "1px solid #888" }} />
        ))}
      </div>
    </div>
  );
}
