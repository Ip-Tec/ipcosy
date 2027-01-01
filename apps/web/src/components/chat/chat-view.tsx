"use client";
import { useAttachmentLimitText } from "./attachment-limits";

import { useState, useRef, useEffect } from "react";
import Image from "next/image";
import { ArrowLeft, Copy, Ghost, Info, SendHorizontal, Share2, Shield, Trash2, X } from "lucide-react";
import { ChatMuteButton } from "./chat-mute-button";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { AttachmentPicker } from "./attachment-picker";
import { SenderDetails } from "./sender-details";
import { CitySharing } from "./city-sharing";
import type { SharedCity } from "@/lib/shared-city";
import { AttachmentPreview } from "./attachment-preview";
import { AnonymousMessageCard } from "./anonymous-message-card";
import { EmptyState } from "@/components/empty-state";
import { DeleteMessageModal } from "./modals/delete-message-modal";
import { MessageCardModal } from "./modals/message-card-modal";
import { ANON_COLOR, colorFor, initials } from "./sidebar";
import { signIn } from "next-auth/react";

interface ChatViewProps {
  selectedChat: string | null;
  setSelectedChat: (chat: string | null) => void;
  selectedChatInfo: any;
  messages: any[];
  isLoadingMessages: boolean;
  inputText: string;
  setInputText: (text: string) => void;
  handleSend: (fileUrl?: string, sharedCity?: SharedCity | null) => Promise<boolean>;
  typingUser: string | null;
  setShowGroupSettings: (show: boolean) => void;
  status: string;
  user: any;
  theme: string | undefined;
  alias: string;
  scrollRef: any;
  chats: any[];
  isLoadingChats: boolean;
  currentChat?: any;
  setMessages: (messages: any[] | ((prev: any[]) => any[])) => void;
  isAnonymous: boolean;
  setIsAnonymous: (val: boolean) => void;
}

