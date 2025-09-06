import pino from "pino";
import { cfg } from "../../../core/config";
import { defHeaders, HttpMethod } from "./auth";

const logger = pino({ name: 'definitive-http', level: process.env.LOG_LEVEL || 'info' });

// Error handling utilities
export function normalizeError(err: unknown) {
  if (err && typeof err === 'object' && 'response' in err) {
    const response = (err as any).response;
    const rid = response?.headers?.["cf-ray"] || response?.data?.requestId;
    const body = response?.data;
    return {
      status: response?.status,
      statusText: response?.statusText,
      requestId: rid,
      url: `${(err as any).config?.method?.toUpperCase()} ${(err as any).config?.url?.replace(/^https?:\/\/[^/]+/,'')}`,
      responseBody: body,
      requestBody: (err as any).config?.data
    };
  }
  return err;
}

export function isVenueUnavailable(err: any) {
  const msg = err?.responseBody?.message || err?.message || "";
  return err?.status === 500 && /venue|route|internal server/i.test(msg);
}

let lastOkAt = 0;

// --- Async rate-limit queue (per-host) ---
type QueueTask<T> = {
  method: HttpMethod;
  path: string;
  opts: RequestOpts;
  resolve: (v: T) => void;
  reject: (e: any) => void;
  enqueuedAt: number;
};

const queue: Array<QueueTask<any>> = [];
let running = 0; // maxConcurrent = 1
let pausedUntil = 0;
let lastStartTs = 0; // enforce minGap between STARTS
const MIN_GAP_MS = 3000; // required
const JITTER_MIN = 250;
const JITTER_MAX = 500;

// 429 tracking window
const hits429: number[] = [];
const hitsTotal: number[] = [];
function pushWindow(arr: number[]) {
  const now = Date.now();
  arr.push(now);
  // prune >2 minutes
  const cutoff = now - 120_000;
  while (arr.length && arr[0] < cutoff) arr.shift();
}
function get429Rate() {
  const now = Date.now();
  const cutoff = now - 120_000;
  const r429 = hits429.filter(t => t >= cutoff).length;
  const rTot = hitsTotal.filter(t => t >= cutoff).length || 1;
  return r429 / rTot;
}

let backoffMs = 0; // exponential backoff for 429
let lastCleanOkAt = 0;

const inflightByKey = new Map<string, { promise: Promise<any>; ts: number }>();
const cacheByKey = new Map<string, { value: any; ts: number }>();
const CACHE_TTL_MS = 5_000;

// metrics for KPIs
export const metrics = {
  dispatches: 0,
  served: 0,
  cached: 0,
  totalWaitMs: 0,
};

export function getQueueStats() {
  return {
    pending: queue.length + running,
    paused: Math.max(0, pausedUntil - Date.now()),
    r429Rate: Math.round(get429Rate() * 100) / 100,
  };
}

function addJitter(ms: number): number {
  const j = JITTER_MIN + Math.random() * (JITTER_MAX - JITTER_MIN);
  return ms + j;
}

function schedule<T>(): void {
  if (running >= 1) return;
  if (!queue.length) return;
  const now = Date.now();
  if (pausedUntil > now) {
    setTimeout(schedule, Math.max(5, pausedUntil - now));
    return;
  }
  const gap = now - lastStartTs;
  // Peek next task to see if it's high priority
  const nextTask = queue[0];
  const isHighPriority = !!nextTask && nextTask.opts && nextTask.opts.priority === 'high';
  if (!isHighPriority && gap < MIN_GAP_MS) {
    setTimeout(schedule, addJitter(MIN_GAP_MS - gap));
    return;
  }
  const task = queue.shift()!;
  running++;
  lastStartTs = Date.now();
  // execute
  doFetchQueued(task)
    .then((res) => task.resolve(res as any))
    .catch((e) => task.reject(e))
    .finally(() => {
      running--;
      setTimeout(schedule, addJitter(0));
    });
}

