import { query, queryOne } from "./db";
import { gateway } from "./gateway";
import { insertMessageLog } from "./messageStore";
import { publishRealtimeEvent } from "./realtime/publisher";
import { uuidv7 } from "./uuidv7";
import { markWorkSignal } from "./workSignal";
import { kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import {
  formatOutreachSkipReason,
  getTenantOutreachSettings,
  loadPausedContactMap,
  recordOutreachSentBatch,
  type TenantOutreachSettings,
} from "./outreachGate";

const POLL_DISPATCH_CACHE_TTL_S = 3600;

interface PollDispatchMapping {
  id: string;
  pollTemplateId: string;
}

function pollDispatchCacheKey(tenantId: string, pollMessageId: string): string {
  return `poll:dispatch:${tenantId}:${pollMessageId}`;
}

async function cachePollDispatchMapping(
  tenantId: string,
  pollMessageId: string | null | undefined,
  dispatch: PollDispatchMapping,
): Promise<void> {
  if (!pollMessageId) return;
  try {
    await kvPutRaw(
      pollDispatchCacheKey(tenantId, pollMessageId),
      JSON.stringify({ v: dispatch, ts: Date.now() }),
      POLL_DISPATCH_CACHE_TTL_S,
    );
  } catch {
    // Best-effort — cache miss berikutnya akan mengisi ulang dari Neon.
  }
}

export interface PollTemplateRecord {
  id: string;
  tenantId: string;
  title: string;
  question: string;
  options: string[];
  allowMultipleAnswers: boolean;
  isActive: boolean;
  autoSendOnResolve: boolean;
  autoSendDelayMin: number;
  scheduledAt: string | null;
  scheduleTargetGroupId: string | null;
  scheduleDeviceId: string | null;
  scheduleStatus: string;
  createdAt: string;
  updatedAt: string;
  sentCount?: number;
  voterCount?: number;
  responseRate?: number;
}

export interface PollTallyResult {
  sentCount: number;
  voterCount: number;
  responseRate: number;
  options: Array<{ option: string; count: number; percent: number }>;
}

export interface PollVoterRow {
  id: string;
  voterId: string;
  chatId: string;
  selectedOptions: string[];
  votedAt: string;
}

export function parsePollOptions(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      .map((x) => x.trim().slice(0, 100))
      .slice(0, 12);
  } catch {
    return [];
  }
}

export function computePollTally(
  options: string[],
  sentCount: number,
  votes: Array<{ selectedOptions: string[] }>,
): PollTallyResult {
  const counts = new Map<string, number>();
  for (const opt of options) counts.set(opt, 0);

  let voterCount = 0;
  for (const v of votes) {
    if (!Array.isArray(v.selectedOptions) || v.selectedOptions.length === 0) continue;
    voterCount += 1;
    for (const chosen of v.selectedOptions) {
      if (counts.has(chosen)) {
        counts.set(chosen, (counts.get(chosen) ?? 0) + 1);
      }
    }
  }

  const responseRate =
    sentCount > 0 ? Math.min(100, Math.round((voterCount / sentCount) * 100)) : 0;

  return {
    sentCount,
    voterCount,
    responseRate,
    options: options.map((opt) => {
      const c = counts.get(opt) ?? 0;
      return {
        option: opt,
        count: c,
        percent: voterCount > 0 ? Math.round((c / voterCount) * 100) : 0,
      };
    }),
  };
}

function toIso(v: unknown): string | null {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "string") return v;
  return null;
}

