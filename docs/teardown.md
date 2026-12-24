# What we learned from Hinge, and what Veil does instead

Veil keeps the dating mechanics people like and moves the sensitive parts into a hardware enclave. To
decide what to keep and what to change, we decompiled the public Android build of Hinge (version
10.16.0, versionCode 168201371, target SDK 36) pulled from our own phone, and read its permissions,
data models and SDK list. Below are facts from that build and the design decision each one led to.
No Hinge code, text or assets are used in Veil.

## Matching data

| In Hinge's Android build | Why it matters | Veil |
|---|---|---|
| Profile models carry `religions`, `politics`, `ethnicities`, `drugs`, `marijuana`, `drinking`, `smoking`, `children`, `familyPlans`, `datingIntentions`, `relationshipTypes`, `sexualOrientations`, `genderIdentities`, each with a separate `…Visible` flag | "Hidden" only hides a field from other users. The answer is still stored on the server | Details are optional and **hidden by default**. Hidden answers are stored only in an enclave map no person can read, and `feed` never returns them (tested) |
| `SelectedPreferences` / `DealBreakers` hold filters on religion, politics, **ethnicity**, drugs, children, family plans, height and age, plus `distancePolygon` and `maxDistance` | Everyone's filters, including race filters, sit in a company database | Dealbreakers exist but are **evaluated inside the enclave** and never returned to anyone. **No ethnicity filter and no ethnicity field at all.** No distance polygon: you type a city |
| Models distinguish `inferred` from `userDefined` traits | The service derives traits the user never entered | Veil stores only what you type. Nothing is inferred |
| Location: `latitude`, `longitude`, `locationSharingDeclineCount`, a 30-day location lock; FINE and COARSE location permissions | Precise movement history, and the app counts how often you decline | No location permission. City is free text |

## Likes and matches

| In Hinge's Android build | Veil |
|---|---|
| A "Likes You" list: every one-sided like is stored and surfaced (a paid feature) | There is **no function that returns one-sided likes**, to the liker, the liked or the operator. A like only becomes visible once it is mutual (tested) |
| Like a specific photo or prompt, with a comment | Kept: you like one photo or prompt and can add a note. The note is shown only after a match |
| "We Met" asks whether you met offline | Not collected |

## Photos and identity

| In Hinge's Android build | Veil |
|---|---|
| Each `Photo` carries `pHash`, `boundingBox`, `location`, `selfieVerified`; Cloudinary uploads keep `original_filename`, `phash`, `thumbnail_phash` | Photos are redrawn on the phone and re-encoded, which drops EXIF (GPS, camera, timestamps). Only pixels are stored, inside the enclave, not on a CDN |
| FaceTec: video-selfie liveness, government ID scan (front and back), ePassport NFC chip read, run by a third-party vendor | **Selfie verification, done privately.** A live check (hold, turn your head both ways, blink, plus two anti-spoofing models) runs on the phone with models served from Veil itself. The camera picture never leaves the phone. Only face fingerprints (numbers) go to the enclave, which checks the selfie matches your profile photos and that the same face isn't verified on another account, then awards the badge. Fingerprints are never returned to anyone. No ID documents |
| Verification badge persists regardless of later photo changes | The badge is tied to the exact photos it was checked against and lapses if they change |

## Tracking and sharing

| In Hinge's Android build | Veil |
|---|---|
| AppsFlyer, Adjust, Firebase Analytics, Google advertising ID, Android Ad Services attribution, Split.io, Iterable, Sentry | No analytics, attribution, ad or crash SDKs. The web app loads only its own code and the Terminal 3 SDK |
| "Match Group Insights and Personalization" and "Match Group Offers" settings; "Enable all new tools" opts users into new features by default | No cross-company sharing. Nothing is on by default that the user didn't choose |
| 26 permissions including camera, microphone, contacts, storage, ad ID, screen-capture detection | The web app asks for nothing except a photo picker when you add photos |

## Messages and deletion

| In Hinge's Android build | Veil |
|---|---|
| No end-to-end-encryption library for chat; the data export omits messages you received | Messages are readable only by the two matched people. The contract checks the caller on every read (tested) |
| Account deletion and export leave gaps | `delete_account` removes your profile, likes in both directions, matches and chats, and a test checks nothing is left behind |

## What Veil keeps

The parts of the experience that work: a vertical profile of photos interleaved with prompt answers, a
row of profile details, liking one specific thing with a comment, a match moment, chat, dealbreaker
filters, and unmatch/report. Those are genre mechanics. The wording, prompts, look and code are Veil's own.
