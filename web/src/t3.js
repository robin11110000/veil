// Talks to the Veil contract inside the T3N enclave.
//
// Every call goes out over the SDK's encrypted session, opened only after the
// node's TDX attestation has been checked against the operator-signed trust
// anchor. The person signs in with their own email (one-time code), so each
// call runs, and is billed, under their own DID. Veil's web host never sees
// a profile, a like or a message.

import {
  T3nClient,
  setNodeUrl,
  loadWasmComponent,
  createEmailOtpAuthInput,
  resolveTrustAnchor,
  setEnvironment,
  getContractVersion,
} from "@terminal3/t3n-sdk";

const ENV = import.meta.env.VITE_T3N_ENV || "testnet";
export const CONTRACT = import.meta.env.VITE_VEIL_CONTRACT || "";
const SPONSOR = import.meta.env.VITE_SPONSOR_URL || "/api/sponsor";
const LOW = 10_000_000_000; // the node needs 10,000 credits available to start a call (base units)
// Terminal 3's node only accepts browser requests from terminal3.io, so the
// app reaches it through a same-origin path that Vercel forwards (see
// web/vercel.json). The proxy only ever relays ciphertext: the session is
// encrypted to the enclave, and the trust manifest and TDX attestation are
// still verified here, in the browser, against keys pinned in the SDK.
const NODE = import.meta.env.VITE_T3N_NODE || `${location.origin}/t3n`;

let client = null;
let version = null;
let did = null;

const MOCK = import.meta.env.DEV && new URLSearchParams(location.search).has("mock");
const mock = MOCK ? await import("./mock.js") : null;

export const isMock = () => !!MOCK;
export const configured = () => MOCK || /^z:[0-9a-f]+:veil$/i.test(CONTRACT);
export const myDid = () => did;

/**
 * Open an attested session and sign in with an emailed one-time code.
 * `askCode` is called once the node has sent the code; it resolves to what
 * the person typed.
 */
export async function signIn(email, askCode) {
  if (MOCK) {
    await askCode();
    did = "did:t3n:mock";
    return did;
  }
  setEnvironment(ENV);
  setNodeUrl(NODE);
  const c = new T3nClient({
    baseUrl: NODE,
    trustAnchor: await resolveTrustAnchor(ENV, { baseUrl: NODE }),
    wasmComponent: await loadWasmComponent(),
  });
  await c.handshake();
  const result = await c.authenticate(
    createEmailOtpAuthInput({ email, getOtpCode: askCode, locale: navigator.language }),
  );
  did = typeof result === "string" ? result : result?.value;
  client = c;
  version = await getContractVersion(NODE, CONTRACT);
  return did;
}

export function signOut() {
  client = null;
  did = null;
}

async function available() {
  try {
    const b = await client.getBalance();
    return Number(b?.available ?? 0);
  } catch {
    return null; // unknown: let the first call decide
  }
}

/**
 * Make sure the member can pay for their actions. A new email account starts
 * with no credit, so ask Veil's sponsor function for starter credits.
 * Resolves to true when the balance is fine (or unknown), false when empty.
 */
export async function ensureCredits() {
  if (MOCK || !client) return true;
  let bal = await available();
  if (bal === null || bal >= LOW) return true;
  try {
    await fetch(SPONSOR, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ did }) });
  } catch {}
  for (let i = 0; i < 5; i++) {
    bal = await available();
    if (bal === null || bal >= LOW) return true;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

export async function balance() {
  if (!client) return null;
  try {
    return await client.getBalance();
  } catch {
    return null;
  }
}

/** Call one contract function. Contract refusals come back as Error messages. */
export async function call(fn, input = {}) {
  if (MOCK) return mock.call(fn, input);
  if (!client) throw new Error("sign in first");
  try {
    return await client.executeAndDecode({
      contract_id: CONTRACT,
      contract_version: version,
      function_name: fn,
      input,
    });
  } catch (e) {
    throw new Error(cleanError(e));
  }
}

function cleanError(e) {
  const msg = String(e?.message ?? e);
  // Surface the contract's own sentence when the node wraps it.
  const known = [
    "create your profile first",
    "you can only do this with a match",
    "that person is not on Veil",
    "only you can do this",
    "invalid input:",
  ];
  for (const k of known) {
    const i = msg.indexOf(k);
    if (i >= 0) return msg.slice(i).replace(/["}\]]+$/, "");
  }
  if (/insufficient|balance|credit|fund/i.test(msg)) return "OUT_OF_CREDITS";
  return msg;
}
