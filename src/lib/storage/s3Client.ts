import { isSafeWebhookUrl } from "@/lib/ssrf";
import { applyKeyPrefix, isValidObjectKey } from "./paths";

export interface S3ClientConfig {
  endpoint: string;
  region: string;
  bucket: string;
  keyPrefix?: string | null;
  forcePathStyle: boolean;
  accessKeyId: string;
  secretAccessKey: string;
}

export class S3ClientError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "S3ClientError";
    this.status = status;
    this.code = code;
  }
}

const EMPTY_SHA256 =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const DEFAULT_TIMEOUT_MS = 15_000;
const PUT_TIMEOUT_MS = 30_000;
const MAX_ERROR_SNIPPET = 240;
const MAX_ERROR_REDACT_INPUT = 4096;

const textEncoder = new TextEncoder();

function toArrayBuffer(data: Uint8Array): ArrayBuffer {
  if (
    data.buffer instanceof ArrayBuffer &&
    data.byteOffset === 0 &&
    data.byteLength === data.buffer.byteLength
  ) {
    return data.buffer;
  }
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  return copy.buffer;
}

function bytesToHex(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let hex = "";
  for (let i = 0; i < view.length; i++) {
    hex += view[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function encodePathSegments(pathname: string): string {
  const base = pathname.startsWith("/") ? pathname : `/${pathname}`;
  if (base === "/") return "/";
  return base
    .split("/")
    .map((segment) => encodeRfc3986(safeDecodeURIComponent(segment)))
    .join("/");
}

function formatAmzDate(date: Date = new Date()): string {
  return date.toISOString().replace(/[:-]|\.\d{3}/g, "");
}

function isZeroNetworkIpv4(hostname: string): boolean {
  const parts = hostname.split(".");
  if (parts.length !== 4) return false;
  const nums = parts.map(Number);
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  return nums[0] === 0;
}

function sanitizeQueryParams(
  queryParams?: Record<string, string>,
): string {
  if (!queryParams) return "";
  const pairs = Object.entries(queryParams).map(([k, v]) => [
    encodeRfc3986(k),
    encodeRfc3986(v),
  ] as const);
  pairs.sort((a, b) => {
    if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
    if (a[1] !== b[1]) return a[1] < b[1] ? -1 : 1;
    return 0;
  });
  return pairs.map(([k, v]) => `${k}=${v}`).join("&");
}

function canonicalizeSearch(search: string): string {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  if (!raw) return "";
  const pairs = raw
    .split("&")
    .filter((entry) => entry.length > 0)
    .map((entry) => {
      const eq = entry.indexOf("=");
      const k = eq === -1 ? entry : entry.slice(0, eq);
      const v = eq === -1 ? "" : entry.slice(eq + 1);
      return [
        encodeRfc3986(safeDecodeURIComponent(k.replace(/\+/g, " "))),
        encodeRfc3986(safeDecodeURIComponent(v.replace(/\+/g, " "))),
      ] as const;
    });
  pairs.sort((a, b) => {
    if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
    if (a[1] !== b[1]) return a[1] < b[1] ? -1 : 1;
    return 0;
  });
  return pairs.map(([k, v]) => `${k}=${v}`).join("&");
}

async function hmacSha256(
  key: ArrayBuffer | Uint8Array,
  message: string,
): Promise<ArrayBuffer> {
  const keyBuf = key instanceof Uint8Array ? toArrayBuffer(key) : key;
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBuf,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    toArrayBuffer(textEncoder.encode(message)),
  );
}

function redactSecrets(
  text: string,
  cfg: S3ClientConfig,
  authorization?: string,
): string {
  let out = text;
  if (authorization) {
    out = out.split(authorization).join("[REDACTED]");
  }
  if (cfg.secretAccessKey) {
    out = out.split(cfg.secretAccessKey).join("[REDACTED]");
  }
  if (cfg.accessKeyId) {
    out = out.split(cfg.accessKeyId).join("[REDACTED]");
  }
  out = out
    .replace(/Authorization\s*:\s*AWS4-HMAC-SHA256[^\r\n<]*/gi, "Authorization: [REDACTED]")
    .replace(/AWS4-HMAC-SHA256\s+Credential=[^\s,<]*/gi, "[REDACTED]")
    .replace(/Signature=[0-9a-f]+/gi, "Signature=[REDACTED]")
    .replace(/\s+/g, " ")
    .trim();
  return out;
}

function extractXmlTag(xml: string, tag: string): string | undefined {
  const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "i");
  const match = xml.match(re);
  return match?.[1]?.trim() || undefined;
}

async function buildHttpError(
  res: Response,
  cfg: S3ClientConfig,
  authorization: string,
  operation: string,
): Promise<S3ClientError> {
  let bodyText = "";
  try {
    bodyText = await res.text();
  } catch {
    bodyText = "";
  }
  const code = bodyText ? extractXmlTag(bodyText, "Code") : undefined;
  const xmlMessage = bodyText ? extractXmlTag(bodyText, "Message") : undefined;
  const rawBody = (xmlMessage || bodyText).slice(0, MAX_ERROR_REDACT_INPUT);
  const safeSnippet = rawBody
    ? redactSecrets(rawBody, cfg, authorization).slice(0, MAX_ERROR_SNIPPET)
    : "";
  const safeCode = code ? redactSecrets(code, cfg, authorization).slice(0, 64) : undefined;
  const baseMessage = `S3 ${operation} gagal (HTTP ${res.status}${safeCode ? ` ${safeCode}` : ""})`;
  const message = safeSnippet ? `${baseMessage}: ${safeSnippet}` : baseMessage;
  return new S3ClientError(message, res.status, safeCode);
}

/**
 * Validates an S3-compatible endpoint URL strictly (HTTPS only, no credentials, no SSRF targets).
 */
export function validateS3Endpoint(
  endpoint: string,
): { ok: true; origin: string; url: URL } | { ok: false; error: string } {
  const trimmed = (endpoint ?? "").trim();
  if (!trimmed) {
    return { ok: false, error: "Endpoint S3 wajib diisi." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Format endpoint S3 tidak valid." };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Endpoint S3 wajib menggunakan HTTPS." };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      error: "Endpoint S3 tidak boleh mengandung kredensial URL.",
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (isZeroNetworkIpv4(host) || !isSafeWebhookUrl(parsed.toString())) {
    return {
      ok: false,
      error: "Endpoint S3 tidak diizinkan (alamat internal/private).",
    };
  }

  return { ok: true, origin: parsed.origin, url: parsed };
}

/**
 * Computes lowercase hex SHA-256 digest via Web Crypto.
 */
export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === "string" ? textEncoder.encode(data) : data;
  const digest = await crypto.subtle.digest("SHA-256", toArrayBuffer(bytes));
  return bytesToHex(digest);
}

const BUCKET_SAFE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,126}[a-zA-Z0-9]$/;
const DNS_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

