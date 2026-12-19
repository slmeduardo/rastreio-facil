import { type ApiError, apiErrorSchema } from "@rastreio/shared";
import { parseRetryAfter } from "./retry-after";
import { recordServerTime } from "./server-clock";

export type ClientError =
  | { kind: "api"; status: number; error: ApiError; retryAfterSeconds: number | null }
  | { kind: "network" } // no connection, DNS, CORS refused, redirect, 15 s timeout
  | { kind: "unexpected"; status: number }; // body outside the contract, never shown raw

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ClientError };

/**
 * The account an authenticated action started in (plan 0012): its token and the signal the session
 * store aborts on every token change. The store's `AccountScope` adds the `userId`.
 */
export type RequestScope = { token: string; signal: AbortSignal };

/** What the client needs from a response schema (the zod schemas of `@rastreio/shared`). */
export type ResponseSchema<T> = {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
};

/** The part of a fetch response the client reads. */
export type FetchResponseLike = {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
};

export type FetchInit = {
  method: string;
  headers: Record<string, string>;
  body?: string;
  redirect: "error";
  signal: AbortSignal;
};

export type FetchLike = (url: string, init: FetchInit) => Promise<FetchResponseLike>;

type RequestBase = {
  method: "GET" | "POST" | "PATCH";
  path: string;
  body?: unknown;
  /** `true` sends the current token; `{ token }` sends that token (logout of a cleared session). */
  auth: boolean | { token: string };
  /** Support panel session token, sent in `x-admin-session` instead of `Authorization`. */
  adminToken?: string;
  /** `"end"` (default): a `401 unauthorized` ends the session that sent it. `"return"`: only returns it. */
  sessionExpiry?: "end" | "return";
  /**
   * The account scope of the action (`accountScope()` of the session store). Already aborted: not
   * sent. Aborted while in flight: cancelled. Both return `network`.
   */
  signal?: AbortSignal;
  /** Overrides the client timeout (a photo upload on a slow network). */
  timeoutMs?: number;
};

export type ApiRequest<T> = RequestBase & { response: ResponseSchema<T> };
/** `202`/`204` without a body: nothing is parsed. */
export type ApiRequestWithoutBody = RequestBase & { response: null };

export type ApiClient = {
  request<T>(request: ApiRequest<T>): Promise<ApiResult<T>>;
  request(request: ApiRequestWithoutBody): Promise<ApiResult<undefined>>;
};

export type ApiClientOptions = {
  baseUrl: string;
  fetch: FetchLike;
  getToken: () => string | null;
  /** Receives the token the failed request carried; the caller decides if it is still current. */
  onSessionExpired: (sentToken: string) => void;
  /** Receives the admin token of a failed support panel request; the caller decides. */
  onAdminSessionExpired?: (sentToken: string) => void;
  /** Device headers (part 17) sent on every request, authenticated or not. */
  getDeviceHeaders?: () => Promise<Record<string, string>>;
  timeoutMs?: number;
  now?: () => number;
};

/**
 * Typed `fetch` wrapper. Returns a result instead of throwing, never retries on its own (rule 11)
 * and never logs (no body, token or email in logs: rules 2.6 and 13).
 */
export function createApiClient(options: ApiClientOptions): ApiClient {
  const {
    baseUrl,
    fetch,
    getToken,
    onSessionExpired,
    onAdminSessionExpired,
    getDeviceHeaders,
    timeoutMs = 15_000,
  } = options;
  const now = options.now ?? Date.now;

  async function request(
    req: RequestBase & { response: ResponseSchema<unknown> | null },
  ): Promise<ApiResult<unknown>> {
    if (req.signal?.aborted) {
      return { ok: false, error: { kind: "network" } };
    }
    const sentToken = typeof req.auth === "object" ? req.auth.token : req.auth ? getToken() : null;
    const sentAdminToken = req.adminToken ?? null;
    const controller = new AbortController();
    const headers: Record<string, string> = {};
    if (getDeviceHeaders !== undefined) {
      try {
        Object.assign(headers, await getDeviceHeaders());
      } catch {
        // Device headers are optional: a failure never blocks the request.
      }
    }
    // The account may have changed while the device headers were being read.
    if (req.signal?.aborted) {
      return { ok: false, error: { kind: "network" } };
    }
    const init: FetchInit = {
      method: req.method,
      headers,
      redirect: "error", // a misconfigured proxy's 307/308 must not resend the password elsewhere
      signal: controller.signal,
    };
    // The API answers 415 to a body without this type; the logout goes without either.
    if (req.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(req.body);
    }
    if (sentAdminToken !== null) {
      headers["x-admin-session"] = sentAdminToken;
    } else if (sentToken !== null) {
      headers.Authorization = `Bearer ${sentToken}`;
    }

    const timer = setTimeout(() => controller.abort(), req.timeoutMs ?? timeoutMs);
    const abort = () => controller.abort();
    req.signal?.addEventListener("abort", abort);
    let response: FetchResponseLike;
    let text: string;
    const sentAtMs = now();
    try {
      response = await fetch(`${baseUrl}${req.path}`, init);
      recordResponseTime(response, sentAtMs, now());
      text = await response.text();
    } catch {
      return { ok: false, error: { kind: "network" } };
    } finally {
      clearTimeout(timer);
      req.signal?.removeEventListener("abort", abort);
    }
    // The account changed while waiting: whoever asked is gone, even if the answer arrived anyway.
    if (req.signal?.aborted) {
      return { ok: false, error: { kind: "network" } };
    }

    const { status } = response;
    if (status >= 200 && status < 300) {
      if (req.response === null) {
        return { ok: true, data: undefined };
      }
      const parsed = req.response.safeParse(parseJson(text));
      return parsed.success
        ? { ok: true, data: parsed.data }
        : { ok: false, error: { kind: "unexpected", status } };
    }

    const parsedError = apiErrorSchema.safeParse(parseJson(text));
    if (!parsedError.success) {
      return { ok: false, error: { kind: "unexpected", status } };
    }
    const error = parsedError.data;
    if (status === 401 && error.code === "unauthorized") {
      if (sentAdminToken !== null) {
        onAdminSessionExpired?.(sentAdminToken);
      } else if (sentToken !== null && (req.sessionExpiry ?? "end") === "end") {
        onSessionExpired(sentToken);
      }
    }
    const retryAfterSeconds = parseRetryAfter(response.headers.get("Retry-After"), now());
    return { ok: false, error: { kind: "api", status, error, retryAfterSeconds } };
  }

  return { request: request as ApiClient["request"] };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Every response that carries `x-server-time` (part 21, AC-21.2) feeds the clock offset. */
function recordResponseTime(
  response: FetchResponseLike,
  sentAtMs: number,
  receivedAtMs: number,
): void {
  const raw = response.headers.get("x-server-time");
  if (raw === null) return;
  const serverMs = Number(raw);
  if (Number.isFinite(serverMs) && serverMs > 0) {
    recordServerTime(serverMs, sentAtMs, receivedAtMs);
  }
}