export async function listPollTemplates(
  tenantId: string,
  onlyActive = false,
): Promise<PollTemplateRecord[]> {
  const rows = await query<{
    id: string;
    tenantId: string;
    title: string;
    question: string;
    optionsJson: string;
    allowMultipleAnswers: boolean;
    isActive: boolean;
    autoSendOnResolve: boolean;
    autoSendDelayMin: number;
    scheduledAt: Date | string | null;
    scheduleTargetGroupId: string | null;
    scheduleDeviceId: string | null;
    scheduleStatus: string;
    createdAt: Date | string;
    updatedAt: Date | string;
    sentCount: string | number | null;
    voterCount: string | number | null;
  }>(
    'SELECT pt.*, ' +
      '(SELECT COUNT(*) FROM "PollDispatch" pd WHERE pd."pollTemplateId" = pt.id AND pd.status = \'sent\') AS "sentCount", ' +
      '(SELECT COUNT(*) FROM "PollVote" pv WHERE pv."pollTemplateId" = pt.id AND pv."selectedOptionsJson" <> \'[]\') AS "voterCount" ' +
      'FROM "PollTemplate" pt WHERE pt."tenantId" = $1' +
      (onlyActive ? ' AND pt."isActive" = true' : "") +
      ' ORDER BY pt."updatedAt" DESC LIMIT 100',
    [tenantId],
  );

  const d1 = await getChatD1();
  const d1VoterCounts = d1
    ? await queryChatD1<{ pollTemplateId: string; c: number | string }>(
        'SELECT "pollTemplateId", COUNT(*) AS c FROM "PollVote" WHERE "tenantId" = ?1 AND "selectedOptionsJson" <> \'[]\' GROUP BY "pollTemplateId"',
        [tenantId],
        d1,
      )
        .then((counts) => new Map(counts.map((c) => [c.pollTemplateId, Number(c.c ?? 0) || 0])))
        .catch(() => null)
    : null;

  return rows.map((r) => {
    const sentCount = Number(r.sentCount ?? 0) || 0;
    const voterCount = d1VoterCounts
      ? (d1VoterCounts.get(r.id) ?? 0)
      : Number(r.voterCount ?? 0) || 0;
    return {
      id: r.id,
      tenantId: r.tenantId,
      title: r.title,
      question: r.question,
      options: parsePollOptions(r.optionsJson),
      allowMultipleAnswers: Boolean(r.allowMultipleAnswers),
      isActive: Boolean(r.isActive),
      autoSendOnResolve: Boolean(r.autoSendOnResolve),
      autoSendDelayMin: Number(r.autoSendDelayMin ?? 0) || 0,
      scheduledAt: toIso(r.scheduledAt),
      scheduleTargetGroupId: r.scheduleTargetGroupId ?? null,
      scheduleDeviceId: r.scheduleDeviceId ?? null,
      scheduleStatus: r.scheduleStatus || "idle",
      createdAt: toIso(r.createdAt) ?? "",
      updatedAt: toIso(r.updatedAt) ?? "",
      sentCount,
      voterCount,
      responseRate: sentCount > 0 ? Math.min(100, Math.round((voterCount / sentCount) * 100)) : 0,
    };
  });
}

export async function getPollTemplateById(
  tenantId: string,
  id: string,
): Promise<PollTemplateRecord | null> {
  const r = await queryOne<{
    id: string;
    tenantId: string;
    title: string;
    question: string;
    optionsJson: string;
    allowMultipleAnswers: boolean;
    isActive: boolean;
    autoSendOnResolve: boolean;
    autoSendDelayMin: number;
    scheduledAt: Date | string | null;
    scheduleTargetGroupId: string | null;
    scheduleDeviceId: string | null;
    scheduleStatus: string;
    createdAt: Date | string;
    updatedAt: Date | string;
  }>('SELECT * FROM "PollTemplate" WHERE id = $1 AND "tenantId" = $2 LIMIT 1', [id, tenantId]);
  if (!r) return null;
  return {
    id: r.id,
    tenantId: r.tenantId,
    title: r.title,
    question: r.question,
    options: parsePollOptions(r.optionsJson),
    allowMultipleAnswers: Boolean(r.allowMultipleAnswers),
    isActive: Boolean(r.isActive),
    autoSendOnResolve: Boolean(r.autoSendOnResolve),
    autoSendDelayMin: Number(r.autoSendDelayMin ?? 0) || 0,
    scheduledAt: toIso(r.scheduledAt),
    scheduleTargetGroupId: r.scheduleTargetGroupId ?? null,
    scheduleDeviceId: r.scheduleDeviceId ?? null,
    scheduleStatus: r.scheduleStatus || "idle",
    createdAt: toIso(r.createdAt) ?? "",
    updatedAt: toIso(r.updatedAt) ?? "",
  };
}

