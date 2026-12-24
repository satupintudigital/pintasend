export interface GatewaySession {
  id: string;
  name: string;
  status: string;
  phone: string | null;
  pushName: string | null;
  connectedAt: string | null;
  lastActive: string | null;
  createdAt: string;
  updatedAt: string;
  lastError: string | null;
  restriction?: { kind: string; code: string; expiresAt: string | null } | null;
  engineLoaded: boolean;
}

export interface GatewayQr {
  qrCode: string;
  status: string;
}

export interface GatewaySendResult {
  messageId?: string;
  id?: string;
  status?: string;
  [key: string]: unknown;
}

export type GatewayMediaType = "image" | "video" | "audio" | "document" | "sticker";

export interface GatewayWebhook {
  id: string;
  url: string;
  events: string[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GatewayTemplate {
  id: string;
  name: string;
  header: string | null;
  body: string;
  footer: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GatewayGroupSummary {
  id: string;
  name: string;
  participantsCount?: number;
  isAdmin?: boolean;
  linkedParentJID?: string | null;
}
