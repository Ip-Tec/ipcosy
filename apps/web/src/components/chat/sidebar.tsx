"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  Bot,
  ChevronDown,
  ChevronRight,
  Copy,
  Ghost,
  KeyRound,
  LogOut,
  Menu,
  MessageCircle,
  Plus,
  Search,
  Settings,
  Shield,
  User,
  UserPlus,
  Users,
  X,
  BookOpen,
} from "lucide-react";
import { toast } from "sonner";
import { signOut } from "next-auth/react";
import { APP_VERSION, SUPER_ADMIN_EMAILS } from "@/lib/constants";

interface SidebarProps {
  isMenuOpen: boolean;
  setIsMenuOpen: (open: boolean) => void;
  user: any;
  session: any;
  chats: any[];
  selectedChat: string | null;
  setSelectedChat: (id: string | null) => void;
  isLoadingChats: boolean;
  status: string;
  setShowJoinGroup: (show: boolean) => void;
  setShowCreateGroup: (show: boolean) => void;
  isPremium: boolean;
}

// Same colours as My AI, so a name keeps its colour everywhere.
const PALETTE = ["#3390ec", "#e17076", "#7bc862", "#e5a64e", "#65aadd", "#a695e7", "#ee7aae", "#6ec9cb"];
export function colorFor(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
export const ANON_COLOR = "#7c5cd6";

export function initials(name: string) {
  const parts = (name || "?").trim().split(/\s+/);
  return ((parts[0]?.[0] || "?") + (parts[1]?.[0] || parts[0]?.[1] || "")).toUpperCase();
}

function publicLink(user: any, session: any) {
  const name = (user?.username || session?.user?.name || "").toLowerCase().replace(/\s+/g, "");
  return `${window.location.origin}/${name}`;
}

function copy(text: string, done: string) {
  navigator.clipboard.writeText(text).then(
    () => toast.success(done),
    () => toast.error("Couldn't copy. Long-press the link to copy it."),
  );
}

export function Sidebar({
  isMenuOpen,
  setIsMenuOpen,
  user,
  session,
  chats,
  selectedChat,
  setSelectedChat,
  isLoadingChats,
  status,
  setShowJoinGroup,
  setShowCreateGroup,
  isPremium,
}: SidebarProps) {
  const [activeTab, setActiveTab] = useState<"groups" | "chats">("chats");
  const [isAnonExpanded, setIsAnonExpanded] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [showNew, setShowNew] = useState(false);

  const q = query.trim().toLowerCase();
  const matches = (c: any) => !q || `${c.name || ""} ${c.message || ""}`.toLowerCase().includes(q);

  const groupChats = chats.filter((c) => c.isGroup);
  const dmChats = chats.filter((c) => !c.isGroup);
  const regularDms = dmChats.filter((c) => (c as any).type !== "ANONYMOUS");
  const anonymousDms = dmChats.filter((c) => (c as any).type === "ANONYMOUS");

  const displayChats = (activeTab === "groups" ? groupChats : regularDms).filter(matches);
  const shownAnon = anonymousDms.filter(matches);
  const unread = (list: any[]) => list.reduce((acc, c) => acc + (c.unread || 0), 0);
  const totalAnonUnread = unread(anonymousDms);
  const isAdmin = !!user?.isAdmin || (!!user?.email && SUPER_ADMIN_EMAILS.includes(user.email));
  const signedIn = status === "authenticated";

  return (
    <>
      {/* Menu drawer */}
      <div
        className={`fixed inset-0 z-50 transition-all duration-300 ${isMenuOpen ? "visible opacity-100" : "invisible opacity-0"}`}
      >
        <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setIsMenuOpen(false)} />
        <div
          className={`absolute top-0 left-0 flex h-full w-[min(300px,85vw)] flex-col border-r border-border bg-sidebar shadow-2xl transition-transform duration-300 ${isMenuOpen ? "translate-x-0" : "-translate-x-full"}`}
        >
          <div className="flex items-center gap-3 border-b border-border p-5">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary text-lg font-bold text-white">
              {user?.image ? (
                <Image src={user.image} alt="" width={56} height={56} className="h-full w-full object-cover" />
              ) : (
                initials(user?.username || "IP")
              )}
            </div>
            <div className="min-w-0">
              <p className="truncate font-bold">{user?.username || "Anonymous"}</p>
              <p className="text-xs text-muted">{isPremium ? "Premium" : "Free plan"}</p>
            </div>
          </div>
          <nav className="flex-1 overflow-y-auto p-2">
            <MenuLink href="/profile" icon={<User className="h-5 w-5" />} label="My profile" />
            <MenuLink href="/my-ai" icon={<Bot className="h-5 w-5" />} label="My AI" />
            <MenuLink href="/settings" icon={<Settings className="h-5 w-5" />} label="Settings" />
            <MenuLink href="/tutorial" icon={<BookOpen className="h-5 w-5" />} label="How IP~Cosy works" />
            {isAdmin && <MenuLink href="/admin" icon={<Shield className="h-5 w-5" />} label="Admin panel" />}
            <div className="mx-2 my-2 h-px bg-border" />
            {signedIn && (
              <>
                <MenuCopy
                  title="My public link"
                  detail={publicLink(user, session)}
                  onClick={() => copy(publicLink(user, session), "Public link copied")}
                />
                <MenuCopy
                  title="Invite friends"
                  detail={`${window.location.origin}/?r=${user?.referralCode || ""}`}
                  onClick={() => copy(`${window.location.origin}?r=${user?.referralCode || ""}`, "Invite link copied")}
                />
              </>
            )}
          </nav>
          <div className="border-t border-border p-2">
            <button
              type="button"
              onClick={() => signOut()}
              className="flex w-full cursor-pointer items-center gap-4 rounded-xl p-3 text-red-500 transition-colors hover:bg-red-500/10"
            >
              <LogOut className="h-5 w-5" />
              <span className="font-medium">Log out</span>
            </button>
            <p className="pb-2 pt-1 text-center text-[10px] text-muted">Ip~Cosy WebApp {APP_VERSION}</p>
          </div>
        </div>
      </div>

      {/* Chat list column */}
      <div
        className={`relative flex h-full min-h-0 w-full flex-col border-r border-border bg-sidebar md:w-[350px] lg:w-[400px] ${
          selectedChat ? "hidden md:flex" : chats.length === 0 && !isLoadingChats ? "hidden md:flex" : "flex"
        }`}
      >
        {/* Header */}
        <div className="flex items-center gap-2 px-3 pb-2 pt-3">
          <button
            type="button"
            onClick={() => setIsMenuOpen(true)}
            aria-label="Open menu"
            className="cursor-pointer rounded-full p-2 transition-colors hover:bg-foreground/5"
          >
            <Menu className="h-6 w-6" />
          </button>
          {searchOpen ? (
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={activeTab === "groups" ? "Search groups" : "Search chats"}
                className="w-full rounded-2xl border border-border bg-background py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>
          ) : (
            <h1 className="flex-1 text-xl font-bold">{activeTab === "groups" ? "Groups" : "Chats"}</h1>
          )}
          <button
            type="button"
            onClick={() => {
              if (searchOpen) setQuery("");
              setSearchOpen(!searchOpen);
            }}
            aria-label={searchOpen ? "Close search" : "Search"}
            className="cursor-pointer rounded-full p-2 transition-colors hover:bg-foreground/5"
          >
            {searchOpen ? <X className="h-5 w-5" /> : <Search className="h-5 w-5" />}
          </button>
        </div>

        {/* Tabs (bigger screens; phones use the bar at the bottom) */}
        <div className="mx-3 mb-2 hidden gap-1 rounded-xl bg-foreground/[0.06] p-1 md:flex">
          <TabButton active={activeTab === "chats"} onClick={() => setActiveTab("chats")} count={unread(dmChats)}>
            <MessageCircle className="h-4 w-4" /> Chats
          </TabButton>
          <TabButton active={activeTab === "groups"} onClick={() => setActiveTab("groups")} count={unread(groupChats)}>
            <Users className="h-4 w-4" /> Groups
          </TabButton>
        </div>

        {/* List */}
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-36 md:pb-24">
          {activeTab === "chats" && shownAnon.length > 0 && (
            <div className="mb-1">
              <button
                type="button"
                onClick={() => setIsAnonExpanded(!isAnonExpanded)}
                aria-expanded={isAnonExpanded}
                className="flex w-full cursor-pointer items-center gap-3 rounded-2xl p-3 text-left transition-colors"
                style={{ backgroundColor: isAnonExpanded ? `${ANON_COLOR}24` : `${ANON_COLOR}14` }}
              >
                <div
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white"
                  style={{ backgroundColor: ANON_COLOR }}
                >
                  <Ghost className="h-6 w-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-bold">Anonymous messages</h3>
                  <p className="truncate text-xs text-muted">
                    {shownAnon.length} {shownAnon.length === 1 ? "conversation" : "conversations"}, names hidden
                  </p>
                </div>
                {totalAnonUnread > 0 && (
                  <span
                    className="min-w-[20px] rounded-full px-1.5 py-0.5 text-center text-[11px] font-bold text-white"
                    style={{ backgroundColor: ANON_COLOR }}
                  >
                    {totalAnonUnread}
                  </span>
                )}
                {isAnonExpanded ? <ChevronDown className="h-4 w-4 text-muted" /> : <ChevronRight className="h-4 w-4 text-muted" />}
              </button>
              {isAnonExpanded && (
                <div className="mt-1 space-y-1 pl-3">
                  {shownAnon.map((chat, i) => (
                    <ChatRow
                      key={chat.id}
                      name={shownAnon.length > 1 ? `Stranger ${i + 1}` : "Stranger"}
                      chat={chat}
                      selected={selectedChat === chat.id}
                      onClick={() => setSelectedChat(chat.id)}
                      color={ANON_COLOR}
                      icon={<Ghost className="h-5 w-5" />}
                      small
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="space-y-1">
            {displayChats.map((chat) => (
              <ChatRow
                key={chat.id}
                name={chat.name}
                chat={chat}
                selected={selectedChat === chat.id}
                onClick={() => setSelectedChat(chat.id)}
                color={colorFor(chat.name || "")}
              />
            ))}
          </div>

          {!isLoadingChats && displayChats.length === 0 && (activeTab === "groups" || shownAnon.length === 0) && (
            <div className="flex flex-col items-center px-6 py-12 text-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-ink)]">
                {q ? <Search className="h-7 w-7" /> : activeTab === "groups" ? <Users className="h-7 w-7" /> : <MessageCircle className="h-7 w-7" />}
              </div>
              <h3 className="mb-1 text-sm font-bold">
                {q ? "Nothing matches" : activeTab === "groups" ? "No groups yet" : "No chats yet"}
              </h3>
              <p className="max-w-[240px] text-xs text-muted">
                {q
                  ? "Try another name or word."
                  : activeTab === "groups"
                    ? "Start a group or join one with a code. Tap + below."
                    : "Share your public link and people can message you, even without a name."}
              </p>
            </div>
          )}

          {isLoadingChats && (
            <div className="space-y-2 p-1">
              {[1, 2, 3].map((i) => (
                <div key={i} className="flex items-center gap-3 rounded-2xl p-3">
                  <div className="h-12 w-12 animate-pulse rounded-full bg-foreground/10" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-28 animate-pulse rounded bg-foreground/10" />
                    <div className="h-3 w-full animate-pulse rounded bg-foreground/10" />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* One + button */}
        {signedIn && (
          <button
            type="button"
            onClick={() => setShowNew(true)}
            aria-label="New group, join a group or add an AI"
            className="absolute bottom-[calc(76px+env(safe-area-inset-bottom))] right-4 z-20 flex h-14 w-14 cursor-pointer items-center justify-center rounded-full bg-primary text-white shadow-xl transition-transform active:scale-95 md:bottom-6"
          >
            <Plus className="h-7 w-7" />
          </button>
        )}

        {/* Bottom tab bar (phones) */}
        <nav className="absolute inset-x-0 bottom-0 z-10 grid grid-cols-5 border-t border-border bg-sidebar pb-[env(safe-area-inset-bottom)] md:hidden">
          <BarItem active={activeTab === "chats"} onClick={() => setActiveTab("chats")} label="Chats" count={unread(dmChats)}>
            <MessageCircle className="h-5 w-5" />
          </BarItem>
          <BarItem active={activeTab === "groups"} onClick={() => setActiveTab("groups")} label="Groups" count={unread(groupChats)}>
            <Users className="h-5 w-5" />
          </BarItem>
          <BarItem href="/my-ai" label="My AI">
            <Bot className="h-5 w-5" />
          </BarItem>
          <BarItem href="/profile" label="Me">
            <User className="h-5 w-5" />
          </BarItem>
          <BarItem href="/settings" label="Settings">
            <Settings className="h-5 w-5" />
          </BarItem>
        </nav>
      </div>

      {/* New sheet */}
      {showNew && (
        <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center" role="dialog" aria-modal="true" aria-label="Start something new">
          <div className="absolute inset-0 bg-black/40" onClick={() => setShowNew(false)} />
          <div className="relative w-full max-w-md rounded-t-3xl border border-border bg-sidebar p-3 pb-[calc(12px+env(safe-area-inset-bottom))] text-foreground shadow-2xl md:rounded-3xl md:pb-3">
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-foreground/20 md:hidden" />
            <p className="px-3 pb-2 pt-1 text-sm font-bold">Start something new</p>
            <SheetItem
              icon={<Users className="h-5 w-5" />}
              title="New group"
              detail="Pick a name and invite people with a link"
              onClick={() => {
                setShowNew(false);
                setShowCreateGroup(true);
              }}
            />
            <SheetItem
              icon={<KeyRound className="h-5 w-5" />}
              title="Join with a code"
              detail="Someone gave you a group code"
              onClick={() => {
                setShowNew(false);
                setShowJoinGroup(true);
              }}
            />
            <SheetItem icon={<Bot className="h-5 w-5" />} title="Add an AI" detail="Connect an AI and chat with it" href="/my-ai" />
            <SheetItem
              icon={<UserPlus className="h-5 w-5" />}
              title="Copy my public link"
              detail="Anyone with it can message you, even without a name"
              onClick={() => {
                setShowNew(false);
                copy(publicLink(user, session), "Public link copied");
              }}
            />
          </div>
        </div>
      )}
    </>
  );
}

function ChatRow({
  name,
  chat,
  selected,
  onClick,
  color,
  icon,
  small,
}: {
  name: string;
  chat: any;
  selected: boolean;
  onClick: () => void;
  color: string;
  icon?: React.ReactNode;
  small?: boolean;
}) {
  const size = small ? "h-10 w-10 text-sm" : "h-12 w-12 text-base";
  const hasUnread = chat.unread > 0 && !selected;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full cursor-pointer items-center gap-3 rounded-2xl p-3 text-left transition-colors ${
        selected ? "bg-primary text-white shadow-lg" : "hover:bg-foreground/5"
      }`}
    >
      <div
        className={`flex ${size} shrink-0 items-center justify-center rounded-full font-bold text-white`}
        style={{ backgroundColor: selected ? "rgba(255,255,255,0.22)" : color }}
      >
        {icon || initials(name)}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className={`truncate ${small ? "text-sm" : ""} ${hasUnread ? "font-bold" : "font-semibold"}`}>{name}</h3>
          <span
            className={`shrink-0 text-[11px] ${selected ? "text-white/70" : hasUnread ? "font-semibold text-[var(--accent-ink)]" : "text-muted"}`}
          >
            {chat.time}
          </span>
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <p className={`truncate text-xs ${selected ? "text-white/80" : hasUnread ? "text-foreground" : "text-muted"}`}>
            {chat.message || "No messages yet"}
          </p>
          {hasUnread && (
            <span className="min-w-[20px] shrink-0 rounded-full bg-primary px-1.5 py-0.5 text-center text-[11px] font-bold text-white">
              {chat.unread}
            </span>
          )}
        </div>
      </div>
    </button>
  );
}

function TabButton({ active, onClick, count, children }: { active: boolean; onClick: () => void; count: number; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg py-2 text-sm font-medium transition-colors ${
        active ? "bg-primary text-white shadow-sm" : "text-muted-foreground hover:bg-foreground/5"
      }`}
    >
      {children}
      {count > 0 && (
        <span className={`rounded-full px-1.5 text-[11px] font-bold ${active ? "bg-white/25" : "bg-[var(--accent-soft)] text-[var(--accent-ink)]"}`}>
          {count}
        </span>
      )}
    </button>
  );
}

function BarItem({
  active,
  onClick,
  href,
  label,
  count = 0,
  children,
}: {
  active?: boolean;
  onClick?: () => void;
  href?: string;
  label: string;
  count?: number;
  children: React.ReactNode;
}) {
  const cls = `relative flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium ${
    active ? "text-[var(--accent-ink)]" : "text-muted"
  }`;
  const inner = (
    <>
      <span className={`flex h-7 w-12 items-center justify-center rounded-full ${active ? "bg-[var(--accent-soft)]" : ""}`}>{children}</span>
      {label}
      {count > 0 && (
        <span className="absolute right-[calc(50%-22px)] top-1 min-w-[16px] rounded-full bg-primary px-1 text-center text-[10px] font-bold leading-4 text-white">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </>
  );
  if (href)
    return (
      <Link href={href} className={cls}>
        {inner}
      </Link>
    );
  return (
    <button type="button" onClick={onClick} className={`${cls} cursor-pointer`} aria-current={active ? "page" : undefined}>
      {inner}
    </button>
  );
}

function MenuLink({ href, icon, label }: { href: string; icon: React.ReactNode; label: string }) {
  return (
    <Link href={href} className="flex items-center gap-4 rounded-xl p-3 transition-colors hover:bg-foreground/5">
      <span className="text-[var(--accent-ink)]">{icon}</span>
      <span className="font-medium">{label}</span>
    </Link>
  );
}

function MenuCopy({ title, detail, onClick }: { title: string; detail: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full cursor-pointer items-center gap-4 rounded-xl p-3 text-left transition-colors hover:bg-foreground/5"
    >
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{title}</span>
        <span className="block truncate text-xs text-muted">{detail}</span>
      </span>
      <Copy className="h-5 w-5 shrink-0 text-[var(--accent-ink)]" />
    </button>
  );
}

function SheetItem({
  icon,
  title,
  detail,
  onClick,
  href,
}: {
  icon: React.ReactNode;
  title: string;
  detail: string;
  onClick?: () => void;
  href?: string;
}) {
  const cls = "flex w-full cursor-pointer items-center gap-3 rounded-2xl p-3 text-left transition-colors hover:bg-foreground/5";
  const inner = (
    <>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-ink)]">{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-xs text-muted">{detail}</span>
      </span>
    </>
  );
  if (href)
    return (
      <Link href={href} className={cls}>
        {inner}
      </Link>
    );
  return (
    <button type="button" onClick={onClick} className={cls}>
      {inner}
    </button>
  );
}