export async function createPollTemplate(input: {
  tenantId: string;
  title: string;
  question: string;
  options: string[];
  allowMultipleAnswers?: boolean;
  isActive?: boolean;
  autoSendOnResolve?: boolean;
  autoSendDelayMin?: number;
  scheduledAt?: string | null;
  scheduleTargetGroupId?: string | null;
  scheduleDeviceId?: string | null;
  createdByUserId?: string | null;
}): Promise<PollTemplateRecord> {
  const id = uuidv7();
  const cleanOpts = input.options.map((x) => x.trim().slice(0, 100)).filter(Boolean).slice(0, 12);
  const scheduledDate = input.scheduledAt ? new Date(input.scheduledAt) : null;
  const validSchedule =
    scheduledDate && !Number.isNaN(scheduledDate.getTime()) && input.scheduleTargetGroupId;

  await query(
    'INSERT INTO "PollTemplate" (id, "tenantId", title, question, "optionsJson", "allowMultipleAnswers", "isActive", ' +
      '"autoSendOnResolve", "autoSendDelayMin", "scheduledAt", "scheduleTargetGroupId", "scheduleDeviceId", "scheduleStatus", "createdByUserId") ' +
      "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)",
    [
      id,
      input.tenantId,
      input.title.trim(),
      input.question.trim().slice(0, 255),
      JSON.stringify(cleanOpts),
      Boolean(input.allowMultipleAnswers),
      input.isActive !== false,
      Boolean(input.autoSendOnResolve),
      Math.max(0, Math.min(10080, Math.trunc(Number(input.autoSendDelayMin ?? 0) || 0))),
      validSchedule ? scheduledDate.toISOString() : null,
      input.scheduleTargetGroupId || null,
      input.scheduleDeviceId || null,
      validSchedule ? "scheduled" : "idle",
      input.createdByUserId ?? null,
    ],
  );
  return (await getPollTemplateById(input.tenantId, id))!;
}

export async function getPollResults(
  tenantId: string,
  pollTemplateId: string,
): Promise<{ template: PollTemplateRecord; tally: PollTallyResult; voters: PollVoterRow[] } | null> {
  const template = await getPollTemplateById(tenantId, pollTemplateId);
  if (!template) return null;

  const d1 = await getChatD1();
  const [countRow, voteRows] = await Promise.all([
    queryOne<{ c: string | number }>(
      'SELECT COUNT(*) AS c FROM "PollDispatch" WHERE "tenantId" = $1 AND "pollTemplateId" = $2 AND status = \'sent\'',
      [tenantId, pollTemplateId],
    ),
    d1
      ? queryChatD1<{
          id: string;
          voterId: string;
          chatId: string;
          selectedOptionsJson: string;
          votedAt: Date | string;
        }>(
          'SELECT id, "voterId", "chatId", "selectedOptionsJson", "votedAt" FROM "PollVote" ' +
            'WHERE "tenantId" = ?1 AND "pollTemplateId" = ?2 ORDER BY "votedAt" DESC LIMIT 1000',
          [tenantId, pollTemplateId],
          d1,
        )
      : query<{
          id: string;
          voterId: string;
          chatId: string;
          selectedOptionsJson: string;
          votedAt: Date | string;
        }>(
          'SELECT id, "voterId", "chatId", "selectedOptionsJson", "votedAt" FROM "PollVote" ' +
            'WHERE "tenantId" = $1 AND "pollTemplateId" = $2 ORDER BY "votedAt" DESC LIMIT 1000',
          [tenantId, pollTemplateId],
        ),
  ]);

  const voters: PollVoterRow[] = voteRows.map((v) => {
    let selected: string[] = [];
    try {
      const p = JSON.parse(v.selectedOptionsJson);
      if (Array.isArray(p)) selected = p.filter((x): x is string => typeof x === "string");
    } catch {}
    return {
      id: v.id,
      voterId: v.voterId,
      chatId: v.chatId,
      selectedOptions: selected,
      votedAt: toIso(v.votedAt) ?? "",
    };
  });

  const sentCount = Number(countRow?.c ?? 0) || 0;
  const tally = computePollTally(template.options, sentCount, voters);
  return { template, tally, voters };
}

