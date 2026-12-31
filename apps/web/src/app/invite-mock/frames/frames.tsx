"use client";
import { useEffect, useState } from "react";

const ROWS: { label: string; src: string; widths: number[] }[] = [
  { label: "Visitor (signed out)", src: "/invite-mock?theme=dark&state=out", widths: [360, 375, 412] },
  { label: "Signed in, then Join", src: "/invite-mock?theme=dark&state=in", widths: [360] },
  { label: "Expired link", src: "/invite-mock?theme=dark&state=expired", widths: [360] },
  { label: "Wrong link", src: "/invite-mock?theme=dark&state=notfound", widths: [360] },
  { label: "Sign-in error page", src: "/invite-expired?error=OAuthCallback", widths: [360] },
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
        const wide = (Array.from(d.querySelectorAll("*")) as HTMLElement[]).filter((e) => e.getBoundingClientRect().right > f.clientWidth + 1);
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
          r.widths.map((w) => (
            <iframe key={r.label + w} title={r.label} src={r.src} width={w} height={700} style={{ border: "1px solid #888" }} />
          )),
        )}
      </div>
    </div>
  );
}
