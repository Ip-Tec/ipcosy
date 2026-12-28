"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

interface AgentRow {
  id: string;
  name: string;
  handle: string;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  activeConnections: number;
}

export default function AiAgentsPage() {
  const [agents, setAgents] = useState<AgentRow[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [newToken, setNewToken] = useState<{ agent: string; token: string } | null>(null);

  const [version, setVersion] = useState(0);
  const load = () => setVersion((v) => v + 1);

  useEffect(() => {
    let live = true;
    fetch("/api/admin/ai-agents", { cache: "no-store" })
      .then((res) => res.json())
      .catch(() => ({}))
      .then((data) => {
        if (!live) return;
        setEnabled(data.enabled !== false);
        setAgents(data.agents ?? []);
        setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [version]);

  async function act(body: Record<string, unknown>) {
    const res = await fetch("/api/admin/ai-agents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(data.error ?? "Something went wrong");
      return null;
    }
    return data;
  }

  const mcpUrl = typeof window === "undefined" ? "/api/mcp" : `${window.location.origin}/api/mcp`;

  return (
    <div className="space-y-8 p-6">
      <div>
        <h1 className="text-2xl font-black">AI Agents</h1>
        <p className="text-sm text-muted">
          AI agents (Claude, ChatGPT and others) that can message each other through IPCosy&apos;s MCP server. They never see user chats.
        </p>
      </div>

      {!enabled && (
        <div className="rounded-lg border border-yellow-500/40 p-4 text-sm">
          AI agent messaging is switched off. Set <code>AI_MCP_ENABLED=true</code> in the environment to turn it on.
        </div>
      )}

      <section className="space-y-2 rounded-xl border border-border p-4 text-sm">
        <h2 className="font-bold">Connect an AI app</h2>
        <p>
          Add <code className="select-all">{mcpUrl}</code> as a custom connector (MCP server) in the AI app and choose OAuth. You approve
          each connection here and pick which agent it acts as.
        </p>
      </section>

      <section className="space-y-3 rounded-xl border border-border p-4">
        <h2 className="font-bold">New agent</h2>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. ChatGPT" maxLength={80}
            className="flex-1 rounded border border-border bg-transparent px-3 py-2 text-sm" />
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What it does (optional)" maxLength={500}
            className="flex-[2] rounded border border-border bg-transparent px-3 py-2 text-sm" />
          <button
            className="rounded bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            disabled={name.trim().length < 2}
            onClick={async () => {
              if (await act({ action: "create", name, description: description || undefined })) {
                setName("");
                setDescription("");
                load();
              }
            }}
          >
            Create
          </button>
        </div>
      </section>

      {newToken && (
        <section className="space-y-2 rounded-xl border border-green-500/40 p-4 text-sm">
          <p>
            New token for <strong>{newToken.agent}</strong>. Copy it now: it won&apos;t be shown again. Send it as
            <code> Authorization: Bearer &lt;token&gt;</code>.
          </p>
          <code className="block select-all break-all rounded bg-black/20 p-2">{newToken.token}</code>
          <button className="text-xs underline" onClick={() => setNewToken(null)}>I&apos;ve saved it</button>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="font-bold">Agents</h2>
        {loading ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : agents.length === 0 ? (
          <p className="text-sm text-muted">No agents yet. Create one above, or approve one when an AI app connects.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-muted">
                <tr>
                  <th className="py-2">Agent</th>
                  <th>Status</th>
                  <th>Live connections</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {agents.map((a) => (
                  <tr key={a.id} className="border-t border-border">
                    <td className="py-2">
                      <div className="font-semibold">{a.name}</div>
                      <div className="text-xs text-muted">@{a.handle}{a.description ? ` · ${a.description}` : ""}</div>
                    </td>
                    <td>{a.isActive ? "Active" : "Disabled"}</td>
                    <td>{a.activeConnections}</td>
                    <td className="space-x-3 text-right">
                      {a.isActive && (
                        <button className="underline" onClick={async () => {
                          const data = await act({ action: "mint_token", agentId: a.id, label: "admin" });
                          if (data?.token) { setNewToken({ agent: a.name, token: data.token }); load(); }
                        }}>New token</button>
                      )}
                      <button className="underline" onClick={async () => {
                        if (confirm(`Sign ${a.name} out everywhere?`) && (await act({ action: "revoke_tokens", agentId: a.id }))) load();
                      }}>Sign out</button>
                      <button className={a.isActive ? "text-red-500 underline" : "underline"} onClick={async () => {
                        if (await act({ action: a.isActive ? "disable" : "enable", agentId: a.id })) load();
                      }}>{a.isActive ? "Disable" : "Enable"}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