export async function recordPollDispatch(input: {
  tenantId: string;
  pollTemplateId: string;
  deviceId?: string | null;
  conversationId?: string | null;
  contactId?: string | null;
  chatId: string;
  pollMessageId?: string | null;
  sentByUserId?: string | null;
  status: "pending" | "sent" | "failed" | "skipped";
  scheduledFor?: Date | null;
}): Promise<string> {
  const id = uuidv7();
  await query(
    'INSERT INTO "PollDispatch" (id, "tenantId", "pollTemplateId", "deviceId", "conversationId", "contactId", "chatId", "pollMessageId", "sentByUserId", status, "scheduledFor", "sentAt") ' +
      "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)",
    [
      id,
      input.tenantId,
      input.pollTemplateId,
      input.deviceId ?? null,
      input.conversationId ?? null,
      input.contactId ?? null,
      input.chatId,
      input.pollMessageId ?? null,
      input.sentByUserId ?? null,
      input.status,
      input.scheduledFor ? input.scheduledFor.toISOString() : null,
      input.status === "sent" ? new Date().toISOString() : null,
    ],
  );
  if (input.pollMessageId) {
    await cachePollDispatchMapping(input.tenantId, input.pollMessageId, {
      id,
      pollTemplateId: input.pollTemplateId,
    });
  }
  return id;
}

export async function upsertPollVoteByMessageId(input: {
  tenantId: string;
  pollMessageId: string;
  voterId: string;
  chatId: string;
  selectedOptions: string[];
  votedAt?: Date;
}): Promise<boolean> {
  if (!input.pollMessageId) return false;

  let dispatch: PollDispatchMapping | null = null;
  const raw = await kvGetRaw(pollDispatchCacheKey(input.tenantId, input.pollMessageId));
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { v?: PollDispatchMapping; ts?: number };
      if (
        parsed?.v &&
        typeof parsed.v.id === "string" &&
        typeof parsed.v.pollTemplateId === "string" &&
        typeof parsed.ts === "number" &&
        Date.now() - parsed.ts < POLL_DISPATCH_CACHE_TTL_S * 1000
      ) {
        dispatch = parsed.v;
      }
    } catch {
      // Cache korup — fallback ke Neon.
    }
  }
  if (!dispatch) {
    dispatch =
      (await queryOne<PollDispatchMapping>(
        'SELECT id, "pollTemplateId" FROM "PollDispatch" WHERE "tenantId" = $1 AND "pollMessageId" = $2 LIMIT 1',
        [input.tenantId, input.pollMessageId],
      )) ?? null;
    if (!dispatch) return false;
    await cachePollDispatchMapping(input.tenantId, input.pollMessageId, dispatch);
  }

  const votedIso = (input.votedAt ?? new Date()).toISOString();
  const id = uuidv7();
  const selectedOptionsJson = JSON.stringify(input.selectedOptions);
  const d1 = await getChatD1();
  if (d1) {
    await queryChatD1(
      'INSERT INTO "PollVote" (id, "tenantId", "pollTemplateId", "dispatchId", "pollMessageId", "voterId", "chatId", "selectedOptionsJson", "votedAt", "updatedAt") ' +
        "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10) " +
        'ON CONFLICT ("pollTemplateId", "voterId") DO UPDATE SET ' +
        '"dispatchId" = excluded."dispatchId", "pollMessageId" = excluded."pollMessageId", ' +
        '"selectedOptionsJson" = excluded."selectedOptionsJson", "votedAt" = excluded."votedAt", "updatedAt" = excluded."updatedAt"',
      [
        id,
        input.tenantId,
        dispatch.pollTemplateId,
        dispatch.id,
        input.pollMessageId,
        input.voterId,
        input.chatId,
        selectedOptionsJson,
        votedIso,
        votedIso,
      ],
      d1,
    );
    return true;
  }
  await query(
    'INSERT INTO "PollVote" (id, "tenantId", "pollTemplateId", "dispatchId", "pollMessageId", "voterId", "chatId", "selectedOptionsJson", "votedAt") ' +
      "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) " +
      'ON CONFLICT ("pollTemplateId", "voterId") DO UPDATE SET ' +
      '"dispatchId" = EXCLUDED."dispatchId", "pollMessageId" = EXCLUDED."pollMessageId", ' +
      '"selectedOptionsJson" = EXCLUDED."selectedOptionsJson", "votedAt" = EXCLUDED."votedAt", "updatedAt" = NOW()',
    [
      id,
      input.tenantId,
      dispatch.pollTemplateId,
      dispatch.id,
      input.pollMessageId,
      input.voterId,
      input.chatId,
      selectedOptionsJson,
      votedIso,
    ],
  );
  return true;
}

