// Developer session shared by the scripts. The T3 API key is the private key
// of the wallet you registered at terminal3.io/claim-page. It is read from the
// git-ignored .env and never printed.
import {
  T3nClient,
  TenantClient,
  loadWasmComponent,
  createEthAuthInput,
  eth_get_address,
  metamask_sign,
  resolveTrustAnchor,
  setEnvironment,
  getNodeUrl,
} from "@terminal3/t3n-sdk";

export const ENV = process.env.T3N_ENV || "testnet";

export async function developer() {
  const key = process.env.T3N_API_KEY;
  if (!key) {
    console.error("Set T3N_API_KEY in .env (copy .env.example).");
    process.exit(1);
  }
  setEnvironment(ENV);
  const address = eth_get_address(key);
  const t3n = new T3nClient({
    trustAnchor: await resolveTrustAnchor(ENV),
    wasmComponent: await loadWasmComponent(),
    handlers: { EthSign: metamask_sign(address, undefined, key) },
  });
  await t3n.handshake();
  const did = await t3n.authenticate(createEthAuthInput(address));
  const tenantDid = typeof did === "string" ? did : did.value;
  const tenant = new TenantClient({ t3n, baseUrl: getNodeUrl(), tenantDid });
  return { t3n, tenant, tenantDid, tenantId: tenantDid.slice("did:t3n:".length) };
}
