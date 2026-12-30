export type MessagePayload = {
  /** Display-only id; the server never trusts it for identity. */
  visitorId?: string;
  /** Signed ticket from /api/socket/token that proves who is connected. */
  token?: string;
  text?: string;
  fileUrl?: string;
  type?: "chat" | "typing" | "identify";
  chatId?: string;
  targetUserId?: string;
  isAnonymous?: boolean;
};

export type ServerEvent =
  | { type: "echo"; data: MessagePayload }
  | { type: "error"; message: string }
  | { type: "typing"; visitorId: string; isTyping: boolean; chatId?: string }
  | { type: "chat"; data: MessagePayload; chatId?: string };