export async function enqueueAutoResolvePolls(input: {
  tenantId: string;
  conversationId: string;
  chatId?: string | null;
  deviceId?: string | null;
}): Promise<number> {
  const templates = await query<{ id: string; autoSendDelayMin: number }>(
    'SELECT id, "autoSendDelayMin" FROM "PollTemplate" WHERE "tenantId" = $1 AND "isActive" = true AND "autoSendOnResolve" = true',
    [input.tenantId],
  );
  if (templates.length === 0) return 0;

  let resolvedChatId = input.chatId?.trim() || "";
  if (!resolvedChatId) {
    const conv = await queryOne<{ externalThreadId: string }>(
      'SELECT "externalThreadId" FROM "Conversation" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
      [input.conversationId, input.tenantId],
    );
    resolvedChatId = conv?.externalThreadId ?? "";
  }
  if (!resolvedChatId) return 0;

  let queued = 0;
  let earliestMs = Number.POSITIVE_INFINITY;
  for (const tpl of templates) {
    const existing = await queryOne<{ id: string }>(
      'SELECT id FROM "PollDispatch" WHERE "tenantId" = $1 AND "pollTemplateId" = $2 AND "conversationId" = $3 AND status IN (\'pending\', \'sent\') LIMIT 1',
      [input.tenantId, tpl.id, input.conversationId],
    );
    if (existing) continue;
    const delayMs = Math.max(0, Number(tpl.autoSendDelayMin ?? 0) || 0) * 60_000;
    const scheduledFor = new Date(Date.now() + delayMs);
    await recordPollDispatch({
      tenantId: input.tenantId,
      pollTemplateId: tpl.id,
      deviceId: input.deviceId ?? null,
      conversationId: input.conversationId,
      chatId: resolvedChatId,
      status: "pending",
      scheduledFor,
    });
    earliestMs = Math.min(earliestMs, scheduledFor.getTime());
    queued += 1;
  }
  if (queued > 0 && Number.isFinite(earliestMs)) {
    await markWorkSignal("poll-dispatch", earliestMs).catch(() => {});
  }
  return queued;
}

