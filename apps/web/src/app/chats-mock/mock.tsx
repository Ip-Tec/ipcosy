"use client";
import { useEffect, useRef, useState } from "react";
import { Sidebar } from "@/components/chat/sidebar";
import { ChatView } from "@/components/chat/chat-view";
import { GroupSettingsModal } from "@/components/chat/modals/group-settings-modal";
import { CreateGroupModal } from "@/components/chat/modals/create-group-modal";
import { JoinGroupModal } from "@/components/chat/modals/join-group-modal";
import { DeleteConfirmationModal } from "@/components/chat/modals/delete-confirmation-modal";

const chats = [
  { id: "g1", name: "Ip-Tec clients", isGroup: true, message: "Ada: I'll send the brief tonight", time: "10:42", unread: 3 },
  { id: "d1", name: "Chinedu Okafor", isGroup: false, message: "Did the payment go through?", time: "09:15", unread: 1 },
  { id: "a1", name: "Anonymous", isGroup: false, type: "ANONYMOUS", message: "I've always admired your work, honestly", time: "08:02", unread: 2 },
  { id: "a2", name: "Anonymous", isGroup: false, type: "ANONYMOUS", message: "Can you teach me Python?", time: "Mon", unread: 0 },
  { id: "d2", name: "Blessing", isGroup: false, message: "Thanks!", time: "Yesterday", unread: 0 },
  { id: "g2", name: "NYSC Onitsha 2023 batch and friends of friends who never leave", isGroup: true, message: "Tunde: who is coming on Saturday? We need a headcount before Friday", time: "Sun", unread: 0 },
];
const longUrl = "https://example.com/a/very/long/path/that/should/wrap/and/not/push/the/page/wider/than/the/phone";
const groupMessages = [
  { id: "m1", sender: "them", text: "Morning all. The client wants the site live by Friday.", time: "09:01", createdAt: new Date(Date.now() - 7200e3).toISOString() },
  { id: "m2", sender: "me", text: "Fine by me. I'll push the fix tonight after 6pm.", time: "09:04", createdAt: new Date(Date.now() - 7000e3).toISOString() },
  { id: "m3", sender: "them", text: `Here is the staging link: ${longUrl}`, time: "09:30", createdAt: new Date(Date.now() - 3600e3).toISOString(), metadata: { deviceType: "Mobile", deviceOS: "Android", browser: "Chrome", city: "Lagos", country: "Nigeria" } },
  { id: "m4", sender: "them", text: "I'll send the brief tonight", time: "10:42", createdAt: new Date(Date.now() - 600e3).toISOString() },
];
const anonMessages = [
  { id: "x1", sender: "them", isAnonymous: true, text: "I've always admired your work, honestly", time: "08:02", createdAt: new Date(Date.now() - 9000e3).toISOString() },
  { id: "x2", sender: "me", text: "Thank you, that means a lot.", time: "08:10", createdAt: new Date(Date.now() - 8000e3).toISOString() },
];
const groupInfo = { id: "g1", isGroup: true, name: "Ip-Tec clients", description: "Client work, deadlines and invoices. Keep it short.", myRole: "OWNER", myUserId: "me", isPublic: false, isJoinCodePrivate: false,
  joinCode: "ABC123", joinCodeExpiresAt: new Date(Date.now() + 7 * 864e5).toISOString(),
  participants: [{ id: "p1", userId: "me", username: "MEXYZ", role: "OWNER" }, { id: "p2", userId: "u2", username: "U2QRT", role: "ADMIN" }, { id: "p3", userId: "u3", username: "U3KLM", role: "MEMBER" }, { id: "p4", userId: "u4", username: "U4ABC", role: "MEMBER" }] };
const anonInfo = { isGroup: false, name: "Anonymous", myRole: "MEMBER", participants: [{ userId: "me", username: "ip" }, { userId: "u9", username: "Anonymous" }] };

if (typeof window !== "undefined" && !(window as unknown as { __mock?: boolean }).__mock) {
  (window as unknown as { __mock?: boolean }).__mock = true;
  const real = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith("/api") && !url.includes(location.host + "/api")) return real(input, init);
    if (url.includes("/api/auth")) return real(input, init);
    return new Response(JSON.stringify(url.includes("/api/storage") ? { isPremium: false } : { ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
}

export function MockChats() {
  const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const open = params.get("open");
  const [selectedChat, setSelectedChat] = useState<string | null>(open === "anon" ? "a1" : open ? "g1" : null);
  const [messages, setMessages] = useState<any[]>([]);
  const [inputText, setInputText] = useState("");
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isAnonymous, setIsAnonymous] = useState(params.get("anon") === "1");
  const scrollRef = useRef<HTMLDivElement>(null);
  const sheet = params.get("sheet");
  const [showInfo, setShowInfo] = useState(sheet === "info" || sheet === "delete");
  const [showCreate, setShowCreate] = useState(sheet === "create");
  const [showJoin, setShowJoin] = useState(sheet === "join");
  const [showDelete, setShowDelete] = useState(sheet === "delete");
  const [groupName, setGroupName] = useState("");
  const [code, setCode] = useState("");
  useEffect(() => {
    if (params.get("theme") === "dark") {
      localStorage.setItem("theme", "dark");
      document.documentElement.setAttribute("data-theme", "dark");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    setMessages(selectedChat === "a1" ? anonMessages : selectedChat ? groupMessages : []);
  }, [selectedChat]);
  const info = selectedChat === "a1" ? anonInfo : selectedChat ? groupInfo : null;
  const user = { id: "me", username: "ip", referralCode: "IPREF" };
  return (
    <div className="flex h-[100dvh] overflow-hidden bg-background text-foreground font-sans">
      <Sidebar isMenuOpen={isMenuOpen} setIsMenuOpen={setIsMenuOpen} user={user} session={{ user }} chats={chats} selectedChat={selectedChat} setSelectedChat={setSelectedChat}
        isLoadingChats={false} status="authenticated" setShowJoinGroup={setShowJoin} setShowCreateGroup={setShowCreate} isPremium={false} />
      <ChatView selectedChat={selectedChat} setSelectedChat={setSelectedChat} selectedChatInfo={info} messages={messages} isLoadingMessages={false}
        inputText={inputText} setInputText={setInputText} handleSend={async () => { setInputText(""); return true; }} typingUser={selectedChat === "g1" ? "ada" : null}
        setShowGroupSettings={setShowInfo} status="authenticated" user={user} theme={undefined} alias="ip" scrollRef={scrollRef} chats={chats} isLoadingChats={false}
        setMessages={setMessages} isAnonymous={isAnonymous} setIsAnonymous={setIsAnonymous} />
      <GroupSettingsModal show={showInfo} setShow={setShowInfo} selectedChatInfo={info || groupInfo} handleToggleJoinCodePrivacy={() => {}} handleDeleteGroup={() => setShowDelete(true)} handlePromoteAdmin={() => {}} myUserId="" />
      <CreateGroupModal show={showCreate} setShow={setShowCreate} newGroupName={groupName} setNewGroupName={setGroupName} handleCreateGroup={() => setShowCreate(false)} isCreatingGroup={false} />
      <JoinGroupModal show={showJoin} setShow={setShowJoin} joinCodeInput={code} setJoinCodeInput={setCode} handleJoinGroup={() => setShowJoin(false)} isPremium={false} />
      <DeleteConfirmationModal show={showDelete} setShow={setShowDelete} selectedChatInfo={info || groupInfo} confirmDeleteGroup={() => setShowDelete(false)} isDeleting={false} />
    </div>
  );
}