/**
 * Validates an S3 bucket name for safe URL / virtual-hosted hostname construction.
 */
export function validateBucketName(
  bucket: string,
  forcePathStyle = true,
): { ok: true; bucket: string } | { ok: false; error: string } {
  const trimmed = (bucket ?? "").trim();
  if (!trimmed) {
    return { ok: false, error: "Nama bucket S3 wajib diisi." };
  }
  if (/[\s/@]/.test(trimmed) || trimmed.includes("..")) {
    return {
      ok: false,
      error: "Nama bucket S3 mengandung karakter tidak valid.",
    };
  }
  if (!BUCKET_SAFE_RE.test(trimmed)) {
    return {
      ok: false,
      error:
        "Nama bucket S3 harus 3-128 karakter (huruf, angka, titik, underscore, atau tanda hubung).",
    };
  }
  if (!forcePathStyle) {
    if (/[A-Z_]/.test(trimmed)) {
      return {
        ok: false,
        error:
          "Nama bucket untuk virtual-hosted style hanya boleh menggunakan huruf kecil, angka, titik, atau tanda hubung (tanpa underscore).",
      };
    }
    const labels = trimmed.split(".");
    if (labels.some((label) => !DNS_LABEL_RE.test(label))) {
      return {
        ok: false,
        error:
          "Nama bucket untuk virtual-hosted style harus memenuhi format DNS label yang valid.",
      };
    }
  }
  return { ok: true, bucket: trimmed };
}

/**
 * Builds a properly RFC 3986 encoded S3 request URL (path-style or virtual-hosted-style).
 */
