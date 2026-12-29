import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildS3RequestUrl,
  S3ClientError,
  s3DeleteObject,
  s3GetObject,
  s3HeadObject,
  s3ListOne,
  s3PutObject,
  sha256Hex,
  signS3Request,
  validateBucketName,
  validateS3Endpoint,
  type S3ClientConfig,
} from "./s3Client";

const BASE_CONFIG: S3ClientConfig = {
  endpoint: "https://abc.r2.cloudflarestorage.com",
  region: "auto",
  bucket: "pintasend-media",
  keyPrefix: null,
  forcePathStyle: true,
  accessKeyId: "AKIA_TEST_KEY_ID",
  secretAccessKey: "SUPER_SECRET_ACCESS_KEY_DO_NOT_LEAK_987654",
};

describe("s3Client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe("sha256Hex", () => {
    it("hashes empty string and Uint8Array payload correctly", async () => {
      expect(await sha256Hex("")).toBe(
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      );
      const bytes = new TextEncoder().encode("hello pintasend");
      expect(await sha256Hex(bytes)).toBe(await sha256Hex("hello pintasend"));
    });
  });

  describe("signS3Request (AWS SigV4 official vector)", () => {
    it("matches the official AWS SigV4 GetObject signature vector", async () => {
      const signed = await signS3Request({
        method: "GET",
        url: new URL("https://examplebucket.s3.amazonaws.com/test.txt"),
        region: "us-east-1",
        accessKeyId: "AKIAIOSFODNN7EXAMPLE",
        secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
        payloadHash:
          "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        amzDate: "20130524T000000Z",
        headers: {
          range: "bytes=0-9",
        },
      });

      expect(signed.canonicalRequest).toBe(
        [
          "GET",
          "/test.txt",
          "",
          "host:examplebucket.s3.amazonaws.com",
          "range:bytes=0-9",
          "x-amz-content-sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
          "x-amz-date:20130524T000000Z",
          "",
          "host;range;x-amz-content-sha256;x-amz-date",
          "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        ].join("\n"),
      );

      expect(signed.stringToSign).toBe(
        [
          "AWS4-HMAC-SHA256",
          "20130524T000000Z",
          "20130524/us-east-1/s3/aws4_request",
          "7344ae5b7ee6c3e7e6b0fe0640412a37625d1fbfff95c48bbb2dc43964946972",
        ].join("\n"),
      );

      expect(signed.authorization).toBe(
        "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
      );
      expect(signed.headers.Authorization).toBe(signed.authorization);
      expect(signed.headers["x-amz-date"]).toBe("20130524T000000Z");
    });
  });

  describe("validateS3Endpoint", () => {
    it("accepts valid HTTPS public S3-compatible endpoints", () => {
      const r2 = validateS3Endpoint("https://abc.r2.cloudflarestorage.com");
      expect(r2.ok).toBe(true);
      if (r2.ok) {
        expect(r2.origin).toBe("https://abc.r2.cloudflarestorage.com");
      }

      const aws = validateS3Endpoint("https://s3.ap-southeast-1.amazonaws.com");
      expect(aws.ok).toBe(true);
    });

    it.each([
      "http://s3.ap-southeast-1.amazonaws.com",
      "https://user:pass@s3.ap-southeast-1.amazonaws.com",
      "https://localhost",
      "https://127.0.0.1",
      "https://0.0.0.0",
      "https://0.1.2.3",
      "https://10.0.0.1",
      "https://169.254.169.254",
      "https://192.168.1.1",
      "not-a-url",
      "",
    ])("rejects unsafe endpoint: %s", (bad) => {
      const res = validateS3Endpoint(bad);
      expect(res.ok).toBe(false);
    });
  });

  describe("validateBucketName", () => {
    it("accepts valid path-style and virtual-hosted bucket names", () => {
      expect(validateBucketName("pintasend-media", true).ok).toBe(true);
      expect(validateBucketName("My_Bucket.01", true).ok).toBe(true);
      expect(validateBucketName("pintasend-media.prod", false).ok).toBe(true);
    });

    it.each([
      ["", true],
      ["ab", true],
      ["bad..bucket", true],
      ["bad/bucket", true],
      ["bad@bucket", true],
      ["bad bucket", true],
      ["-leading-dash", true],
      ["UpperCase", false],
      ["has_underscore", false],
      ["bad.-label", false],
    ])("rejects invalid bucket name %s (forcePathStyle=%s)", (bucket, pathStyle) => {
      expect(validateBucketName(bucket, pathStyle).ok).toBe(false);
    });
  });

  describe("buildS3RequestUrl", () => {
    it("builds path-style URL with keyPrefix, RFC 3986 encoding, and sorted query params", () => {
      const url = buildS3RequestUrl(
        {
          ...BASE_CONFIG,
          forcePathStyle: true,
          keyPrefix: "/prod-prefix/",
        },
        "tenants/t1/inbox/Budi Santoso/file (1)!café.jpg",
        {
          "max-keys": "1",
          "list-type": "2",
          prefix: "tenants/t1/",
        },
      );

      expect(url.origin).toBe("https://abc.r2.cloudflarestorage.com");
      expect(url.pathname).toBe(
        "/pintasend-media/prod-prefix/tenants/t1/inbox/Budi%20Santoso/file%20%281%29%21caf%C3%A9.jpg",
      );
      expect(url.search).toBe(
        "?list-type=2&max-keys=1&prefix=tenants%2Ft1%2F",
      );
    });

    it("builds virtual-hosted-style URL when forcePathStyle is false", () => {
      const url = buildS3RequestUrl(
        {
          ...BASE_CONFIG,
          endpoint: "https://s3.ap-southeast-1.amazonaws.com",
          forcePathStyle: false,
          keyPrefix: "v2",
        },
        "tenants/t1/send/2026-12/a1-photo.png",
      );

      expect(url.hostname).toBe(
        "pintasend-media.s3.ap-southeast-1.amazonaws.com",
      );
      expect(url.pathname).toBe("/v2/tenants/t1/send/2026-12/a1-photo.png");
    });

    it("rejects invalid object keys containing traversal", () => {
      expect(() =>
        buildS3RequestUrl(BASE_CONFIG, "../secret.txt"),
      ).toThrow();
    });

    it("rejects invalid bucket name before virtual-hosted hostname construction", () => {
      expect(() =>
        buildS3RequestUrl(
          {
            ...BASE_CONFIG,
            endpoint: "https://s3.ap-southeast-1.amazonaws.com",
            forcePathStyle: false,
            bucket: "BAD_BUCKET",
          },
          "tenants/t1/a.png",
        ),
      ).toThrow(/virtual-hosted/i);

      expect(() =>
        buildS3RequestUrl(
          {
            ...BASE_CONFIG,
            endpoint: "https://s3.ap-southeast-1.amazonaws.com",
            forcePathStyle: false,
            bucket: "evil.com@attacker",
          },
          "tenants/t1/a.png",
        ),
      ).toThrow();
    });
  });

  describe("object operations", () => {
    it("s3PutObject sends signed PUT with SHA-256 and returns etag & sha256", async () => {
      const payload = new TextEncoder().encode("binary-image-data");
      const expectedHash = await sha256Hex(payload);
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(null, {
          status: 200,
          headers: { etag: '"abc123"' },
        }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const result = await s3PutObject(
        BASE_CONFIG,
        "tenants/t1/send/2026-12/a1-test.bin",
        payload,
        "application/octet-stream",
      );

      expect(result).toEqual({ etag: '"abc123"', sha256: expectedHash });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(init.method).toBe("PUT");
      const headers = init.headers as Record<string, string>;
      expect(headers["x-amz-content-sha256"]).toBe(expectedHash);
      expect(headers["content-type"]).toBe("application/octet-stream");
      expect(headers.Authorization).toMatch(/^AWS4-HMAC-SHA256 /);
    });

    it("s3GetObject returns bytes on 200 and null on 404", async () => {
      const body = new TextEncoder().encode("hello-object");
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(body, {
            status: 200,
            headers: {
              "content-type": "text/plain",
              "content-length": String(body.byteLength),
              etag: '"etag-1"',
            },
          }),
        )
        .mockResolvedValueOnce(new Response(null, { status: 404 }));
      vi.stubGlobal("fetch", fetchMock);

      const hit = await s3GetObject(BASE_CONFIG, "tenants/t1/send/2026-12/a.txt");
      expect(hit).not.toBeNull();
      expect(new TextDecoder().decode(hit!.data)).toBe("hello-object");
      expect(hit!.contentType).toBe("text/plain");
      expect(hit!.contentLength).toBe(body.byteLength);
      expect(hit!.etag).toBe('"etag-1"');

      const miss = await s3GetObject(BASE_CONFIG, "tenants/t1/send/2026-12/b.txt");
      expect(miss).toBeNull();
    });

    it("s3HeadObject returns metadata on 200 and null on 404", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(null, {
            status: 200,
            headers: {
              "content-length": "42",
              "content-type": "image/webp",
              etag: '"head-etag"',
            },
          }),
        )
        .mockResolvedValueOnce(new Response(null, { status: 404 }));
      vi.stubGlobal("fetch", fetchMock);

      const hit = await s3HeadObject(BASE_CONFIG, "tenants/t1/send/2026-12/a.webp");
      expect(hit).toEqual({
        contentLength: 42,
        contentType: "image/webp",
        etag: '"head-etag"',
      });

      const miss = await s3HeadObject(BASE_CONFIG, "tenants/t1/send/2026-12/b.webp");
      expect(miss).toBeNull();
    });

    it("s3DeleteObject accepts 204 and 404", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(new Response(null, { status: 404 }));
      vi.stubGlobal("fetch", fetchMock);

      await expect(
        s3DeleteObject(BASE_CONFIG, "tenants/t1/send/2026-12/a.txt"),
      ).resolves.toBeUndefined();
      await expect(
        s3DeleteObject(BASE_CONFIG, "tenants/t1/send/2026-12/missing.txt"),
      ).resolves.toBeUndefined();
    });

    it("s3ListOne queries list-type=2 & max-keys=1 and returns ok", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response("<ListBucketResult></ListBucketResult>", { status: 200 }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const res = await s3ListOne(
        { ...BASE_CONFIG, keyPrefix: "prod" },
        "tenants/t1/",
      );
      expect(res).toEqual({ ok: true, status: 200 });
      const [calledUrl] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(calledUrl).toContain("list-type=2");
      expect(calledUrl).toContain("max-keys=1");
      expect(calledUrl).toContain("prefix=prod%2Ftenants%2Ft1%2F");
    });

    it("sanitizes S3ClientError so secretAccessKey and Authorization never leak", async () => {
      const leakedXml = `<Error><Code>SignatureDoesNotMatch</Code><Message>Bad key ${BASE_CONFIG.secretAccessKey} Authorization: AWS4-HMAC-SHA256 Credential=${BASE_CONFIG.accessKeyId}/20261229/auto/s3/aws4_request, Signature=deadbeef</Message></Error>`;
      const fetchMock = vi
        .fn()
        .mockResolvedValue(new Response(leakedXml, { status: 403 }));
      vi.stubGlobal("fetch", fetchMock);

      let caught: unknown;
      try {
        await s3ListOne(BASE_CONFIG);
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(S3ClientError);
      const s3Err = caught as S3ClientError;
      expect(s3Err.status).toBe(403);
      expect(s3Err.code).toBe("SignatureDoesNotMatch");
      expect(s3Err.message).not.toContain(BASE_CONFIG.secretAccessKey);
      expect(s3Err.message).not.toContain(BASE_CONFIG.accessKeyId);
      expect(s3Err.message).not.toContain("AWS4-HMAC-SHA256");
      expect(s3Err.message.length).toBeLessThanOrEqual(320);
    });

    it("redacts secrets starting near char 230 before truncating to 240 chars", async () => {
      const padding = "x".repeat(230);
      const xml = `<Error><Code>AccessDenied</Code><Message>${padding}${BASE_CONFIG.secretAccessKey} tail</Message></Error>`;
      const fetchMock = vi
        .fn()
        .mockResolvedValue(new Response(xml, { status: 403 }));
      vi.stubGlobal("fetch", fetchMock);

      let caught: unknown;
      try {
        await s3ListOne(BASE_CONFIG);
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(S3ClientError);
      const s3Err = caught as S3ClientError;
      expect(s3Err.status).toBe(403);
      // Zero partial prefix of the secret should survive truncation
      expect(s3Err.message).not.toContain(
        BASE_CONFIG.secretAccessKey.slice(0, 8),
      );
      expect(s3Err.message).toContain("[REDACTED]");
    });

    it("uses redirect: 'manual' and throws S3ClientError on 302 redirect", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(null, {
          status: 302,
          headers: { location: "http://169.254.169.254/latest/meta-data/" },
        }),
      );
      vi.stubGlobal("fetch", fetchMock);

      await expect(s3ListOne(BASE_CONFIG)).rejects.toMatchObject({
        name: "S3ClientError",
        status: 302,
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(init.redirect).toBe("manual");
    });
  });
});
