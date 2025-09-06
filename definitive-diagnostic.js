import crypto from "crypto";

const BASE = process.env.DEF_API_BASE || "https://ddp.definitive.fi";
const API_KEY = (process.env.DEF_API_KEY || "").trim();
const API_SECRET_RAW = (process.env.DEF_API_SECRET || "").trim();
if (!API_KEY || !API_SECRET_RAW) {
  console.error("Set DEF_API_KEY and DEF_API_SECRET in this shell.");
  process.exit(1);
}

// ----- helpers -----
const strip = (s) => (s.startsWith("dpks_") ? s.slice(5) : s);
const toBuf = (s) => Buffer.from(s, "utf8");
const tryB64 = (s) => {
  try {
    const b = Buffer.from(s, "base64");
    // Reject if decoding doesn't actually change content length much (rough heuristic)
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

async function tryOnce({ keyBuf, tsUnit = "ms", recipe, label }) {
  const method = "POST";
  const path = "/v2/portfolio/trade/quote";

  // Use EVM pair to avoid SOL portfolio provisioning issues during auth test
  const bodyObj = {
    type: "market",
    chain: "ethereum",
    targetAsset: "USDC",  // if addresses are required by your acct, swap to proper ERC-20s
    contraAsset: "WETH",
    qty: "25",
    orderSide: "buy",
    slippageTolerance: "0.01",
    maxPriceImpact: "0.01",
  };
  const body = JSON.stringify(bodyObj);

  const ts =
    tsUnit === "ms" ? Date.now().toString() : Math.floor(Date.now() / 1000).toString();

  const signedHeaders = {
    "x-definitive-api-key": API_KEY,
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
  console.log("Prehash:\n" + prehash);
  console.log("Signature:", sig);
  console.log("Headers:", headers);

  const res = await fetch(`${BASE}${path}`, { method, headers, body });
  const text = await res.text();
  console.log("Status:", res.status);
  console.log("Response:", text.slice(0, 500));
  return res.ok;
}

(async () => {
  const stripped = strip(API_SECRET_RAW);
  const keyB64 = tryB64(stripped);
  const variants = [];

  if (keyB64) variants.push({ keyBuf: keyB64, label: "base64 key" });
  variants.push({ keyBuf: toBuf(stripped), label: "raw string key" });

  let ok = false;
  for (const v of variants) {
    for (const tsUnit of ["ms", "s"]) {
      for (const recipe of recipes) {
        ok = await tryOnce({ keyBuf: v.keyBuf, tsUnit, recipe, label: `${v.label} + ${recipe.name}` });
        if (ok) {
          console.log(`\n*** SUCCESS with: ${v.label}, timestamp=${tsUnit}, recipe="${recipe.name}"`);
          process.exit(0);
        }
      }
    }
  }
  console.error("\nAll variants 401. Next most likely causes:");
  console.error(" - Key scope mismatch (org key hitting portfolio path, or portfolio RO key).");
  console.error(" - Portfolio not eligible for this chain (try ethereum first, or org path).");
  console.error(" - Provider changed prehash; need exact doc snippet to match byte-for-byte.");
  process.exit(1);
})();
