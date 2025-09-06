// test-ddp-quote.mjs
import crypto from "crypto";

const API_KEY = process.env.DEF_API_KEY?.trim();
const API_SECRET = process.env.DEF_API_SECRET?.trim(); // dpks_...
if (!API_KEY || !API_SECRET) throw new Error("Set DEF_API_KEY/DEF_API_SECRET");

const secret = API_SECRET.replace(/^dpks_/, ""); // strip prefix

// --- request ---
const method = "POST";
const path = "/v2/portfolio/trade/quote";
const queryParams = {}; // keep empty; still include '?' in prehash
const bodyObj = {
  type: "market",
  chain: "ethereum",
  targetAsset: "0xa0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", // USDC
  contraAsset: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", // WETH
  qty: "25",
  orderSide: "buy",
  slippageTolerance: "0.01",
  maxPriceImpact: "0.01",
};
const bodyString = JSON.stringify(bodyObj);
const timestamp = Date.now().toString();

// build sorted header block with JSON-stringified values
const headersForPrehash = {
  "x-definitive-api-key": API_KEY,
  "x-definitive-timestamp": timestamp,
};
const sortedHeaders = Object.entries(headersForPrehash)
  .sort(([a],[b]) => a.localeCompare(b))
  .map(([k,v]) => `${k}:${JSON.stringify(v)}`) // NOTE: JSON.stringify
  .join(",");

const queryParamsString = new URLSearchParams(queryParams).toString();
const prehash = `${method}:${path}?${queryParamsString}:${timestamp}:${sortedHeaders}${bodyString}`;

const signature = crypto.createHmac("sha256", Buffer.from(secret, "utf8"))
  .update(prehash)
  .digest("hex");

console.log("Prehash:\n", prehash);
console.log("Signature:", signature);

const res = await fetch(`https://ddp.definitive.fi${path}`, {
  method,
  headers: {
    "Content-Type": "application/json",
    "Accept": "application/json",
    "x-definitive-api-key": API_KEY,
    "x-definitive-timestamp": timestamp,
    "x-definitive-signature": signature,
  },
  body: bodyString,
});
console.log("Status:", res.status);
console.log("Body:", await res.text());
