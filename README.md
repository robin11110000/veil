# Veil: dating, sealed

Veil is a dating app where your profile, your likes and your conversations live inside a hardware enclave on
[Terminal 3](https://terminal3.io)'s T3N network. The people who run Veil can't read them.

Built for the [Terminal 3 Build+Scale Agent Micro Grant](https://dorahacks.io/hackathon/t3-build-scale-grant/detail).

> **Demo video:** _add link_ · **Live app:** https://veil-tan-sigma.vercel.app · **Traction report:** [`docs/traction.md`](docs/traction.md)
>
> **Deployed contract (T3N testnet):** `z:4b93b817060326dcb009c8d1fe142d33d70f01ea:veil` v0.1.0

## Why

Dating apps hold some of the most sensitive data people ever hand over: sexual orientation, religion, politics,
drug use, precise location, private messages, and who they find attractive. Before building Veil we decompiled the
public Android build of Hinge (10.16.0). The full findings, and the design decision each one led to, are in
[`docs/teardown.md`](docs/teardown.md). Highlights:

- **Precise GPS location** (fine and coarse), plus location attached to individual photos.
- **Ad and attribution trackers**: AppsFlyer, Adjust, Firebase Analytics, Google's advertising ID and the Android
  Ad Services attribution APIs, plus a feature-flag service, a marketing-messaging service and crash reporting.
- **Special-category profile fields** (sexual orientation, religion, politics, ethnicity, drugs, drinking) stored
  server-side even when the user hides them, with separate "inferred" traits the user didn't enter.
- **Cross-company data sharing** settings with the parent group's other brands.
- **Biometric verification**: video-selfie liveness, government ID scans and passport NFC chip reads through a
  third-party vendor.
- **Perceptual hashes** of every photo, stored alongside the photo's original filename on a third-party image CDN.
- **No end-to-end encryption** for chat. The user's data export leaves out messages they received.
- A **"who liked you"** list, which means the service necessarily holds, and can monetise, every one-sided like.

None of this is unusual for the industry, and that's the problem. Veil is a safer take on the same
experience: a phone app with photo-and-prompt profiles, likes on a specific photo or answer, matches, chat and
dealbreaker filters, where the sensitive parts are sealed in a hardware enclave.

## The app

Veil is a phone-first web app (installable from the browser: *Add to Home Screen*). Open
https://veil-tan-sigma.vercel.app on your phone.

- **Sign up in a minute:** email code, name, birthday (sealed), gender, who you're open to (sealed), city, 1-6
  photos, up to 3 prompts, optional details.
- **Details you control:** height, work, school, hometown, what you're looking for, religion, politics,
  drinking, smoking, children, family plans. Each is **hidden by default**; tap *Show* to put it on your profile.
- **Verified badge:** a live face check (turn, blink, anti-spoofing) on your phone. Only face fingerprints reach the
  enclave, which matches them to your photos and blocks the same face from verifying a second account. The camera
  picture is never uploaded.
- **Discover:** one person at a time, photos interleaved with prompt answers. Tap ♥ on the exact photo or
  answer you like and add a comment, or tap ✕ to skip.
- **Private filters:** age, who you're open to, and dealbreakers on any detail, matched inside the enclave.
  People who left a detail blank still show up, so nobody is pushed to disclose.
- **Matches and chat:** see what they liked about you, message, unmatch (deletes the chat for both), report.
- **Privacy tab:** exactly what is stored, shown, sealed and never collected; your DID; delete everything.

## What Veil does differently

| | Typical dating app | Veil |
|---|---|---|
| Where data lives | Company databases, readable by staff, vendors and anyone who breaches them | T3N maps that only the Veil contract can read or write, inside Intel TDX enclaves |
| One-sided likes | Stored and shown in a paid "liked you" list | Never revealed to anyone, including Veil. There is no function that returns them |
| Birth date, orientation, preferences | Stored, often analysed and shared | Used only for matching. No function returns them to anyone but their owner |
| Religion, politics, family plans… | Stored server-side even when "hidden" | Hidden by default; hidden answers never leave the enclave |
| Dealbreaker filters | Stored server-side, including ethnicity filters | Evaluated inside the enclave, never returned. No ethnicity filter exists |
| Location | Continuous GPS | You type a city. Photos are re-encoded on your device, so their GPS tags never leave it |
| Trackers | Several ad, attribution and analytics SDKs | None |
| Chat | Readable by the operator | Readable only by the two matched people |
| Deleting your account | Partial; some data is retained | Removes your profile, likes in both directions, matches and chats |
| Can it phone home? | Yes | The contract imports no HTTP interface, so nothing it holds can leave the enclave |

Each of these promises is a unit test in [`contract/tests/logic.rs`](contract/tests/logic.rs).

## How it works

```
 browser (web/)                                 T3N enclave (Intel TDX)
 ─────────────                                  ───────────────────────
 sign in with email one-time code  ─────────►  DID for this person
 verify TDX attestation (SDK)                    │
 encrypted session ─ executeAndDecode ───────►  z:<tenant>:veil  (contract/, Rust → WASM)
                                                 │  caller DID from the host, never from input
                                                 ▼
                                  private maps: profiles · index · likes · edges · matches · chats · reports
                                  (readers and writers: only the Veil contract)
```

- **One shared contract, every person calls it themselves.** There are no Veil servers holding user data. Each
  person signs in with their own email and calls the contract under their own DID, so each action is
  billed to that person's Terminal 3 account. The contract takes the caller's identity from the host
  (`calling-user-did`), never from the request.
- **Agents can't act for you.** Delegated (agent) calls are refused for every function.
- **Logs carry no data.** The contract logs only `"<function>: ok"` or `"<function>: refused"`. The `custom`
  labels in replies (used for activity-log filtering) hold function names and counts, never content.

### Contract functions

| Function | Input | What it does |
|---|---|---|
| `save_profile` | profile JSON | Create or replace your profile (18+, 1–6 photos, up to 3 prompts, optional `vitals`, `show`, `dealbreakers`) |
| `my_profile` | none | Your full profile, including the sealed fields |
| `feed` | none | Up to 10 people you're both open to who pass both people's dealbreakers, with only their public fields and shown details |
| `like` | `{ to, target: { kind: "photo"\|"prompt", index, note } }` | Like one photo or prompt. Matches only if they already liked you |
| `pass` | `{ to }` | Hide someone from your feed |
| `matches` | none | Your matches, what they liked about you, and the last message |
| `send_message` | `{ to, text }` | Message a match |
| `messages` | `{ with, after? }` | Read a conversation (match only) |
| `unmatch` | `{ with }` | End a match. Deletes the chat, and you never see each other again |
| `report` | `{ target, reason }` | Report and block |
| `stats` | none | Number of profiles. Aggregate only, for the traction dashboard |
| `delete_account` | none | Delete everything about you |

## Run it

You need Rust with the `wasm32-wasip2` target, Node 20+, and a Terminal 3 developer account and API key from
<https://www.terminal3.io/claim-page>.

```bash
# 1. Test and build the contract
cd contract
cargo test
cargo build --target wasm32-wasip2 --release

# 2. Deploy it (registers the contract and creates its 7 private maps)
cd ..
cp .env.example .env          # put your T3N_API_KEY in .env; it is git-ignored
cd scripts && npm install && npm run deploy
#   prints VITE_VEIL_CONTRACT=z:<tenant>:veil

# 3. Run the web app
cd ../web
cp .env.example .env          # paste VITE_VEIL_CONTRACT
npm install && npm run dev
```

### Optional: starter credits for new members

A new email account starts with no Terminal 3 credit. `scripts/sponsor.mjs` is a small server that adds each
new member to your Terminal 3 organisation and gives them a small amount of credit from it, once per DID. It
only ever receives a DID. Set `VITE_SPONSOR_URL` in `web/.env` to use it.

### Publish

Veil is hosted on Vercel (project root `web`, Vite preset; set `VITE_VEIL_CONTRACT` in the Vercel project's environment variables). Alternatively, `.github/workflows/pages.yml` builds `web/` and publishes it to GitHub Pages. Set the repository variable
`VITE_VEIL_CONTRACT` (and optionally `VITE_SPONSOR_URL`), then enable Pages with source "GitHub Actions".

### Traction report

```bash
cd scripts && npm run usage   # writes usage-report.md / .json: calls, unique caller DIDs, calls per function, per day
```

## Project layout

```
contract/   Rust → WASM contract (logic.rs is pure and unit-tested; lib.rs binds it to the T3N host)
web/        Vite web app: sign-in, profile, discover, matches, chat, privacy page
scripts/    deploy.mjs, sponsor.mjs, usage.mjs (Terminal 3 SDK, developer key from .env)
```

## Limits and honest caveats

- Ages are self-declared. Veil deliberately collects no ID or face scans.
- Photos are stored inside the enclave as small data URLs (at most 300 KB each), which keeps them off third-party
  CDNs but limits resolution.
- The feed walks one list of all members, which is fine for a grant-sized community but would need sharding at scale.
- Attestation is verified in the browser against Terminal 3's operator-signed trust anchor. That trust anchor,
  and the T3N node software, are controlled by Terminal 3.

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