export function buildS3RequestUrl(
  cfg: S3ClientConfig,
  objectKey: string,
  queryParams?: Record<string, string>,
): URL {
  const validated = validateS3Endpoint(cfg.endpoint);
  if (!validated.ok) {
    throw new S3ClientError(validated.error, 400, "INVALID_ENDPOINT");
  }

  const bucketCheck = validateBucketName(cfg.bucket, cfg.forcePathStyle);
  if (!bucketCheck.ok) {
    throw new S3ClientError(bucketCheck.error, 400, "INVALID_BUCKET");
  }
  const bucket = bucketCheck.bucket;

  const url = new URL(validated.url.toString());
  const baseSegments = url.pathname
    .split("/")
    .filter((s) => s.length > 0)
    .map(safeDecodeURIComponent);

  const keySegments: string[] = [];
  if (objectKey !== "") {
    if (!isValidObjectKey(objectKey)) {
      throw new S3ClientError("Object key tidak valid.", 400, "INVALID_KEY");
    }
    const prefixed = applyKeyPrefix(cfg.keyPrefix, objectKey);
    keySegments.push(...prefixed.split("/"));
  }

  if (cfg.forcePathStyle) {
    const pathParts = [...baseSegments, bucket, ...keySegments].map(encodeRfc3986);
    url.pathname = pathParts.length > 0 ? `/${pathParts.join("/")}` : "/";
  } else {
    const lowerHost = url.hostname.toLowerCase();
    const bucketPrefix = `${bucket.toLowerCase()}.`;
    if (!lowerHost.startsWith(bucketPrefix)) {
      url.hostname = `${bucket}.${url.hostname}`;
    }
    const pathParts = [...baseSegments, ...keySegments].map(encodeRfc3986);
    url.pathname = pathParts.length > 0 ? `/${pathParts.join("/")}` : "/";
  }

  const encodedQuery = sanitizeQueryParams(queryParams);
  url.search = encodedQuery ? `?${encodedQuery}` : "";
  url.hash = "";
  return url;
}

/**
 * Signs an S3 request using AWS Signature Version 4 (Web Crypto HMAC-SHA256).
 */
export async function signS3Request(params: {
  method: string;
  url: URL;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  payloadHash: string;
  amzDate: string;
  headers?: Record<string, string>;
}): Promise<{
  headers: Record<string, string>;
  authorization: string;
  canonicalRequest: string;
  stringToSign: string;
}> {
  const method = params.method.toUpperCase();
  const dateStamp = params.amzDate.slice(0, 8);
  const service = "s3";

  const canonicalHeaderMap: Record<string, string> = {};
  if (params.headers) {
    for (const [k, v] of Object.entries(params.headers)) {
      canonicalHeaderMap[k.trim().toLowerCase()] = v
        .trim()
        .replace(/\s+/g, " ");
    }
  }
  canonicalHeaderMap["host"] = params.url.host;
  canonicalHeaderMap["x-amz-content-sha256"] = params.payloadHash;
  canonicalHeaderMap["x-amz-date"] = params.amzDate;

  const sortedHeaderKeys = Object.keys(canonicalHeaderMap).sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  const canonicalHeaders = sortedHeaderKeys
    .map((k) => `${k}:${canonicalHeaderMap[k]}\n`)
    .join("");
  const signedHeaders = sortedHeaderKeys.join(";");

  const canonicalUri = encodePathSegments(params.url.pathname || "/");
  const canonicalQueryString = canonicalizeSearch(params.url.search);

  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    params.payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${params.region}/${service}/aws4_request`;
  const hashedCanonicalRequest = await sha256Hex(canonicalRequest);
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    params.amzDate,
    credentialScope,
    hashedCanonicalRequest,
  ].join("\n");

  const kDate = await hmacSha256(
    textEncoder.encode(`AWS4${params.secretAccessKey}`),
    dateStamp,
  );
  const kRegion = await hmacSha256(kDate, params.region);
  const kService = await hmacSha256(kRegion, service);
  const kSigning = await hmacSha256(kService, "aws4_request");
  const signature = bytesToHex(await hmacSha256(kSigning, stringToSign));

  const authorization = `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const outHeaders: Record<string, string> = {};
  for (const key of sortedHeaderKeys) {
    if (key === "host") continue;
    outHeaders[key] = canonicalHeaderMap[key];
  }
  outHeaders.Authorization = authorization;

  return {
    headers: outHeaders,
    authorization,
    canonicalRequest,
    stringToSign,
  };
}

