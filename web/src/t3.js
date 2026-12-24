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
  createOidcAuthInput,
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

async function openSession() {
  setEnvironment(ENV);
  setNodeUrl(NODE);
  const c = new T3nClient({
    baseUrl: NODE,
    trustAnchor: await resolveTrustAnchor(ENV, { baseUrl: NODE }),
    wasmComponent: await loadWasmComponent(),
  });
  await c.handshake();
  return c;
}

const didOf = (r) => (typeof r === "string" ? r : r?.value);

async function finish(c, result) {
  did = didOf(result);
  client = c;
  version = await getContractVersion(NODE, CONTRACT);
  return did;
}

/** Thrown out of a code prompt when the person asks for a new code. */
export const RESEND = "RESEND_CODE";

/**
 * Open an attested session and sign in with an emailed one-time code.
 * `askCode` is called once the node has sent the code; it resolves to what
 * the person typed, or rejects with RESEND to have a fresh code sent.
 */
export async function signIn(email, askCode) {
  for (;;) {
    try {
      if (MOCK) {
        await askCode();
        did = "did:t3n:mock";
        return did;
      }
      const c = await openSession();
      const result = await c.authenticate(
        createEmailOtpAuthInput({ email, getOtpCode: askCode, locale: navigator.language }),
      );
      return await finish(c, result);
    } catch (e) {
      if (String(e?.message ?? e).includes(RESEND)) continue; // start over: the node mails a new code
      throw new Error(friendlyAuthError(e));
    }
  }
}

function friendlyAuthError(e) {
  const msg = String(e?.message ?? e);
  const wait = Number(e?.retryAfterSecs ?? /retry_after_secs=(\d+)/.exec(msg)?.[1] ?? 0);
  if (e?.reason === "send_cap_exceeded" || /send_cap_exceeded/.test(msg)) return "Too many codes sent to this email today. Try again later.";
  if (wait || /cooldown_active/.test(msg)) return `Please wait ${wait || 60} seconds before asking for another code.`;
  if (/otp|code/i.test(msg) && /invalid|wrong|mismatch|expired/i.test(msg)) return "That code didn't work. Check it, or send a new one.";
  return msg;
}

/**
 * Sign in with Google. The enclave issues a nonce, Google signs it into the
 * ID token, and the enclave checks both. An account first made with an email
 * code resolves to the same account when the Google address is the same.
 */
export async function signInGoogle(getIdToken) {
  if (MOCK) {
    await getIdToken("mock-nonce");
    did = "did:t3n:mock";
    return did;
  }
  const c = await openSession();
  const result = await c.authenticate(createOidcAuthInput({ provider: "google", getIdToken }));
  return await finish(c, result);
}

/**
 * Link Google to the signed-in account. Terminal 3 keys an account on its
 * verified email, so the Google account links when it proves the same
 * address; we check that by signing in with it on a separate session and
 * comparing the account it resolves to. Returns true when they match.
 */
export async function linkGoogle(getIdToken) {
  if (MOCK) {
    await getIdToken("mock-nonce");
    return true;
  }
  const c = await openSession();
  const other = didOf(await c.authenticate(createOidcAuthInput({ provider: "google", getIdToken })));
  return other === did;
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
    if (i >= 0) {
      const out = msg.slice(i).replace(/\s*\[[0-9a-f-]{36}\]/, "").replace(/["}\]]+$/, "").replace(/^invalid input: /, "");
      return out.charAt(0).toUpperCase() + out.slice(1) + (/[.!?]$/.test(out) ? "" : ".");
    }
  }
  if (/insufficient|balance|credit|fund/i.test(msg)) return "OUT_OF_CREDITS";
  return msg;
}
