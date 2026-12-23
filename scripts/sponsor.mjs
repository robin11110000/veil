// Optional starter-credit server. Every Veil action is billed to the person
// who makes it, and a brand-new email account starts with no credit. This
// tiny server adds each new member to your Terminal 3 organisation and moves
// a small amount of credit from the organisation to them, once per DID.
//
// It only ever receives a DID. It never sees a profile, a like or a message.
//
//   T3N_ORG_DID=did:t3n:... SPONSOR_AMOUNT=1 npm run sponsor
import http from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { toBaseUnits } from "@terminal3/t3n-sdk";
import { developer } from "./t3.mjs";

const PORT = Number(process.env.PORT || 8787);
const AMOUNT = Number(process.env.SPONSOR_AMOUNT || 1);
const ORIGIN = process.env.SPONSOR_ALLOW_ORIGIN || "*";
const MAX_PER_HOUR = Number(process.env.SPONSOR_MAX_PER_HOUR || 60);
const STATE = new URL("../sponsor-state.json", import.meta.url);

const { t3n } = await developer();
let orgDid = process.env.T3N_ORG_DID;
if (!orgDid) {
  orgDid = await t3n.createOrganisation("Veil members");
  orgDid = typeof orgDid === "string" ? orgDid : orgDid.value;
  console.log(`Created organisation ${orgDid}. Fund it, then set T3N_ORG_DID=${orgDid} in .env.`);
}

const funded = new Set(JSON.parse(await readFile(STATE, "utf8").catch(() => "[]")));
let windowStart = Date.now();
let windowCount = 0;

const send = (res, code, body) => {
  res.writeHead(code, {
    "content-type": "application/json",
    "access-control-allow-origin": ORIGIN,
    "access-control-allow-headers": "content-type",
  });
  res.end(JSON.stringify(body));
};

http
  .createServer(async (req, res) => {
    if (req.method === "OPTIONS") return send(res, 204, {});
    if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: true, members: funded.size });
    if (req.method !== "POST" || req.url !== "/sponsor") return send(res, 404, { error: "not found" });
    let raw = "";
    for await (const chunk of req) if ((raw += chunk).length > 1000) return send(res, 413, { error: "too big" });
    const did = (() => { try { return JSON.parse(raw).did; } catch { return null; } })();
    if (typeof did !== "string" || !/^did:t3n:[0-9a-f]{40}$/i.test(did)) return send(res, 400, { error: "bad did" });
    if (funded.has(did)) return send(res, 200, { ok: true, already: true });
    if (Date.now() - windowStart > 3_600_000) { windowStart = Date.now(); windowCount = 0; }
    if (++windowCount > MAX_PER_HOUR) return send(res, 429, { error: "try again later" });
    try {
      await t3n.addOrganisationMember(orgDid, did).catch((e) => {
        if (!/already|exist/i.test(String(e?.message ?? e))) throw e;
      });
      await t3n.fundAgent(did, toBaseUnits(AMOUNT), { fromOrg: orgDid, note: "Veil starter credit" });
      funded.add(did);
      await writeFile(STATE, JSON.stringify([...funded]));
      console.log(`funded member #${funded.size}`);
      send(res, 200, { ok: true });
    } catch (e) {
      console.error("sponsor failed:", e?.message ?? e);
      send(res, 500, { error: "could not add credit" });
    }
  })
  .listen(PORT, () => console.log(`Sponsor listening on :${PORT}`));