async function doFetchQueued<T>(task: QueueTask<T>): Promise<T> {
  const waited = Date.now() - task.enqueuedAt;
  metrics.totalWaitMs += waited;
  metrics.dispatches++;
  return doFetch<T>(task.method, task.path, task.opts);
}

export function markOk() { lastOkAt = Date.now(); }
export function getAdapterHealth() {
  const now = Date.now();
  const age = now - lastOkAt;
  const healthy = lastOkAt > 0 && age < 30_000; // last 30s
  return { healthy, lastOkAt };
}

export class HttpError extends Error {
  status: number;
  body?: any;
  constructor(status: number, message: string, body?: any) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

type RequestOpts = {
  body?: any;
  query?: Record<string, any>;
  signal?: AbortSignal;
  idempotent?: boolean; // enables small retry budget
  extraHeaders?: Record<string, string>;
  priority?: 'high' | 'normal';
  timeoutMs?: number; // per-call timeout override
};

export async function request<T>(method: HttpMethod, path: string, opts: RequestOpts = {}): Promise<T> {
  // Coalesce duplicate quotes (within 5s)
  let coalesceKey: string | undefined;
  if (method === 'POST' && path.includes('/quote') && opts.body) {
    const b = opts.body as any;
    coalesceKey = `${b.chain}|${b.targetAsset}|${b.contraAsset}|${b.orderSide}|${b.qty}|${b.slippageTolerance}|${b.maxPriceImpact}`;
    const cached = cacheByKey.get(coalesceKey);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS && !b.forceFresh) {
      metrics.cached++;
      return cached.value as T;
    }
    const inflight = inflightByKey.get(coalesceKey);
    if (inflight && Date.now() - inflight.ts < CACHE_TTL_MS) {
      metrics.cached++;
      return inflight.promise as Promise<T>;
    }
  }

  // enqueue into strict queue
  const promise: Promise<T> = new Promise<T>((resolve, reject) => {
    const task: QueueTask<T> = { method, path, opts, resolve, reject, enqueuedAt: Date.now() };
    if (opts.priority === 'high') {
      queue.unshift(task);
    } else {
      queue.push(task);
    }
    schedule();
  });

  if (coalesceKey) inflightByKey.set(coalesceKey, { promise, ts: Date.now() });
  const result = await promise;
  if (coalesceKey) {
    inflightByKey.delete(coalesceKey);
    cacheByKey.set(coalesceKey, { value: result, ts: Date.now() });
  }
  metrics.served++;
  return result;
}

