import crypto from "crypto";
import { cfg } from "../../../core/config";

export type HttpMethod = 'GET'|'POST'|'DELETE'|'PUT'|'PATCH';

export function preparePrehash(input: {
  method: HttpMethod;
  path: string;
  timestamp: string; // ms string
  headers?: Record<string, string | number | undefined>;
  queryParams?: Record<string, string | number | undefined>;
  body?: unknown;
}): string {
  const method = input.method.toUpperCase();
  const path = input.path.startsWith('/') ? input.path : `/${input.path}`;
  const timestamp = String(input.timestamp);

  // Only x-definitive-api-key and x-definitive-timestamp are signed; sorted by key
  const signedHeaders: Record<string, string> = {};
  const hdrs = input.headers || {};
  for (const [k, v] of Object.entries(hdrs)) {
    const lk = k.toLowerCase();
    if (lk === 'x-definitive-api-key' || lk === 'x-definitive-timestamp') {
      signedHeaders[lk] = String(v ?? '');
    }
  }
  // Ensure required headers exist in prehash per docs
  if (!signedHeaders['x-definitive-api-key']) signedHeaders['x-definitive-api-key'] = cfg.definitive.apiKey || '';
  if (!signedHeaders['x-definitive-timestamp']) signedHeaders['x-definitive-timestamp'] = timestamp;

  // Build sorted header block with JSON-stringified values (like the working test)
  const sortedHeaders = Object.entries(signedHeaders)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}:${JSON.stringify(v)}`)
    .join(',');

  // Query string: always include ? even if empty
  const qp = input.queryParams || {};
  const qpPairs: string[] = [];
  for (const [k, v] of Object.entries(qp)) {
    if (v === undefined) continue;
    qpPairs.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  qpPairs.sort();
  const queryPart = '?' + qpPairs.join('&');

  // Body string: stringify with stable keys if object; empty string if undefined
  let bodyStr = '';
  if (input.body !== undefined && input.body !== null && input.method !== 'GET') {
    if (typeof input.body === 'string') {
      bodyStr = input.body;
    } else {
      bodyStr = JSON.stringify(stableSortObject(input.body as any));
    }
  }

  // Format: METHOD:PATH?QUERY:TIMESTAMP:HEADERS:BODY (like the working test)
  return `${method}:${path}${queryPart}:${timestamp}:${sortedHeaders}${bodyStr}`;
}

export function sign(message: string, apiSecret: string): string {
  // Strip dpks_ prefix before HMAC
  const secret = apiSecret?.startsWith('dpks_') ? apiSecret.slice(5) : apiSecret || '';
  const h = crypto.createHmac('sha256', Buffer.from(secret, 'utf8'));
  h.update(message, 'utf8');
  const enc = (process.env.DEF_SIG_ENCODING || 'hex').toLowerCase();
  return h.digest(enc === 'base64' ? 'base64' : 'hex');
}

export function defHeaders(
  method: HttpMethod,
  path: string,
  body?: string,
  query?: Record<string, any>,
  opts?: { useSeconds?: boolean; explicitTs?: number }
) {
  const now = opts?.explicitTs ?? Date.now();
  const useSeconds = opts?.useSeconds || process.env.DEF_TS_SECONDS === '1' || process.env.DEF_TS_SECONDS === 'true';
  const ts = useSeconds ? Math.floor(now / 1000) : now;
  const timestamp = String(ts);
  const headers: Record<string, string> = {
    'x-definitive-api-key': cfg.definitive.apiKey || '',
    'x-definitive-timestamp': timestamp,
    'content-type': 'application/json',
  };
  const prehash = preparePrehash({ method, path, timestamp, headers, queryParams: query, body });
  const signature = sign(prehash, cfg.definitive.apiSecret);
  return {
    ...headers,
    'x-definitive-signature': signature,
  } as Record<string, string>;
}

function stableSortObject(obj: any): any {
  if (obj === null || obj === undefined) return obj;
  if (Array.isArray(obj)) return obj.map(stableSortObject);
  if (typeof obj !== 'object') return obj;
  const out: any = {};
  for (const key of Object.keys(obj).sort()) {
    out[key] = stableSortObject(obj[key]);
  }
  return out;
}

// Note: unit tests are provided under __tests__/auth.spec.ts