export async function scheduleGroupPollDispatches(
  tenantId: string,
  pollTemplateId: string,
  options?: { groupId?: string | null; deviceId?: string | null; scheduledAt?: string | null },
): Promise<{ queued: number; skippedByGate: number }> {
  const tpl = await getPollTemplateById(tenantId, pollTemplateId);
  if (!tpl) throw new Error("Template poll tidak ditemukan");

  const groupId = options?.groupId ?? tpl.scheduleTargetGroupId;
  if (!groupId) throw new Error("Grup kontak target wajib dipilih");

  const settings = await getTenantOutreachSettings(tenantId);
  const tagPattern = `%"${groupId.trim().replace(/["\\]/g, "")}"%`;
  const contacts = await query<{ id: string; chatId: string }>(
    'SELECT id, "chatId" FROM "Contact" WHERE "tenantId" = $1 AND "optedOut" = false AND "chatId" IS NOT NULL AND tags ILIKE $2 LIMIT 500',
    [tenantId, tagPattern],
  );
  const pausedMap = settings.enabled
    ? await loadPausedContactMap(
        tenantId,
        contacts.map((c) => c.id),
      )
    : new Map<string, { noResponseCount: number; outreachPausedUntil: string }>();

  const scheduledFor = options?.scheduledAt
    ? new Date(options.scheduledAt)
    : tpl.scheduledAt
      ? new Date(tpl.scheduledAt)
      : new Date();
  const safeSchedule = Number.isNaN(scheduledFor.getTime()) ? new Date() : scheduledFor;

  let queued = 0;
  let skippedByGate = 0;
  for (const c of contacts) {
    const targetChat = c.chatId;
    if (!targetChat) continue;
    if (pausedMap.has(c.id)) {
      skippedByGate += 1;
      continue;
    }
    await recordPollDispatch({
      tenantId,
      pollTemplateId: tpl.id,
      deviceId: options?.deviceId ?? tpl.scheduleDeviceId ?? null,
      contactId: c.id,
      chatId: targetChat,
      status: "pending",
      scheduledFor: safeSchedule,
    });
    queued += 1;
  }
  if (queued > 0) {
    await markWorkSignal("poll-dispatch", safeSchedule.getTime()).catch(() => {});
  }

  await query(
    'UPDATE "PollTemplate" SET "scheduleStatus" = $1, "scheduleTargetGroupId" = $2, "scheduledAt" = $3, "updatedAt" = NOW() WHERE id = $4 AND "tenantId" = $5',
    [queued > 0 ? "scheduled" : "completed", groupId, safeSchedule.toISOString(), tpl.id, tenantId],
  );

  return { queued, skippedByGate };
}