async function doFetch<T>(method: HttpMethod, path: string, opts: RequestOpts): Promise<T> {
  const base = cfg.definitive.apiBase.replace(/\/$/, '');
  const query = opts.query || {};
  const qp = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null) continue;
    qp.append(k, String(v));
  }
  const url = `${base}${path}${qp.toString() ? `?${qp.toString()}` : ''}`;

  const bodyString = opts.body !== undefined ? JSON.stringify(opts.body) : undefined;
  const headers = defHeaders(method, path, bodyString, query, {});
  if (opts.extraHeaders) {
    for (const [k, v] of Object.entries(opts.extraHeaders)) {
      (headers as any)[k] = v;
    }
  }
  headers['accept'] = 'application/json';
  headers['user-agent'] = headers['user-agent'] || 'DegensideBot/1.0 (+https://example.invalid)';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? cfg.definitive.timeoutMs);
  const signal = opts.signal || controller.signal;

  const doFetchOnce = async () => {
    const start = Date.now();
    console.log(`[definitive-http] Making ${method} request to ${url}`);
    console.log(`[definitive-http] Request headers:`, Object.keys(headers));
    try {
      const res = await fetch(url, {
        method,
        headers,
        body: bodyString,
        signal,
      } as any);
      console.log(`[definitive-http] Response status: ${res.status} ${res.statusText}`);
      const reqId = res.headers.get('x-request-id') || res.headers.get('x-correlation-id') || res.headers.get('x-amzn-trace-id');
      if (reqId) console.log(`[definitive-http] Response request-id: ${reqId}`);
      const duration = Date.now() - start;
      const text = await res.text();
      console.log(`[definitive-http] Response body:`, text.substring(0, 500));
      const contentType = res.headers.get('content-type') || '';
      const json = contentType.includes('application/json') && text ? safeJson(text) : undefined;

      if (!res.ok) {
        // record totals/429s
        pushWindow(hitsTotal);
        if (res.status === 429) {
          pushWindow(hits429);
          const ra = res.headers.get('retry-after');
          let pauseMs = 0;
          if (ra) {
            const v = Number(ra);
            pauseMs = isFinite(v) ? v * 1000 : 0;
          } else {
            backoffMs = backoffMs ? Math.min(60_000, backoffMs * 2) : 2000;
            pauseMs = backoffMs;
          }
          if (pauseMs > 0) {
            pausedUntil = Date.now() + pauseMs;
            logger.warn({ pauseMs }, 'definitive 429: pausing queue');
          }
        } else {
          // decay backoff if clean window
          const now = Date.now();
          if (!lastCleanOkAt) lastCleanOkAt = now;
          if (now - lastCleanOkAt > 120_000) backoffMs = 0;
        }
        const msg = json?.message || json?.error || text || `HTTP ${res.status}`;
        const level = res.status >= 500 ? 'error' : 'warn';
        // Enhanced error logging with proper stringification
        let resBody: any = json;
        if (typeof resBody === "object") {
          try { resBody = JSON.stringify(resBody, null, 2); } catch {}
        }
        
        let details: any = (json as any)?.details;
        if (details && typeof details === "object") {
          try { details = JSON.stringify(details, null, 2); } catch {}
        }

        const headers = res.headers;
        const reqId = headers.get('x-request-id') || 
                     headers.get('x-amzn-requestid') || 
                     headers.get('cf-ray') || null;

        console.error(`[definitive-http] ${method} ${path} failed:`, {
          status: res.status,
          statusText: res.statusText,
          requestId: reqId,
          url: `${method} ${path}`,
          responseBody: resBody,
          details: details,
          responseHeaders: Object.fromEntries(headers.entries()),
          requestBody: redact(opts.body)
        });
        
        // Additional raw error logging for trade endpoints
        if (path.includes('/trade') && res.status >= 400) {
          console.error(`[definitive-http] TRADE ERROR RAW:`, typeof text === "string" ? text : JSON.stringify(text));
        }
        (logger as any)[level]({ status: res.status, duration, url, path, method, body: redact(opts.body), response: json ?? text, requestId: reqId }, msg);
        throw translateHttpError(res.status, msg, json ?? text);
      }
      logger.debug?.({ duration, url, path, method }, 'definitive http ok');
      if (path.includes('/quote')) markOk();
      // record total
      pushWindow(hitsTotal);
      lastCleanOkAt = Date.now();
      return (json as any) as T;
    } catch (e: any) {
      clearTimeout(timeout);
      if (e.name === 'AbortError') {
        throw new HttpError(408, 'Request timeout');
      }
      throw e;
    } finally {
      clearTimeout(timeout);
    }
  };

  const maxAttempts = opts.idempotent ? 3 : 1;
  let lastErr: any;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await doFetchOnce();
    } catch (e: any) {
      lastErr = e;
      if (attempt < maxAttempts && shouldRetry(e)) {
        await delay(150 * attempt);
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}

function shouldRetry(e: any): boolean {
  if (e instanceof HttpError) {
    if (e.status >= 500) return true;
    if (e.status === 429) return true;
    if (e.status === 408) return true;
    return false;
  }
  return false;
}

function translateHttpError(status: number, message: string, body?: any): HttpError {
  if (status === 401) return new HttpError(401, 'Unauthorized');
  if (status === 403) return new HttpError(403, 'Forbidden');
  if (status === 429) return new HttpError(429, 'RateLimited');
  if (status >= 500) return new HttpError(status, 'VenueUnavailable');
  return new HttpError(status, message, body);
}

function safeJson(s: string) {
  try { return JSON.parse(s); } catch { return { raw: s }; }
}

// Enhanced error classification with proper JSON parsing
function classifyError(e: any): "RateLimited" | "VenueDown" | "ExpiredQuote" | "Other" {
  if (e.status === 429) return "RateLimited";
  if (e.status === 500) {
    const r = e.body?.details?.reason || e.body?.reason || e.body?.code;
    if (r === "QUOTE_EXPIRED") return "ExpiredQuote";
    if (r === "NO_ROUTE" || r === "VENUE_UNAVAILABLE" || r === "POOL_PAUSED") return "VenueDown";
    return "VenueDown"; // Default 500s to venue down
  }
  return "Other";
}

// Venue health tracking
const venueDownUntil = new Map<string, number>();
function markVenueDown(routeKey: string, ms = 3 * 60_000) {
  venueDownUntil.set(routeKey, Date.now() + ms);
  console.log(`[definitive-http] Marked venue ${routeKey} as down for ${ms/1000}s`);
}
function venueOk(routeKey: string) {
  return (venueDownUntil.get(routeKey) ?? 0) <= Date.now();
}

function delay(ms: number) { return new Promise(res => setTimeout(res, ms)); }

function redact(body: any) {
  if (!body) return body;
  try {
    const str = JSON.stringify(body);
    return str.length > 2048 ? str.slice(0, 2048) + '…' : str;
  } catch {
    return undefined;
  }
}

// Global rate limiting state
interface RateLimit {
  remaining: number;
  resetSec?: number;
  retryAfterSec?: number;
  policy?: string;
}

const rateLimit: RateLimit = { remaining: 100, resetSec: 0, retryAfterSec: 0 };
const requestQueue: Promise<any>[] = [];
let inFlight = 0;

// Update rate limit from response headers
function updateRateLimit(headers: Headers) {
  rateLimit.remaining = +(headers.get("ratelimit-remaining") ?? rateLimit.remaining);
  rateLimit.resetSec = +(headers.get("ratelimit-reset") ?? rateLimit.resetSec!);
  const retryAfter = headers.get("retry-after");
  rateLimit.retryAfterSec = retryAfter ? +retryAfter : undefined;
  
  console.log(`[definitive-http] Rate limit: remaining=${rateLimit.remaining}, reset=${rateLimit.resetSec}s, retryAfter=${rateLimit.retryAfterSec}s`);
}

// Throttle gate as per advisor recommendation
async function throttleGate() {
  if (rateLimit.retryAfterSec && rateLimit.retryAfterSec > 0) { 
    console.log(`[definitive-http] Pausing for ${rateLimit.retryAfterSec}s due to retry-after`);
    await new Promise(resolve => setTimeout(resolve, rateLimit.retryAfterSec! * 1000)); 
    rateLimit.retryAfterSec = 0; 
  }
  if (rateLimit.remaining <= 5 && rateLimit.resetSec && rateLimit.resetSec > 0) {
    console.log(`[definitive-http] Rate limit low (${rateLimit.remaining}), waiting ${rateLimit.resetSec}s`);
    await new Promise(resolve => setTimeout(resolve, rateLimit.resetSec! * 1000));
  }
}

// Global queue wrapper for all Definitive requests
export async function definitiveFetch(req: RequestInit & { url: string }) {
  return new Promise((resolve, reject) => {
    requestQueue.push((async () => {
      await throttleGate();
      try {
        // Use the existing fetch logic
        const res = await fetch(req.url, req);
        updateRateLimit(res.headers);
        resolve(res);
      } catch (e: any) {
        if (e.status === 429) {
          const retryAfter = +(e.responseHeaders?.["retry-after"] ?? 15);
          rateLimit.retryAfterSec = retryAfter;
          console.log(`[definitive-http] 429 received, setting retry-after to ${retryAfter}s`);
          return reject(new Error("RateLimited"));
        }
        return reject(e);
      }
    })());
    pumpQueue();
  });
}

// Process queue
function pumpQueue() {
  if (inFlight > 0 || requestQueue.length === 0) return;
  inFlight++;
  requestQueue.shift()!.finally(() => { 
    inFlight--; 
    pumpQueue(); 
  });
}


