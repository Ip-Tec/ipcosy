"use client";

import { useCallback, useEffect, useState } from "react";
import { Ban, Check, ChevronRight, Copy, Crown, Loader2, RefreshCw, Share2, Shield, Trash2, UserMinus, Users } from "lucide-react";
import { toast } from "sonner";
import { Sheet, Toggle } from "../sheet";
import { colorFor, initials } from "../sidebar";

interface GroupSettingsModalProps {
  show: boolean;
  setShow: (show: boolean) => void;
  selectedChatInfo: any;
  handleToggleJoinCodePrivacy: () => void;
  handleDeleteGroup: () => void;
  handlePromoteAdmin: (userId: string) => void;
  myUserId: string;
  /** Called with fresh group info after a change, so the chat screen stays in step. */
  onInfoChange?: (info: any) => void;
}

const EXPIRY = [
  { value: "never", label: "Never" },
  { value: "60", label: "1 hour" },
  { value: "1440", label: "1 day" },
  { value: "10080", label: "7 days" },
  { value: "43200", label: "30 days" },
];

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

export function GroupSettingsModal({ show, setShow, selectedChatInfo, handleToggleJoinCodePrivacy, handleDeleteGroup, onInfoChange }: GroupSettingsModalProps) {
  const [info, setInfo] = useState<any>(selectedChatInfo);
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [member, setMember] = useState<any>(null);

  useEffect(() => {
    setInfo(selectedChatInfo);
    setDescription(selectedChatInfo?.description || "");
  }, [selectedChatInfo]);

  const chatId = info?.id;
  const refresh = useCallback(async () => {
    if (!chatId) return;
    try {
      const res = await fetch(`/api/groups/info?chatId=${chatId}`);
      const data = await res.json();
      if (res.ok && data && data.id) {
        setInfo(data);
        onInfoChange?.(data);
      }
    } catch {
      /* keep what we have */
    }
  }, [chatId, onInfoChange]);

  if (!show || !info) return null;

  const isOwner = info.myRole === "OWNER";
  const isAdmin = info.myRole === "ADMIN";
  const participants: any[] = Array.isArray(info.participants) ? info.participants : [];
  const inviteUrl = info.joinCode && typeof window !== "undefined" ? `${window.location.origin}/invite/${info.joinCode}` : "";
  const expiresAt = info.joinCodeExpiresAt ? new Date(info.joinCodeExpiresAt) : null;
  const canManage = (p: any) => p.role !== "OWNER" && p.userId !== info.myUserId && (isOwner || (isAdmin && p.role === "MEMBER"));
  const sorted = [...participants].sort((a, b) => rank(a.role) - rank(b.role));

  const copyLink = () =>
    navigator.clipboard.writeText(inviteUrl).then(
      () => toast.success("Invite link copied"),
      () => toast.error("Couldn't copy. Long-press the link to copy it."),
    );
  const shareLink = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: info.name, text: `Join ${info.name} on IP~Cosy`, url: inviteUrl });
      } catch {
        /* closed */
      }
    } else copyLink();
  };

  const newLink = async () => {
    setBusy("link");
    const { ok, data } = await post(`/api/groups/${info.id}/invite`, { action: "REGENERATE" });
    setBusy(null);
    if (!ok) return toast.error(data.error || "Couldn't make a new link");
    toast.success("New link made. The old one no longer works.");
    setInfo({ ...info, joinCode: data.joinCode, joinCodeExpiresAt: data.joinCodeExpiresAt ?? null });
    refresh();
  };

  const setExpiry = async (value: string) => {
    setBusy("expiry");
    const { ok, data } = await post(`/api/groups/${info.id}/invite`, { action: "SET_EXPIRATION", expiresIn: value === "never" ? null : Number(value) });
    setBusy(null);
    if (!ok) return toast.error(data.error || "Couldn't change when the link stops working");
    toast.success(value === "never" ? "The link now works until you change it" : "Link expiry updated");
    setInfo({ ...info, joinCodeExpiresAt: data.joinCodeExpiresAt ?? null });
    refresh();
  };

  const setPublic = async () => {
    const next = !info.isPublic;
    setBusy("public");
    const { ok, data } = await post("/api/groups/settings", { chatId: info.id, isPublic: next });
    setBusy(null);
    if (!ok) return toast.error(data.error || "Couldn't change who can read the group");
    toast.success(next ? "Anyone with the link can now read messages" : "Only members can read messages now");
    setInfo({ ...info, isPublic: next });
    refresh();
  };

  const toggleHideCode = async () => {
    setInfo({ ...info, isJoinCodePrivate: !info.isJoinCodePrivate });
    await handleToggleJoinCodePrivacy();
  };

  const saveDescription = async () => {
    setBusy("desc");
    const { ok, data } = await post("/api/groups/settings", { chatId: info.id, description });
    setBusy(null);
    if (!ok) return toast.error(data.error || "Couldn't save the description");
    toast.success("Description saved");
    setInfo({ ...info, description });
    refresh();
  };

  return (
    <>
      <Sheet open={show} onClose={() => setShow(false)} wide>
        {/* Header */}
        <div className="flex flex-col items-center pb-4 pt-2 text-center">
          <div
            className="mb-3 flex h-20 w-20 items-center justify-center rounded-full text-2xl font-bold text-white"
            style={{ backgroundColor: colorFor(info.name || "") }}
          >
            {initials(info.name || "Group")}
          </div>
          <h2 className="max-w-full truncate text-xl font-bold">{info.name}</h2>
          <p className="text-xs text-muted">
            {participants.length} {participants.length === 1 ? "member" : "members"}
            {info.isPublic ? " · readable by anyone with the link" : ""}
          </p>
        </div>

        {/* Description */}
        {isOwner ? (
          <Card label="Description">
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What is this group for?"
              rows={3}
              className="w-full resize-none rounded-xl border border-border bg-background p-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)]"
            />
            {description !== (info.description || "") && (
              <div className="mt-2 flex justify-end gap-2">
                <button type="button" onClick={() => setDescription(info.description || "")} className="cursor-pointer rounded-xl px-3 py-2 text-xs font-semibold text-muted hover:bg-foreground/5">
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={saveDescription}
                  disabled={busy === "desc"}
                  className="flex cursor-pointer items-center gap-1 rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-white disabled:opacity-60"
                >
                  {busy === "desc" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />} Save
                </button>
              </div>
            )}
          </Card>
        ) : (
          info.description && (
            <Card label="Description">
              <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{info.description}</p>
            </Card>
          )
        )}

        {/* Invite */}
        {info.joinCode && (
          <Card label="Invite people">
            <div className="flex items-center gap-2 rounded-xl border border-border bg-background p-2 pl-3">
              <p className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{inviteUrl}</p>
              <button type="button" onClick={copyLink} aria-label="Copy invite link" className="cursor-pointer rounded-lg p-2 text-[var(--accent-ink)] hover:bg-foreground/5">
                <Copy className="h-4 w-4" />
              </button>
              <button type="button" onClick={shareLink} aria-label="Share invite link" className="cursor-pointer rounded-lg p-2 text-[var(--accent-ink)] hover:bg-foreground/5">
                <Share2 className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs text-muted">
              Code <span className="font-mono font-semibold text-foreground">{info.joinCode}</span>
              {expiresAt ? ` · stops working ${expiresAt.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}` : " · works until you change it"}
            </p>
            {isOwner && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={newLink}
                  disabled={busy === "link"}
                  className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-border py-2.5 text-xs font-semibold hover:bg-foreground/5 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${busy === "link" ? "animate-spin" : ""}`} /> New link
                </button>
                <label className="relative flex items-center rounded-xl border border-border text-xs font-semibold">
                  <span className="sr-only">Link stops working after</span>
                  <select
                    value=""
                    onChange={(e) => e.target.value && setExpiry(e.target.value)}
                    disabled={busy === "expiry"}
                    className="w-full cursor-pointer appearance-none bg-transparent py-2.5 pl-3 pr-7 text-center text-foreground focus:outline-none"
                  >
                    <option value="" disabled>
                      {busy === "expiry" ? "Saving…" : "Link expires…"}
                    </option>
                    {EXPIRY.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <ChevronRight className="pointer-events-none absolute right-2 h-3.5 w-3.5 rotate-90 text-muted" />
                </label>
              </div>
            )}
          </Card>
        )}

        {/* Owner settings */}
        {isOwner && (
          <Card label="Privacy">
            <Toggle
              on={!!info.isJoinCodePrivate}
              onChange={toggleHideCode}
              label="Hide the join code"
              detail="Only you see the code and invite link. Members can't share it."
            />
            <div className="h-px bg-border" />
            <Toggle
              on={!!info.isPublic}
              onChange={setPublic}
              disabled={busy === "public"}
              label="Readable by anyone with the link"
              detail="People who aren't members can read messages, but can't send."
            />
          </Card>
        )}

        {/* Members */}
        <Card label={`Members (${participants.length})`}>
          <div className="-mx-2">
            {sorted.map((p) => {
              const manageable = canManage(p);
              const name = p.username || p.name || "Member";
              const isMe = p.userId === info.myUserId;
              const Row = manageable ? "button" : "div";
              return (
                <Row
                  key={p.id || p.userId}
                  {...(manageable ? { type: "button", onClick: () => setMember(p) } : {})}
                  className={`flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left ${manageable ? "cursor-pointer hover:bg-foreground/5" : ""}`}
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full text-sm font-bold text-white" style={{ backgroundColor: colorFor(name) }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {p.image ? <img src={p.image} alt="" className="h-full w-full object-cover" /> : initials(name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">
                      {name}
                      {isMe && <span className="font-normal text-muted"> (you)</span>}
                    </span>
                    <RoleTag role={p.role} />
                  </span>
                  {manageable && <ChevronRight className="h-4 w-4 shrink-0 text-muted" />}
                </Row>
              );
            })}
          </div>
          {(isOwner || isAdmin) && <p className="mt-1 text-xs text-muted">Tap a member to manage them.</p>}
          <p className="mt-1 text-xs text-muted">Group members show as short codes so nobody's name is shown.</p>
        </Card>

        {isOwner && (
          <button
            type="button"
            onClick={handleDeleteGroup}
            className="mt-1 flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl py-3 text-sm font-semibold text-red-500 hover:bg-red-500/10"
          >
            <Trash2 className="h-4 w-4" /> Delete group
          </button>
        )}
      </Sheet>

      <MemberSheet member={member} info={info} isOwner={isOwner} onClose={() => setMember(null)} onDone={refresh} />
    </>
  );
}

function rank(role: string) {
  return role === "OWNER" ? 0 : role === "ADMIN" ? 1 : 2;
}

function RoleTag({ role }: { role: string }) {
  if (role === "OWNER")
    return (
      <span className="flex items-center gap-1 text-xs font-medium text-[var(--accent-ink)]">
        <Crown className="h-3 w-3" /> Owner
      </span>
    );
  if (role === "ADMIN")
    return (
      <span className="flex items-center gap-1 text-xs font-medium" style={{ color: "#7c5cd6" }}>
        <Shield className="h-3 w-3" /> Admin
      </span>
    );
  return <span className="block text-xs text-muted">Member</span>;
}

function Card({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="mb-3 rounded-2xl bg-foreground/[0.04] p-4">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{label}</h3>
      {children}
    </section>
  );
}

function MemberSheet({ member, info, isOwner, onClose, onDone }: { member: any; info: any; isOwner: boolean; onClose: () => void; onDone: () => void }) {
  const [confirm, setConfirm] = useState<"remove" | "block" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setConfirm(null);
    setError("");
  }, [member]);
  if (!member) return null;
  const name = member.username || member.name || "this member";

  const run = async (url: string, body: unknown, done: string) => {
    setBusy(true);
    setError("");
    const { ok, data } = await post(url, body);
    setBusy(false);
    if (!ok) return setError(data.error || "That didn't work. Try again.");
    toast.success(done);
    onClose();
    onDone();
  };

  return (
    <Sheet open onClose={onClose} title={name} subtitle={member.role === "ADMIN" ? "Admin" : "Member"} z="z-[110]">
      {error && <p className="mb-2 rounded-xl bg-red-500/10 px-3 py-2 text-xs text-red-500">{error}</p>}
      {confirm ? (
        <div className="py-2">
          <p className="mb-4 text-sm">
            {confirm === "remove"
              ? `Remove ${name} from ${info.name}? They can join again with the invite link.`
              : `Block ${name}? They'll be removed from ${info.name} and can't join again.`}
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setConfirm(null)} className="flex-1 cursor-pointer rounded-2xl py-3 text-sm font-semibold hover:bg-foreground/5">
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(`/api/groups/members/${confirm}`, { chatId: info.id, targetUserId: member.userId }, confirm === "remove" ? "Member removed" : "Member blocked")
              }
              className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-red-500 py-3 text-sm font-semibold text-white disabled:opacity-60"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {confirm === "remove" ? "Remove" : "Block"}
            </button>
          </div>
        </div>
      ) : (
        <div className="-mx-2">
          {isOwner && (
            <Action
              icon={member.role === "ADMIN" ? <Users className="h-5 w-5" /> : <Shield className="h-5 w-5" />}
              label={member.role === "ADMIN" ? "Make a regular member" : "Make admin"}
              detail={member.role === "ADMIN" ? "They can no longer remove or block members" : "Admins can remove and block members. Premium owners only."}
              disabled={busy}
              onClick={() =>
                run("/api/groups/role", { chatId: info.id, targetUserId: member.userId, role: member.role === "ADMIN" ? "MEMBER" : "ADMIN" }, member.role === "ADMIN" ? "Now a regular member" : "Now an admin")
              }
            />
          )}
          <Action icon={<UserMinus className="h-5 w-5" />} label="Remove from group" detail="They can join again with the link" danger onClick={() => setConfirm("remove")} />
          <Action icon={<Ban className="h-5 w-5" />} label="Block" detail="Removes them and stops them joining again" danger onClick={() => setConfirm("block")} />
        </div>
      )}
    </Sheet>
  );
}

function Action({ icon, label, detail, onClick, danger, disabled }: { icon: React.ReactNode; label: string; detail: string; onClick: () => void; danger?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex w-full cursor-pointer items-center gap-3 rounded-2xl p-3 text-left disabled:opacity-60 ${danger ? "text-red-500 hover:bg-red-500/10" : "hover:bg-foreground/5"}`}
    >
      <span className={danger ? "" : "text-[var(--accent-ink)]"}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{label}</span>
        <span className={`block text-xs ${danger ? "text-red-500/80" : "text-muted"}`}>{detail}</span>
      </span>
    </button>
  );
}