export async function processDuePollDispatches(
  limit = 20,
): Promise<{ processed: number; sent: number; failed: number; skipped: number }> {
  const due = await query<{
    id: string;
    tenantId: string;
    pollTemplateId: string;
    deviceId: string | null;
    conversationId: string | null;
    contactId: string | null;
    chatId: string;
    question: string;
    optionsJson: string;
    allowMultipleAnswers: boolean;
  }>(
    'SELECT pd.id, pd."tenantId", pd."pollTemplateId", pd."deviceId", pd."conversationId", pd."contactId", pd."chatId", ' +
      'pt.question, pt."optionsJson", pt."allowMultipleAnswers" ' +
      'FROM "PollDispatch" pd JOIN "PollTemplate" pt ON pt.id = pd."pollTemplateId" ' +
      'WHERE pd.status = \'pending\' AND (pd."scheduledFor" IS NULL OR pd."scheduledFor" <= NOW()) ' +
      'ORDER BY pd."scheduledFor" ASC NULLS FIRST LIMIT $1',
    [limit],
  );

  const contactIdsByTenant = new Map<string, string[]>();
  for (const d of due) {
    if (!d.contactId) continue;
    let list = contactIdsByTenant.get(d.tenantId);
    if (!list) {
      list = [];
      contactIdsByTenant.set(d.tenantId, list);
    }
    if (!list.includes(d.contactId)) list.push(d.contactId);
  }

  const tenantSettings = new Map<string, TenantOutreachSettings>();
  const pausedMaps = new Map<string, Map<string, { noResponseCount: number; outreachPausedUntil: string }>>();
  const sentContactsByTenant = new Map<string, string[]>();

  let sent = 0;
  let failed = 0;
  let skipped = 0;
  try {
    for (const d of due) {
      if (d.contactId) {
        let shouldSkip = false;
        try {
          let settings = tenantSettings.get(d.tenantId);
          if (!settings) {
            settings = await getTenantOutreachSettings(d.tenantId);
            tenantSettings.set(d.tenantId, settings);
          }
          if (settings.enabled) {
            let pausedMap = pausedMaps.get(d.tenantId);
            if (!pausedMap) {
              pausedMap = await loadPausedContactMap(
                d.tenantId,
                contactIdsByTenant.get(d.tenantId) ?? [],
              );
              pausedMaps.set(d.tenantId, pausedMap);
            }
            const paused = pausedMap.get(d.contactId);
            if (paused) {
              await query(
                'UPDATE "PollDispatch" SET status = \'skipped\', "errorMessage" = $1 WHERE id = $2',
                [formatOutreachSkipReason(paused.noResponseCount, paused.outreachPausedUntil), d.id],
              );
              shouldSkip = true;
            }
          }
        } catch (err) {
          console.warn("polls: outreach gate check failed; deferring dispatch", d.id, err);
          continue;
        }
        if (shouldSkip) {
          skipped += 1;
          continue;
        }
      }

      try {
        const dev = d.deviceId
          ? await queryOne<{ sessionId: string }>(
              'SELECT "sessionId" FROM "Device" WHERE id = $1 AND "tenantId" = $2 AND status = \'ready\' LIMIT 1',
              [d.deviceId, d.tenantId],
            )
          : await queryOne<{ sessionId: string }>(
              'SELECT "sessionId" FROM "Device" WHERE "tenantId" = $1 AND status = \'ready\' ORDER BY "updatedAt" DESC LIMIT 1',
              [d.tenantId],
            );
        if (!dev) throw new Error("Tidak ada device WhatsApp aktif");

        const opts = parsePollOptions(d.optionsJson);
        if (opts.length < 2) throw new Error("Opsi poll kurang dari 2");

        const res = await gateway.sendPoll(dev.sessionId, d.chatId, {
          name: d.question,
          options: opts,
          allowMultipleAnswers: Boolean(d.allowMultipleAnswers),
        });
        const extId = res?.messageId ?? res?.id ?? null;
        await query(
          'UPDATE "PollDispatch" SET status = \'sent\', "pollMessageId" = $1, "sentAt" = NOW() WHERE id = $2',
          [extId, d.id],
        );
        if (d.contactId) {
          let list = sentContactsByTenant.get(d.tenantId);
          if (!list) {
            list = [];
            sentContactsByTenant.set(d.tenantId, list);
          }
          list.push(d.contactId);
        }
        if (extId) {
          await cachePollDispatchMapping(d.tenantId, extId, { id: d.id, pollTemplateId: d.pollTemplateId });
        }

        const logBody = `📊 Poll: ${d.question}\n${opts.map((o, i) => `${i + 1}. ${o}`).join("\n")}`;
        if (d.conversationId) {
          const now = new Date();
          const localId = await insertMessageLog({
            tenantId: d.tenantId,
            direction: "outgoing",
            chatId: d.chatId,
            body: logBody,
            type: "poll",
            status: "sent",
            messageId: extId,
            sentAt: now,
            conversationId: d.conversationId,
            senderType: "bot",
            externalMessageId: extId,
            quotaCount: 1,
          }).catch(() => "");
          await publishRealtimeEvent({
            tenantId: d.tenantId,
            type: "message.created",
            payload: {
              id: localId || undefined,
              conversationId: d.conversationId,
              messageId: extId,
              body: logBody,
              type: "poll",
              direction: "outgoing",
              senderType: "bot",
              createdAt: now.toISOString(),
            },
          }).catch(() => {});
        }
        sent += 1;
      } catch (err) {
        failed += 1;
        await query(
          'UPDATE "PollDispatch" SET status = \'failed\', "errorMessage" = $1 WHERE id = $2',
          [err instanceof Error ? err.message : "Gagal mengirim poll", d.id],
        );
      }
    }
  } finally {
    for (const [tenantId, contactIds] of sentContactsByTenant) {
      const settings = tenantSettings.get(tenantId);
      if (!settings || !settings.enabled || contactIds.length === 0) continue;
      await recordOutreachSentBatch(tenantId, contactIds, settings).catch((err) => {
        console.warn("polls: recordOutreachSentBatch failed", err);
      });
    }
  }
  try {
    const next = await queryOne<{ nextAt: Date | string | null }>(
      'SELECT MIN("scheduledFor") AS "nextAt" FROM "PollDispatch" WHERE status = \'pending\'',
    );
    const nextAt = next?.nextAt ? new Date(next.nextAt).getTime() : NaN;
    if (Number.isFinite(nextAt)) {
      await markWorkSignal("poll-dispatch", nextAt);
    } else {
      await markWorkSignal("poll-dispatch", Date.now() + 30 * 24 * 3600 * 1000);
    }
  } catch {}
  return { processed: due.length, sent, failed, skipped };
}
