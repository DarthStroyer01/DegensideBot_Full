// test-once.mjs  (ESM)
import crypto from "crypto";

const BASE = "https://ddp.definitive.fi";       // leave as-is
const API_KEY = process.env.DEF_API_KEY.trim(); // dpka_...
const RAW    = process.env.DEF_API_SECRET.trim(); // dpks_...

const key = RAW.startsWith("dpks_") ? RAW.slice(5) : RAW; // raw string; if provider confirms base64, switch to Buffer.from(key, 'base64')
const keyBuf = Buffer.from(key, "utf8");

const method = "POST";
// Use portfolio path for portfolio key; org path (with id) for org key
const path = "/v2/portfolio/trade/quote";

const bodyObj = {
  type: "market",
  chain: "ethereum",
  targetAsset: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", // USDC
  contraAsset: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", // WETH
  qty: "25",
  orderSide: "buy",
  slippageTolerance: "0.01",
  maxPriceImpact: "0.01",
};
const body = JSON.stringify(bodyObj);
const ts = Date.now().toString();

const signedHeaders = {
  "x-definitive-api-key": API_KEY,
  "x-definitive-timestamp": ts,
};

const headerBlock = Object.entries(signedHeaders)
  .sort(([a],[b]) => a.localeCompare(b))
  .map(([k,v]) => `${k}:${v}`)              // RAW values, no JSON quotes
  .join(",");

const prehash = `${method}:${path}:${ts}:${headerBlock}${body}`;
const sig = crypto.createHmac("sha256", keyBuf).update(prehash).digest("hex");

const headers = {
  ...signedHeaders,
  "x-definitive-signature": sig,
  "content-type": "application/json",
  accept: "application/json",
  "user-agent": "DegenSideBot/diag",
};

console.log("Prehash:\n", prehash);
console.log("Sig:", sig);
const res = await fetch(`${BASE}${path}`, { method, headers, body });
const text = await res.text();
console.log("Status:", res.status);
console.log("Resp:", text);