async function executeSignedFetch(
  cfg: S3ClientConfig,
  operation: string,
  method: string,
  url: URL,
  payloadHash: string,
  extraHeaders?: Record<string, string>,
  body?: ArrayBuffer,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<{ res: Response; authorization: string }> {
  const signed = await signS3Request({
    method,
    url,
    region: cfg.region,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    payloadHash,
    amzDate: formatAmzDate(),
    headers: extraHeaders,
  });

  try {
    const res = await fetch(url.toString(), {
      method,
      headers: signed.headers,
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { res, authorization: signed.authorization };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = redactSecrets(rawMsg, cfg, signed.authorization).slice(
      0,
      MAX_ERROR_SNIPPET,
    );
    throw new S3ClientError(
      `S3 ${operation} error jaringan: ${safeMsg}`,
      0,
      "NETWORK_ERROR",
    );
  }
}

export async function s3PutObject(
  cfg: S3ClientConfig,
  objectKey: string,
  data: Uint8Array,
  contentType: string,
): Promise<{ etag: string | null; sha256: string }> {
  const url = buildS3RequestUrl(cfg, objectKey);
  const sha256 = await sha256Hex(data);
  const { res, authorization } = await executeSignedFetch(
    cfg,
    "PUT",
    "PUT",
    url,
    sha256,
    { "content-type": contentType || "application/octet-stream" },
    toArrayBuffer(data),
    PUT_TIMEOUT_MS,
  );
  if (!res.ok) {
    throw await buildHttpError(res, cfg, authorization, "PUT");
  }
  return {
    etag: res.headers.get("etag"),
    sha256,
  };
}

export async function s3GetObject(
  cfg: S3ClientConfig,
  objectKey: string,
): Promise<{
  data: Uint8Array;
  contentType: string;
  contentLength: number;
  etag: string | null;
} | null> {
  const url = buildS3RequestUrl(cfg, objectKey);
  const { res, authorization } = await executeSignedFetch(
    cfg,
    "GET",
    "GET",
    url,
    EMPTY_SHA256,
  );
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    throw await buildHttpError(res, cfg, authorization, "GET");
  }
  const data = new Uint8Array(await res.arrayBuffer());
  const rawLength = res.headers.get("content-length");
  const parsedLength = rawLength !== null ? Number(rawLength) : NaN;
  return {
    data,
    contentType: res.headers.get("content-type") ?? "application/octet-stream",
    contentLength: Number.isFinite(parsedLength) ? parsedLength : data.byteLength,
    etag: res.headers.get("etag"),
  };
}

export async function s3HeadObject(
  cfg: S3ClientConfig,
  objectKey: string,
): Promise<{
  contentLength: number;
  contentType: string;
  etag: string | null;
} | null> {
  const url = buildS3RequestUrl(cfg, objectKey);
  const { res, authorization } = await executeSignedFetch(
    cfg,
    "HEAD",
    "HEAD",
    url,
    EMPTY_SHA256,
  );
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    throw await buildHttpError(res, cfg, authorization, "HEAD");
  }
  const rawLength = res.headers.get("content-length");
  const parsedLength = rawLength !== null ? Number(rawLength) : NaN;
  return {
    contentLength: Number.isFinite(parsedLength) ? parsedLength : 0,
    contentType: res.headers.get("content-type") ?? "application/octet-stream",
    etag: res.headers.get("etag"),
  };
}

export async function s3DeleteObject(
  cfg: S3ClientConfig,
  objectKey: string,
): Promise<void> {
  const url = buildS3RequestUrl(cfg, objectKey);
  const { res, authorization } = await executeSignedFetch(
    cfg,
    "DELETE",
    "DELETE",
    url,
    EMPTY_SHA256,
  );
  if (res.status === 204 || res.status === 200 || res.status === 404) {
    return;
  }
  throw await buildHttpError(res, cfg, authorization, "DELETE");
}

export async function s3ListOne(
  cfg: S3ClientConfig,
  prefix?: string,
): Promise<{ ok: true; status: number }> {
  const queryParams: Record<string, string> = {
    "list-type": "2",
    "max-keys": "1",
  };

  const cleanKeyPrefix = (cfg.keyPrefix ?? "").trim().replace(/^\/+|\/+$/g, "");
  const cleanSubPrefix = (prefix ?? "").trim().replace(/^\/+/, "");
  if (cleanKeyPrefix && cleanSubPrefix) {
    queryParams.prefix = `${cleanKeyPrefix}/${cleanSubPrefix}`;
  } else if (cleanKeyPrefix) {
    queryParams.prefix = `${cleanKeyPrefix}/`;
  } else if (cleanSubPrefix) {
    queryParams.prefix = cleanSubPrefix;
  }

  const url = buildS3RequestUrl(cfg, "", queryParams);
  const { res, authorization } = await executeSignedFetch(
    cfg,
    "LIST",
    "GET",
    url,
    EMPTY_SHA256,
  );
  if (!res.ok) {
    throw await buildHttpError(res, cfg, authorization, "LIST");
  }
  return { ok: true, status: res.status };
}