export function ChatView({
  selectedChat,
  setSelectedChat,
  selectedChatInfo,
  messages,
  isLoadingMessages,
  inputText,
  setInputText,
  handleSend,
  typingUser,
  setShowGroupSettings,
  status,
  user,
  alias,
  scrollRef,
  chats,
  isLoadingChats,
  setMessages,
  isAnonymous,
  setIsAnonymous,
}: ChatViewProps) {
  const limitText = useAttachmentLimitText();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [isUploading, setIsUploading] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [sharedCity, setSharedCity] = useState<SharedCity | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [showExtras, setShowExtras] = useState(false);
  const [activeMsg, setActiveMsg] = useState<any>(null);
  useEffect(() => {
    setPendingAttachment(null);
    setIsUploading(false);
    setSharedCity(null);
    setIsLocating(false);
    setActiveMsg(null);
  }, [selectedChat]);

  const canSend = !isSending && !isLocating && !isUploading && (!!inputText.trim() || !!pendingAttachment);
  const sendMessage = async () => {
    if (!canSend) return;
    setIsSending(true);
    try {
      if (await handleSend(pendingAttachment || undefined, sharedCity)) {
        setPendingAttachment(null);
        setSharedCity(null);
      }
    } finally {
      setIsSending(false);
    }
  };

  const currentChat = chats.find((c) => c.id === selectedChat);
  const isAnonChat = currentChat?.type === "ANONYMOUS";

  const getChatDisplayName = () => {
    if (selectedChat === "mvp-lobby") return "Public Lobby";
    if (!selectedChatInfo) return currentChat?.name || "Chat";
    if (selectedChatInfo.isGroup) return selectedChatInfo.name || "Group Chat";
    if (selectedChatInfo.participants && selectedChatInfo.participants.length > 0) {
      const other = selectedChatInfo.participants.find((p: any) => p.userId !== user?.id);
      if (other) return other.username || other.name || "Anonymous";
    }
    return selectedChatInfo.name || "Chat";
  };
  const chatDisplayName = getChatDisplayName();

  const memberCount = Array.isArray(selectedChatInfo?.participants) ? selectedChatInfo.participants.length : 0;
  const subtitle =
    selectedChat === "mvp-lobby"
      ? "Open to everyone"
      : isAnonChat
        ? "Anonymous chat, names hidden"
        : selectedChatInfo?.isGroup
          ? memberCount > 0
            ? `${memberCount} ${memberCount === 1 ? "member" : "members"}`
            : "Group"
          : "";

  useEffect(() => {
    if (inputText === "" && textareaRef.current) textareaRef.current.style.height = "auto";
  }, [inputText]);

  const handleInputResize = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const target = e.target;
    target.style.height = "auto";
    target.style.height = `${Math.min(target.scrollHeight, 140)}px`;
    setInputText(target.value);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [messageToDelete, setMessageToDelete] = useState<string | null>(null);
  const [showCardModal, setShowCardModal] = useState(false);
  const [selectedMessageForCard, setSelectedMessageForCard] = useState<any>(null);

  const handleDeleteClick = (messageId: string) => {
    setMessageToDelete(messageId);
    setShowDeleteModal(true);
  };

  const handleShareClick = (msg: any) => {
    setSelectedMessageForCard(msg);
    setShowCardModal(true);
  };

  const handleConfirmDelete = async () => {
    if (!messageToDelete) return;
    setShowDeleteModal(false);
    try {
      const res = await fetch("/api/messages/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId: messageToDelete }),
      });
      if (res.ok) {
        setMessages((prev) => prev.filter((m) => m.id !== messageToDelete));
        toast.success("Message deleted");
        setMessageToDelete(null);
      } else {
        const data = await res.json();
        toast.error(data.error || "Failed to delete message");
      }
    } catch (error) {
      console.error("Delete error:", error);
      toast.error("Failed to delete message");
    }
  };

  const handleJoin = async () => {
    const code = selectedChatInfo?.joinCode;
    if (!code) return;
    try {
      const res = await fetch("/api/groups/join-via-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success("Joined group!");
        window.location.reload();
      } else {
        toast.error(data.error || "Failed to join");
      }
    } catch {
      toast.error("Error joining group");
    }
  };

  const goBack = () => {
    if (history.state?.ipcosyChatOpen && history.length > 1) history.back();
    else setSelectedChat(null);
  };

  const copyText = (text: string) =>
    navigator.clipboard.writeText(text).then(
      () => toast.success("Copied"),
      () => toast.error("Couldn't copy"),
    );

  const headerColor = isAnonChat ? ANON_COLOR : colorFor(chatDisplayName || "");

  return (
    <div
      className={`relative h-full min-h-0 min-w-0 flex-1 flex-col bg-background ${
        !selectedChat && chats.length === 0 ? "flex" : !selectedChat ? "hidden md:flex" : "flex"
      }`}
    >
      {selectedChat ? (
        <>
          {/* Header */}
          <div className="z-10 flex items-center gap-2 border-b border-border bg-sidebar px-2 py-2 md:gap-3 md:px-3">
            <button
              type="button"
              onClick={goBack}
              aria-label="Back to chats"
              className="cursor-pointer touch-manipulation rounded-full p-2 transition-colors hover:bg-foreground/5 md:hidden"
            >
              <ArrowLeft className="h-6 w-6" />
            </button>
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
              style={{ backgroundColor: headerColor }}
            >
              {selectedChat === "mvp-lobby" ? "L" : isAnonChat ? <Ghost className="h-5 w-5" /> : initials(chatDisplayName)}
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="truncate font-bold leading-tight">{chatDisplayName}</h2>
              {subtitle && <p className="truncate text-xs text-muted">{subtitle}</p>}
            </div>
            {selectedChat !== "mvp-lobby" && selectedChatInfo?.myRole && selectedChatInfo?.id === selectedChat && (
              <ChatMuteButton key={selectedChat} chatId={selectedChat} initial={selectedChatInfo.myMute ?? null} />
            )}
            {selectedChat !== "mvp-lobby" && selectedChatInfo?.myRole && (
              <button
                type="button"
                onClick={() => setShowGroupSettings(true)}
                className="cursor-pointer rounded-full p-2 text-muted transition-colors hover:bg-foreground/5"
                aria-label="Chat details and settings"
              >
                <Info className="h-5 w-5" />
              </button>
            )}
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="no-scrollbar relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-background px-3 py-4">
            <div className="relative mx-auto max-w-3xl space-y-2">
              <div className="mb-4 flex justify-center">
                <div className="max-w-xs rounded-2xl bg-foreground/[0.06] px-4 py-2 text-center text-[11px] text-muted">
                  Anonymous mode hides your name in the chat. Files can still contain identifying details. Tap a message for more.
                </div>
              </div>

              {isLoadingMessages && (
                <div className="space-y-4">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className={`flex flex-col ${i % 2 === 0 ? "items-end" : "items-start"}`}>
                      <Skeleton className={`h-12 w-[60%] rounded-2xl ${i % 2 === 0 ? "rounded-tr-none" : "rounded-tl-none"}`} />
                    </div>
                  ))}
                </div>
              )}

              {messages.map((msg, idx) => {
                const isAnonymousMessage =
                  msg.isAnonymous ||
                  (msg.sender === "them" &&
                    msg.text &&
                    (selectedChatInfo?.name === "Anonymous Messages" || msg.alias === "Anonymous"));

                const lastSeenAt = currentChat?.lastSeenAt;
                const isUnread = msg.sender === "them" && lastSeenAt && new Date(msg.createdAt) > new Date(lastSeenAt);
                const showUnreadBar =
                  isUnread && (idx === 0 || !(new Date(messages[idx - 1].createdAt) > new Date(lastSeenAt)));
                const mine = msg.sender === "me";

                return (
                  <div key={idx} className="space-y-2">
                    {showUnreadBar && (
                      <div className="my-5 flex items-center gap-3">
                        <div className="h-px flex-1 bg-[var(--accent-soft)]" />
                        <span className="rounded-full bg-[var(--accent-soft)] px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-[var(--accent-ink)]">
                          New messages
                        </span>
                        <div className="h-px flex-1 bg-[var(--accent-soft)]" />
                      </div>
                    )}

                    {isAnonymousMessage ? (
                      <div className="mb-4 flex w-full justify-start">
                        <AnonymousMessageCard
                          content={msg.text}
                          time={msg.time}
                          username={user?.username || "You"}
                          metadata={msg.metadata}
                          fileUrl={msg.fileUrl}
                        />
                      </div>
                    ) : (
                      <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => setActiveMsg(msg)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setActiveMsg(msg);
                            }
                          }}
                          aria-label="Message options"
                          className={`relative min-w-0 max-w-[85%] cursor-pointer overflow-hidden rounded-[18px] px-3 py-2 shadow-sm transition-[filter] active:brightness-95 ${
                            mine
                              ? "rounded-tr-[4px] bg-primary text-white"
                              : "rounded-tl-[4px] border border-border bg-sidebar text-foreground"
                          }`}
                        >
                          {msg.fileUrl && (
                            <div className="mb-2" onClick={(e) => e.stopPropagation()}>
                              <AttachmentPreview url={msg.fileUrl} />
                            </div>
                          )}
                          {msg.text && <p className="whitespace-pre-wrap break-words text-[14px] leading-[1.4] [overflow-wrap:anywhere]">{msg.text}</p>}
                          <div className="mt-1 flex items-center justify-end gap-1">
                            {msg.metadata && <Shield className={`h-3 w-3 ${mine ? "text-white/70" : "text-muted"}`} aria-label="Sender details available" />}
                            <span className={`text-[10px] font-medium ${mine ? "text-white/70" : "text-muted"}`}>{msg.time}</span>
                            {mine && <span className="text-[10px] text-white/80">✓✓</span>}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {typingUser && (
                <div className="flex justify-start">
                  <div className="flex items-center gap-2 rounded-2xl rounded-bl-sm border border-border bg-sidebar px-4 py-2 text-xs italic text-foreground shadow-sm">
                    <span className="flex gap-1">
                      <span className="h-1 w-1 animate-bounce rounded-full bg-muted [animation-delay:-0.3s]" />
                      <span className="h-1 w-1 animate-bounce rounded-full bg-muted [animation-delay:-0.15s]" />
                      <span className="h-1 w-1 animate-bounce rounded-full bg-muted" />
                    </span>
                    Someone is typing…
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Composer or join */}
          {selectedChatInfo?.myRole ? (
            <div className="border-t border-border bg-sidebar pb-[env(safe-area-inset-bottom)]">
              {pendingAttachment && (
                <div className="mx-auto w-full max-w-4xl px-3 pt-3">
                  <div className="relative max-w-sm">
                    <AttachmentPreview url={pendingAttachment} />
                    <button
                      type="button"
                      aria-label="Remove attachment"
                      onClick={() => setPendingAttachment(null)}
                      className="absolute right-2 top-2 rounded-full border border-border bg-sidebar p-1 shadow"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <p className="py-2 text-xs text-muted-foreground">Ready to send. Add a message below or remove this file.</p>
                </div>
              )}
              {isAnonymous && (
                <p className="mx-auto flex w-full max-w-4xl items-center gap-1.5 px-4 pt-2 text-[11px] font-semibold" style={{ color: ANON_COLOR }}>
                  <Shield className="h-3 w-3" style={{ fill: ANON_COLOR }} /> Sending anonymously. Your name is hidden.
                </p>
              )}
              <div className="mx-auto flex w-full max-w-4xl items-end gap-1 px-2 py-2">
                <div className="shrink-0 pb-1 text-muted">
                  <AttachmentPicker key={selectedChat} compact onUploaded={setPendingAttachment} onBusyChange={setIsUploading} disabled={!!pendingAttachment} />
                </div>
                <button
                  type="button"
                  onClick={() => setIsAnonymous(!isAnonymous)}
                  className="mb-1 shrink-0 cursor-pointer rounded-full p-2 transition-colors hover:bg-foreground/5"
                  style={isAnonymous ? { color: ANON_COLOR, backgroundColor: `${ANON_COLOR}1f` } : undefined}
                  title={isAnonymous ? "Anonymous mode is on" : "Anonymous mode is off"}
                  aria-label="Anonymous mode"
                  aria-pressed={isAnonymous}
                >
                  <Shield className={`h-5 w-5 ${isAnonymous ? "" : "text-muted"}`} style={isAnonymous ? { fill: ANON_COLOR } : undefined} />
                </button>
                <textarea
                  ref={textareaRef}
                  value={inputText}
                  onChange={handleInputResize}
                  onKeyDown={handleKeyDown}
                  onFocus={() => setShowExtras(false)}
                  placeholder={isAnonymous ? "Send anonymously…" : "Message"}
                  rows={1}
                  className="no-scrollbar max-h-[140px] min-w-0 flex-1 resize-none overflow-y-auto rounded-2xl border bg-background px-4 py-2.5 text-[15px] placeholder:text-muted focus:outline-none focus:ring-2"
                  style={
                    {
                      borderColor: isAnonymous ? `${ANON_COLOR}66` : "var(--border)",
                      "--tw-ring-color": isAnonymous ? `${ANON_COLOR}33` : "var(--accent-soft)",
                    } as React.CSSProperties
                  }
                />
                <button
                  type="button"
                  onClick={sendMessage}
                  aria-label="Send message"
                  disabled={!canSend}
                  className={`mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-all ${
                    canSend ? "cursor-pointer bg-primary text-white shadow-md active:scale-95" : "cursor-default text-muted opacity-50"
                  }`}
                >
                  <SendHorizontal className="h-5 w-5" />
                </button>
              </div>
              <div className="mx-auto w-full max-w-4xl px-3 pb-2">
                <button
                  type="button"
                  onClick={() => setShowExtras(!showExtras)}
                  aria-expanded={showExtras}
                  className="text-[11px] font-medium text-muted underline-offset-2 hover:underline"
                >
                  {showExtras ? "Hide file limits and city sharing" : sharedCity ? `City sharing on: ${sharedCity.city}` : "File limits and city sharing"}
                </button>
                {showExtras && (
                  <div className="space-y-1 pt-1">
                    <p className="text-[11px] text-muted-foreground">{limitText}</p>
                    <CitySharing key={selectedChat} value={sharedCity} onChange={setSharedCity} onBusyChange={setIsLocating} disabled={isSending} />
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 border-t border-border bg-sidebar p-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
              <p className="text-center text-sm font-medium text-muted-foreground">Only members can send messages in this group.</p>
              {status === "unauthenticated" ? (
                <button
                  type="button"
                  onClick={() => signIn("google")}
                  className="rounded-2xl bg-foreground px-8 py-3 text-sm font-bold text-background shadow-lg transition-all hover:opacity-90"
                >
                  Sign in to join
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleJoin}
                  className="rounded-2xl bg-primary px-8 py-3 text-sm font-bold text-white shadow-lg transition-all hover:opacity-90"
                >
                  Join group
                </button>
              )}
            </div>
          )}
        </>
      ) : isLoadingMessages || isLoadingChats ? (
        <div className="flex h-full items-center justify-center">
          <Skeleton className="h-64 w-full max-w-sm rounded-[2rem]" />
        </div>
      ) : chats.length > 0 ? (
        <div className="flex h-full flex-col items-center justify-center bg-background p-8 text-center">
          <div className="relative mb-6 h-28 w-28 opacity-30 grayscale">
            <Image src="/logo.png" alt="" fill className="object-contain" />
          </div>
          <h2 className="mb-2 text-xl font-bold">Pick a chat</h2>
          <p className="max-w-[220px] text-sm text-muted">Choose one from the list to start messaging.</p>
        </div>
      ) : (
        <EmptyState username={alias} />
      )}

      {/* Message actions */}
      {activeMsg && (
        <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center" role="dialog" aria-modal="true" aria-label="Message options">
          <div className="absolute inset-0 bg-black/40" onClick={() => setActiveMsg(null)} />
          <div className="relative max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-border bg-sidebar p-3 pb-[calc(12px+env(safe-area-inset-bottom))] text-foreground shadow-2xl md:rounded-3xl md:pb-3">
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-foreground/20 md:hidden" />
            {activeMsg.text && (
              <p className="mx-2 mb-2 line-clamp-3 rounded-2xl [overflow-wrap:anywhere] bg-foreground/[0.06] px-3 py-2 text-sm text-muted-foreground">{activeMsg.text}</p>
            )}
            <ActionRow
              icon={<Share2 className="h-5 w-5" />}
              label="Share as a card"
              onClick={() => {
                const m = activeMsg;
                setActiveMsg(null);
                handleShareClick(m);
              }}
            />
            {activeMsg.text && (
              <ActionRow
                icon={<Copy className="h-5 w-5" />}
                label="Copy text"
                onClick={() => {
                  copyText(activeMsg.text);
                  setActiveMsg(null);
                }}
              />
            )}
            {activeMsg.metadata && (
              <div className="mx-1 my-1 rounded-2xl border border-border px-2">
                <SenderDetails metadata={activeMsg.metadata} />
              </div>
            )}
            {activeMsg.sender === "me" && activeMsg.id && (
              <ActionRow
                icon={<Trash2 className="h-5 w-5" />}
                label="Delete for everyone"
                danger
                onClick={() => {
                  const id = activeMsg.id;
                  setActiveMsg(null);
                  handleDeleteClick(id);
                }}
              />
            )}
          </div>
        </div>
      )}

      <DeleteMessageModal
        show={showDeleteModal}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          setShowDeleteModal(false);
          setMessageToDelete(null);
        }}
      />

      <MessageCardModal show={showCardModal} onClose={() => setShowCardModal(false)} message={selectedMessageForCard} username={alias || "User"} />
    </div>
  );
}

function ActionRow({ icon, label, onClick, danger }: { icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full cursor-pointer items-center gap-3 rounded-2xl p-3 text-left text-sm font-semibold transition-colors ${
        danger ? "text-red-500 hover:bg-red-500/10" : "hover:bg-foreground/5"
      }`}
    >
      <span className={danger ? "" : "text-[var(--accent-ink)]"}>{icon}</span>
      {label}
    </button>
  );
}
