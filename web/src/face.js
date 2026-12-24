// On-phone face verification. Runs entirely in the browser with models served
// from Veil's own site: the camera picture never leaves the phone. What leaves
// is a face fingerprint (a list of numbers) for the selfie and for each
// profile photo; the enclave compares them and awards the badge.
//
// Liveness: the person must hold their face in the frame, turn their head to
// one side and back the other way, and blink, while two anti-spoofing models
// (printed photo / screen replay) score every frame.

let human = null;

const CONFIG = {
  modelBasePath: "/models/",
  backend: "webgl",
  cacheSensitivity: 0,
  filter: { enabled: true, equalization: false, flip: false },
  face: {
    enabled: true,
    detector: { rotation: false, maxDetected: 1, minConfidence: 0.5, return: false },
    mesh: { enabled: true },
    iris: { enabled: true },
    description: { enabled: true },
    emotion: { enabled: false },
    antispoof: { enabled: true },
    liveness: { enabled: true },
    attention: { enabled: false },
  },
  body: { enabled: false },
  hand: { enabled: false },
  object: { enabled: false },
  segmentation: { enabled: false },
  gesture: { enabled: true },
};

/** Load the face models (about 13 MB, cached by the browser after the first time). */
export async function load(onProgress) {
  if (human) return human;
  onProgress?.("Loading the face check…");
  const { default: Human } = await import("@vladmandic/human");
  human = new Human(CONFIG);
  await human.load();
  onProgress?.("Warming up…");
  await human.warmup();
  return human;
}

const round = (v) => Array.from(v, (x) => Math.round(x * 1000) / 1000);

/** Fingerprint of the clearest face in a photo (data URL), or [] if none. */
export async function photoFingerprint(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const res = await human.detect(img);
  const face = res.face?.[0];
  return face?.embedding?.length ? round(face.embedding) : [];
}

const STEPS = [
  { key: "center", text: "Fit your face in the oval" },
  { key: "turn1", text: "Slowly turn your head to one side" },
  { key: "turn2", text: "Now turn to the other side" },
  { key: "blink", text: "Look at the camera and blink" },
  { key: "done", text: "Hold still…" },
];

const TURN = 0.32; // radians, about 18 degrees
const TIMEOUT_MS = 40_000;

/**
 * Run the live check on a <video> element.
 * `onStep(text, progress0to1)` drives the UI. Resolves to
 * { selfie, live, scores } or throws with a message to show.
 */
export async function liveCheck(video, onStep) {
  const started = performance.now();
  let step = 0;
  let firstSide = 0;
  let holdSince = 0;
  const real = [];
  const live = [];
  let best = null; // frontal embedding with the best face score

  onStep(STEPS[0].text, 0);
  while (true) {
    if (performance.now() - started > TIMEOUT_MS) throw new Error("That took too long. Find good light and try again.");
    const res = await human.detect(video);
    const face = res.face?.[0];
    if (!face) {
      holdSince = 0;
      onStep(step === 0 ? STEPS[0].text : "We lost your face. Come back into the oval", step / 4);
      await frame();
      continue;
    }
    if (res.face.length > 1) {
      onStep("Only one person in the frame, please", step / 4);
      await frame();
      continue;
    }
    const yaw = face.rotation?.angle?.yaw ?? 0;
    const frontal = Math.abs(yaw) < 0.12;
    if (typeof face.real === "number") real.push(face.real);
    if (typeof face.live === "number") live.push(face.live);
    if (frontal && face.embedding?.length && (!best || face.faceScore > best.score)) {
      best = { embedding: face.embedding, score: face.faceScore };
    }
    const gestures = (res.gesture ?? []).map((g) => g.gesture);
    const key = STEPS[step].key;

    if (key === "center") {
      const big = face.box[2] > video.videoWidth * 0.25;
      if (frontal && big) {
        holdSince ||= performance.now();
        if (performance.now() - holdSince > 700) step = 1;
      } else {
        holdSince = 0;
        if (!big) onStep("Move a little closer", 0);
      }
    } else if (key === "turn1" && Math.abs(yaw) > TURN) {
      firstSide = Math.sign(yaw);
      step = 2;
    } else if (key === "turn2" && Math.sign(yaw) === -firstSide && Math.abs(yaw) > TURN) {
      step = 3;
    } else if (key === "blink" && gestures.some((g) => g.startsWith("blink"))) {
      step = 4;
      holdSince = 0;
    } else if (key === "done" && frontal) {
      holdSince ||= performance.now();
      if (performance.now() - holdSince > 500 && best) break;
    }
    onStep(STEPS[step].text, step / 4);
    await frame();
  }

  const median = (xs) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : 0);
  const scores = { real: median(real), live: median(live) };
  return { selfie: round(best.embedding), live: scores.real >= 0.5 && scores.live >= 0.5, scores };
}

const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

export async function openCamera(video) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 640 } },
    audio: false,
  });
  video.srcObject = stream;
  await video.play();
  return () => stream.getTracks().forEach((t) => t.stop());
}
