export type InboxFilterTab = "mine" | "waiting" | "unassigned" | "all" | "resolved" | "sla";

export type ChannelFilter = "" | "whatsapp_baileys" | "livechat";

export interface ConversationItem {
  id: string;
  tenantId?: string;
  channelAccountId: string;
  contactId: string;
  externalThreadId: string;
  status: string;
  priority: string;
  assignedAgentId: string | null;
  teamId: string | null;
  aiPersonaId: string | null;
  unreadCount: number;
  botPaused: boolean;
  lastMessageAt: string;
  lastMessagePreview: string;
  lastDirection: string;
  attributionJson?: string | null;
  channelType?: string;
  channelName?: string;
  contactName?: string | null;
  contactChatId?: string | null;
  contactNotes?: string | null;
  contactTrustLevel?: number;
  contactAiLockedUntil?: string | null;
  contactViolationCount?: number;
  assignedAgentName?: string | null;
  waitingStatus?: string | null;
  waitingSince?: string | null;
  createdAt?: string | null;
  firstResponseAt?: string | null;
  operatorHandledAt?: string | null;
  resolvedAt?: string | null;
}

export interface InboxMessageItem {
  id: string;
  tenantId?: string;
  direction: string;
  chatId?: string;
  body: string;
  type: string;
  status?: string | null;
  messageId?: string | null;
  mediaUrl?: string | null;
  mimetype?: string | null;
  senderType?: string | null;
  senderUserId?: string | null;
  senderName?: string | null;
  senderEmail?: string | null;
  senderRole?: string | null;
  isInternalNote?: boolean;
  externalMessageId?: string | null;
  createdAt: string;
}

export interface CannedResponseItem {
  id: string;
  shortcut: string;
  title: string;
  body: string;
  scope?: "shared" | "personal" | string;
  createdBy?: string | null;
  authorName?: string | null;
  channelTypesJson?: string;
}

export interface CannedResponsePermissions {
  canViewAll: boolean;
  canPublishShared: boolean;
  canManageAny: boolean;
}

export interface AgentOption {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface PeerPresence {
  userId: string;
  userName: string;
  conversationId: string;
  mode: "focus" | "typing";
  updatedAt: number;
}
