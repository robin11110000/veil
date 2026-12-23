// Vercel function: gives each new Veil member starter credits.
//
// Every Veil action runs, and is billed, under the member's own DID, and a
// brand-new email account starts with none. This adds the member to the Veil
// organisation and moves a small amount of credit to them from the developer
// account. It only ever receives a DID: never a profile, a like or a message.
//
// Environment (Vercel project settings):
//   T3N_API_KEY      secret: the developer key (never sent to the browser)
//   T3N_ORG_DID      the Veil members organisation, administered by that key
//   SPONSOR_TOKENS   credits per new member (default 10500; a call needs 10,000 available, but actually costs far less)
import {
  T3nClient,
  loadWasmComponent,
  createEthAuthInput,
  eth_get_address,
  metamask_sign,
  resolveTrustAnchor,
  setEnvironment,
  toBaseUnits,
} from "@terminal3/t3n-sdk";

const ENV = process.env.T3N_ENV || "testnet";
const TOKENS = Number(process.env.SPONSOR_TOKENS || 10500);
const PER_MINUTE = 30;

let session = null; // reused while the function instance stays warm
let windowStart = 0;
let windowCount = 0;

async function developer() {
  if (session) return session;
  setEnvironment(ENV);
  const key = process.env.T3N_API_KEY;
  const address = eth_get_address(key);
  const t3n = new T3nClient({
    trustAnchor: await resolveTrustAnchor(ENV),
    wasmComponent: await loadWasmComponent(),
    handlers: { EthSign: metamask_sign(address, undefined, key) },
  });
  await t3n.handshake();
  await t3n.authenticate(createEthAuthInput(address));
  session = t3n;
  return t3n;
}

export default async function handler(req, res) {
  res.setHeader("cache-control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!process.env.T3N_API_KEY || !process.env.T3N_ORG_DID) return res.status(503).json({ error: "sponsor not configured" });

  const did = typeof req.body === "object" ? req.body?.did : (() => { try { return JSON.parse(req.body).did; } catch { return null; } })();
  if (typeof did !== "string" || !/^did:t3n:[0-9a-f]{40}$/i.test(did)) return res.status(400).json({ error: "bad did" });

  const now = Date.now();
  if (now - windowStart > 60_000) { windowStart = now; windowCount = 0; }
  if (++windowCount > PER_MINUTE) return res.status(429).json({ error: "busy, try again in a minute" });

  try {
    const t3n = await developer();
    try {
      await t3n.addOrganisationMember(process.env.T3N_ORG_DID, did);
    } catch (e) {
      if (!/already|exist|member/i.test(String(e?.message ?? e))) throw e;
    }
    await t3n.fundAgent(did, toBaseUnits(TOKENS), { note: "Veil starter credits" });
    return res.status(200).json({ ok: true, tokens: TOKENS });
  } catch (e) {
    session = null; // reconnect next time in case the session expired
    console.error("sponsor failed:", e?.message ?? e);
    return res.status(502).json({ error: "could not add credits" });
  }
}
