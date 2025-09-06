import crypto from "crypto";

const BASE = process.env.DEF_API_BASE || "https://ddp.definitive.fi";

// Both API keys
const PORTFOLIO_API_KEY = "dpka_47027de4_ebe5_47f9_9061_9abc628de643";
const PORTFOLIO_API_SECRET = "dpks_0d2cbf846616c0146dfd7ebadd3966770c3ece710628a5cc96c52fc1aa220520";

const ORG_API_KEY = "dpka_83910e43_bf05_456b_aaea_cc2c12442467";
const ORG_API_SECRET = "dpks_b421142ebb58d41c6b122917c8ff0abea82f42264483728c27fa545fe026ab1b";

// ----- helpers -----
const strip = (s) => (s.startsWith("dpks_") ? s.slice(5) : s);
const toBuf = (s) => Buffer.from(s, "utf8");
const tryB64 = (s) => {
  try {
    const b = Buffer.from(s, "base64");
    return b.length >= 16 ? b : null;
  } catch { return null; }
};
const hmacHex = (keyBuf, msg) =>
  crypto.createHmac("sha256", keyBuf).update(msg).digest("hex");

// Canonicalizers we will try
const headerLineRaw = (k, v) => `${k}:${String(v)}`;
const headerLineJson = (k, v) => `${k}:${JSON.stringify(String(v))}`;

function buildHeaderBlock(headers, serializer) {
  return Object.entries(headers)
    .filter(([k]) => k.toLowerCase().startsWith("x-definitive-"))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => serializer(k, v))
    .join(",");
}
function buildHeaderBlockNL(headers, serializer) {
  return Object.entries(headers)
    .filter(([k]) => k.toLowerCase().startsWith("x-definitive-"))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => serializer(k, v))
    .join("\n");
}

// Prehash recipes we'll try
const recipes = [
  {
    name: "A: colon + JSON headers + body",
    fn: ({ method, path, ts, hdrs, body }) =>
      `${method}:${path}:${ts}:${buildHeaderBlock(hdrs, headerLineJson)}${body}`,
  },
  {
    name: "B: colon + RAW headers + body",
    fn: ({ method, path, ts, hdrs, body }) =>
      `${method}:${path}:${ts}:${buildHeaderBlock(hdrs, headerLineRaw)}${body}`,
  },
  {
    name: "C: newline + RAW headers + body",
    fn: ({ method, path, ts, hdrs, body }) =>
      `${method} ${path}\n${buildHeaderBlockNL(hdrs, headerLineRaw)}\n${ts}${body}`,
  },
  {
    name: "D: minimal (method:path:ts:body)",
    fn: ({ method, path, ts, body }) => `${method}:${path}:${ts}:${body}`,
  },
  {
    name: "E: timestamp-first",
    fn: ({ method, path, ts, body }) => `${ts}:${method}:${path}:${body}`,
  },
];

async function tryOnce({ keyBuf, tsUnit = "ms", recipe, label, apiKey, path, bodyObj }) {
  const method = "POST";
  const body = JSON.stringify(bodyObj);

  const ts =
    tsUnit === "ms" ? Date.now().toString() : Math.floor(Date.now() / 1000).toString();

  const signedHeaders = {
    "x-definitive-api-key": apiKey,
    "x-definitive-timestamp": ts,
  };
  const prehash = recipe.fn({
    method,
    path,
    ts,
    hdrs: signedHeaders,
    body,
  });
  const sig = hmacHex(keyBuf, prehash);

  const headers = {
    ...signedHeaders,
    "x-definitive-signature": sig,
    "content-type": "application/json",
    accept: "application/json",
    "user-agent": "DegenSideBot/diag",
  };

  console.log(`\n=== ${label} (${tsUnit}) ===`);
  console.log("API Key:", apiKey.substring(0, 20) + "...");
  console.log("Path:", path);
  console.log("Prehash:\n" + prehash);
  console.log("Signature:", sig);

  const res = await fetch(`${BASE}${path}`, { method, headers, body });
  const text = await res.text();
  console.log("Status:", res.status);
  console.log("Response:", text.slice(0, 300));
  return res.ok;
}

(async () => {
  console.log("Testing PORTFOLIO API key vs ORGANIZATION API key...\n");
  
  // Test configurations
  const configs = [
    {
      name: "PORTFOLIO",
      apiKey: PORTFOLIO_API_KEY,
      apiSecret: PORTFOLIO_API_SECRET,
      path: "/v2/portfolio/trade/quote",
      bodyObj: {
        type: "market",
        chain: "ethereum",
        targetAsset: "USDC",
        contraAsset: "WETH",
        qty: "25",
        orderSide: "buy",
        slippageTolerance: "0.01",
        maxPriceImpact: "0.01",
      }
    },
    {
      name: "ORGANIZATION",
      apiKey: ORG_API_KEY,
      apiSecret: ORG_API_SECRET,
      path: "/v2/organization/portfolio",  // Try org endpoint
      bodyObj: {}  // No body for GET-like org endpoint
    }
  ];

  for (const config of configs) {
    console.log(`\n${'='.repeat(50)}`);
    console.log(`TESTING ${config.name} API KEY`);
    console.log(`${'='.repeat(50)}`);
    
    const stripped = strip(config.apiSecret);
    const keyB64 = tryB64(stripped);
    const variants = [];

    if (keyB64) variants.push({ keyBuf: keyB64, label: "base64 key" });
    variants.push({ keyBuf: toBuf(stripped), label: "raw string key" });

    let ok = false;
    for (const v of variants) {
      for (const tsUnit of ["ms", "s"]) {
        for (const recipe of recipes) {
          ok = await tryOnce({ 
            keyBuf: v.keyBuf, 
            tsUnit, 
            recipe, 
            label: `${config.name} - ${v.label} + ${recipe.name}`,
            apiKey: config.apiKey,
            path: config.path,
            bodyObj: config.bodyObj
          });
          if (ok) {
            console.log(`\n*** SUCCESS with ${config.name}: ${v.label}, timestamp=${tsUnit}, recipe="${recipe.name}"`);
            break;
          }
        }
        if (ok) break;
      }
      if (ok) break;
    }
    
    if (!ok) {
      console.log(`\n❌ All variants failed for ${config.name} API key`);
    }
  }
  
  console.log("\n" + "=".repeat(60));
  console.log("DIAGNOSTIC COMPLETE");
  console.log("=".repeat(60));
})();
