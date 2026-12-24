// Registers the Veil contract under your tenant and creates its seven private
// maps, readable and writable only by that contract.
//
//   cd contract && cargo build --target wasm32-wasip2 --release
//   cd ../scripts && npm install && npm run deploy
//
// Re-running with a higher VEIL_VERSION registers a new version and points the
// existing maps' access lists at it.
import { readFile, writeFile } from "node:fs/promises";
import { developer } from "./t3.mjs";

const TAIL = "veil";
const VERSION = process.env.VEIL_VERSION || "0.1.0";
const WASM = new URL("../contract/target/wasm32-wasip2/release/veil_contract.wasm", import.meta.url);
const MAPS = ["profiles", "index", "likes", "edges", "matches", "chats", "reports", "faces"];

const { tenant, tenantId } = await developer();
const contractName = `z:${tenantId}:${TAIL}`;

const wasm = await readFile(WASM);
console.log(`Registering ${contractName} v${VERSION} (${wasm.length} bytes)…`);
const { contract_id: contractId } = await tenant.contracts.register({ tail: TAIL, version: VERSION, wasm });
console.log(`  contract_id ${contractId}`);

const acl = { writers: { only: [contractId] }, readers: { only: [contractId] } };
for (const tail of MAPS) {
  try {
    await tenant.maps.create({ tail, visibility: "private", ...acl });
    console.log(`  map ${tail}: created`);
  } catch (e) {
    if (!/exist/i.test(String(e?.message ?? e))) throw e;
    await tenant.maps.update(tail, acl);
    console.log(`  map ${tail}: access list updated`);
  }
}

await writeFile(
  new URL("../deploy-output.json", import.meta.url),
  JSON.stringify({ contractName, contractId, version: VERSION, at: new Date().toISOString() }, null, 2),
);
console.log(`\nDone. Put this in web/.env:\nVITE_VEIL_CONTRACT=${contractName}`);
