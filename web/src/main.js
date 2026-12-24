import "@fontsource-variable/fraunces";
import "@fontsource-variable/inter";
import "./style.css";
import * as t3 from "./t3.js";
import { cleanPhoto } from "./photo.js";
import { googleEnabled, googleIdToken, emailInToken } from "./google.js";

// ================================================================== setup

const shell = document.getElementById("shell");
const app = document.getElementById("app");
const tabs = document.getElementById("tabs");
const topTitle = document.getElementById("top-title");
const topAction = document.getElementById("top-action");
const toastEl = document.getElementById("toast");

const PROMPTS = [
  "The quickest way to win me over",
  "A small thing that makes my week",
  "I'll never stop arguing that",
  "My most useless skill",
  "A place I keep going back to",
  "On a slow Sunday you'll find me",
  "What I'm learning right now",
  "Green flags I look for",
  "The last thing that made me laugh out loud",
  "Our first date, if I'm planning it",
  "I'm weirdly good at",
  "Something I changed my mind about",
];

// Must match CHOICE_VITALS / TEXT_VITALS in contract/src/logic.rs.
const CHOICES = {
  intention: {
    label: "Looking for", icon: "search",
    opts: {
      life_partner: "Someone for life", long_term: "Something long-term", long_term_open: "Long-term, open to short",
      short_term_open: "Short-term, open to long", short_term: "Something casual", figuring_out: "Still figuring it out",
    },
  },
  kids: { label: "Children", icon: "baby", opts: { have: "Has children", dont_have: "No children" } },
  family_plans: { label: "Family plans", icon: "family", opts: { want: "Wants children", dont_want: "Doesn't want children", open: "Open to children", not_sure: "Not sure yet" } },
  religion: {
    label: "Religion", icon: "sparkle",
    opts: {
      agnostic: "Agnostic", atheist: "Atheist", buddhist: "Buddhist", christian: "Christian", hindu: "Hindu",
      jain: "Jain", jewish: "Jewish", muslim: "Muslim", sikh: "Sikh", spiritual: "Spiritual", other: "Other",
    },
  },
  politics: { label: "Politics", icon: "landmark", opts: { liberal: "Liberal", moderate: "Moderate", conservative: "Conservative", not_political: "Not political", other: "Other" } },
  drinking: { label: "Drinking", icon: "glass", opts: { yes: "Drinks", sometimes: "Drinks sometimes", no: "Doesn't drink" } },
  smoking: { label: "Smoking", icon: "smoke", opts: { yes: "Smokes", sometimes: "Smokes sometimes", no: "Doesn't smoke" } },
};
const TEXTS = { job: { label: "Work", icon: "briefcase" }, school: { label: "School", icon: "cap" }, hometown: { label: "Hometown", icon: "home" } };
const GROUPS = [
  ["About you", ["height", "job", "school", "hometown"]],
  ["What you want", ["intention", "kids", "family_plans"]],
  ["Beliefs", ["religion", "politics"]],
  ["Habits", ["drinking", "smoking"]],
];
const GENDERS = { woman: "Woman", man: "Man", nonbinary: "Nonbinary" };

const state = { profile: null, verified: false, feed: [], matches: [], timer: null, bannerHidden: false, settings: { paused: false, hidden_words: [], rose_available: true }, likes: null, canRewind: false };

// ================================================================== icons

const P = {
  heart: '<path d="M12 20.5s-7.5-4.6-7.5-10.4A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.5 2.7c0 5.8-7.5 10.4-7.5 10.4z"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  send: '<path d="M4.5 12L20 4.5 14.5 20l-2.7-6.3z"/><path d="M11.8 13.7L20 4.5"/>',
  more: '<circle cx="5.5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18.5" cy="12" r="1.2"/>',
  eye: '<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.6"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  ruler: '<path d="M3.5 15.5l12-12 5 5-12 12z"/><path d="M7.5 11.5l2 2M10.5 8.5l2 2M13.5 5.5l2 2"/>',
  briefcase: '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M8.5 7V5.5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2V7M3 12.5h18"/>',
  cap: '<path d="M2.5 9.5L12 5l9.5 4.5L12 14z"/><path d="M6.5 11.5v4.3c1.4 1.5 3.4 2.2 5.5 2.2s4.1-.7 5.5-2.2v-4.3"/>',
  home: '<path d="M4 10.5L12 4l8 6.5V20H4z"/><path d="M10 20v-5h4v5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.3-4.3"/>',
  sparkle: '<path d="M12 3.5l1.9 5.6 5.6 1.9-5.6 1.9L12 18.5l-1.9-5.6L4.5 11l5.6-1.9z"/>',
  landmark: '<path d="M3 20.5h18M5.5 20.5v-9M18.5 20.5v-9M10 20.5v-9M14 20.5v-9M2.5 9.5L12 4l9.5 5.5z"/>',
  glass: '<path d="M7 3.5h10l-1.2 7.3a3.8 3.8 0 0 1-7.6 0zM12 14.7v6M8.5 20.7h7"/>',
  smoke: '<rect x="2.5" y="15" width="15" height="4" rx="1"/><path d="M20.5 15v4M17.5 11.5c0-2 2-2 2-4M20.5 11.5c0-2.5-1.5-3-1.5-5"/>',
  baby: '<circle cx="12" cy="8" r="3.8"/><path d="M6.5 20.5c.8-3.3 2.9-5 5.5-5s4.7 1.7 5.5 5"/>',
  family: '<circle cx="8" cy="7.5" r="2.6"/><circle cx="16.5" cy="9" r="2.1"/><path d="M3.5 19.5c.5-3.5 2.2-5.3 4.5-5.3s4 1.8 4.5 5.3M13 19.5c.4-2.6 1.6-4 3.5-4s3.1 1.4 3.5 4"/>',
  pin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  cake: '<path d="M4 20.5h16v-7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2zM4 15.5c1.3 1 2.7 1 4 0s2.7-1 4 0 2.7 1 4 0 2.7-1 4 0M12 11.5v-3M12 6.5V5"/>',
  camera: '<rect x="3" y="7" width="18" height="13" rx="3"/><path d="M8.5 7l1.5-2.5h4L15.5 7"/><circle cx="12" cy="13.5" r="3.5"/>',
  shield: '<path d="M12 3l7.5 2.8v5.7c0 4.6-3.2 8-7.5 9.5-4.3-1.5-7.5-4.9-7.5-9.5V5.8z"/><path d="M9.2 12l2 2 3.8-4"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  face: '<path d="M4 8.5V6.5a2.5 2.5 0 0 1 2.5-2.5h2M15.5 4h2A2.5 2.5 0 0 1 20 6.5v2M20 15.5v2a2.5 2.5 0 0 1-2.5 2.5h-2M8.5 20h-2A2.5 2.5 0 0 1 4 17.5v-2"/><path d="M9 9.5v1.5M15 9.5v1.5M9.5 15a3.5 3.5 0 0 0 5 0"/>',
  phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.8"/><path d="M10.5 18.5h3"/>',
  image: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><circle cx="9" cy="9" r="1.8"/><path d="M20.5 15l-5-5-9 10"/>',
  text: '<path d="M5 6.5h14M5 12h14M5 17.5h9"/>',
  quote: '<path d="M9.5 7H6a1.5 1.5 0 0 0-1.5 1.5V12A1.5 1.5 0 0 0 6 13.5h3.5V17c0 1.5-1 2.5-2.5 2.5M19.5 7H16a1.5 1.5 0 0 0-1.5 1.5V12a1.5 1.5 0 0 0 1.5 1.5h3.5V17c0 1.5-1 2.5-2.5 2.5"/>',
  user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20.5c1.4-3.6 4.2-5.4 7.5-5.4s6.1 1.8 7.5 5.4"/>',
  users: '<circle cx="9" cy="8.5" r="3.3"/><path d="M3 19.5c1-3 3.3-4.6 6-4.6s5 1.6 6 4.6M15.5 5.5a3.3 3.3 0 0 1 0 6.3M18 14.9c1.6.7 2.6 2.2 3 4.6"/>',
  chat: '<path d="M20 11.5a8 8 0 0 1-11.6 7.1L4 20l1.4-4.2A8 8 0 1 1 20 11.5z"/>',
  moon: '<path d="M19.5 14.5A7.5 7.5 0 1 1 9.5 4.5a6 6 0 0 0 10 10z"/>',
  flag: '<path d="M5.5 21V4M5.5 4.5h11l-2 4 2 4h-11"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8.5-8.5M16 7l2.5 2.5"/>',
  cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M10 2.5v3M14 2.5v3M10 18.5v3M14 18.5v3M2.5 10h3M2.5 14h3M18.5 10h3M18.5 14h3"/>',
  out: '<path d="M14 4.5h3.5a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H14M10 16.5L5.5 12 10 7.5M5.5 12h10"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
  google: '<path d="M20.5 12.2c0-.6 0-1.2-.2-1.8H12v3.4h4.8a4.2 4.2 0 0 1-1.8 2.7v2.2h2.9c1.7-1.6 2.6-3.9 2.6-6.5z"/><path d="M12 21c2.4 0 4.4-.8 5.9-2.2L15 16.6c-.8.6-1.8.9-3 .9-2.3 0-4.3-1.6-5-3.7H4v2.3A9 9 0 0 0 12 21z"/><path d="M7 13.8a5.4 5.4 0 0 1 0-3.5V8H4a9 9 0 0 0 0 8.1z"/><path d="M12 6.6c1.3 0 2.5.5 3.4 1.3l2.6-2.6A9 9 0 0 0 4 8l3 2.3c.7-2.1 2.7-3.7 5-3.7z"/>',
  rose: '<path d="M12 21v-8M12 16c-2.2 0-3.5-1.2-4-3M12 13c2.6 0 4.5-1.8 4.5-4.6V5.5l-2.3 1.4L12 4 9.8 6.9 7.5 5.5v2.9C7.5 11.2 9.4 13 12 13z"/>',
  rewind: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9"/><path d="M4.5 4.5V9H9"/>',
  pause: '<rect x="6.5" y="5" width="3.5" height="14" rx="1"/><rect x="14" y="5" width="3.5" height="14" rx="1"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3.5 7l8.5 6 8.5-6"/>',
};
const I = (name, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24">${P[name] ?? ""}</svg>`;
const BADGE_SVG = `<svg viewBox="0 0 24 24"><path d="M12 1.8l2.4 1.8 3-.2.9 2.9 2.5 1.7-1 2.8 1 2.8-2.5 1.7-.9 2.9-3-.2L12 22.2l-2.4-1.8-3 .2-.9-2.9-2.5-1.7 1-2.8-1-2.8 2.5-1.7.9-2.9 3 .2z"/><path d="M8 12.2l2.7 2.7 5.5-5.5" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const BADGE = `<span class="badge" title="Verified with a live face check">${BADGE_SVG}</span>`;

// ================================================================== helpers

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const $ = (sel, root = app) => root.querySelector(sel);
const $$ = (sel, root = app) => [...root.querySelectorAll(sel)];
const loadingHtml = (text = "") => `<div class="loading"><div class="spinner"></div>${esc(text)}</div>`;

function toast(msg, kind = "") {
  if (msg === "OUT_OF_CREDITS") {
    t3.ensureCredits().then((ok) => toast(ok ? "Credits topped up. Try that again." : "Your account is out of credits.", ok ? "good" : "bad"));
    return;
  }
  toastEl.textContent = msg;
  toastEl.className = `show ${kind}`;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (toastEl.className = ""), 3800);
}

function busy(btn, on, label = "One moment…") {
  if (!btn) return;
  if (on) {
    btn.dataset.label ??= btn.innerHTML;
    btn.textContent = label;
    btn.disabled = true;
  } else {
    if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
    delete btn.dataset.label;
    btn.disabled = false;
  }
}

let cleanup = null;
/** Swap the screen. `tab` shows the tab bar; `bar: false` hides the top bar. */
function screen(html, { tab = null, title = "", action = "", bar = !!tab } = {}) {
  clearInterval(state.timer);
  state.timer = null;
  cleanup?.();
  cleanup = null;
  app.innerHTML = html;
  app.scrollTop = 0;
  app.classList.toggle("with-tabs", !!tab);
  shell.classList.toggle("immersive", !bar);
  tabs.hidden = !tab;
  $$("button", tabs).forEach((b) => b.classList.toggle("on", b.dataset.go === tab));
  topTitle.textContent = title;
  topAction.innerHTML = action;
  document.querySelector('meta[name="theme-color"]').content = bar ? "#f4f0ea" : "#120e14";
}

function sheet(html, onMount) {
  const wrap = document.createElement("div");
  wrap.className = "sheet-wrap";
  wrap.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  const close = () => wrap.remove();
  wrap.addEventListener("click", (e) => e.target === wrap && close());
  document.body.append(wrap);
  onMount?.(wrap.firstElementChild, close);
  return close;
}

const choiceLabel = (key, value) => CHOICES[key]?.opts[value] ?? value;
const when = (secs) => {
  const d = new Date(secs * 1000);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { day: "numeric", month: "short" });
};
const isProfileMissing = (e) => /create your profile first/.test(e.message);
const ageOf = (birth) => Math.floor((Date.now() - new Date(birth)) / (365.25 * 864e5));

tabs.addEventListener("click", (e) => {
  const b = e.target.closest("[data-go]");
  if (b) go(b.dataset.go);
});

function go(where) {
  ({ discover, likes: likesScreen, matches: matchesScreen, profile: profileScreen, privacy: privacyScreen })[where]?.();
}

// ================================================================== welcome & sign-in

function welcome() {
  if (!t3.configured()) {
    screen(`<div class="pad"><h1>Almost there</h1><p class="muted">This build has no Veil contract set.</p></div>`);
    return;
  }
  const promise = (icon, title, text) => `<div class="promise"><span class="ico">${I(icon)}</span><div><b>${title}</b><span>${text}</span></div></div>`;
  screen(`
    <div class="welcome">
      <div class="aura"></div>
      <div class="inner">
        <div class="logo">veil<span style="color:#f3b3c4">.</span></div>
        <div class="hero">
          <h1>Meet people.<br/><em>Keep yourself.</em></h1>
          <p class="lede">A dating app where your likes, your details and your chats are sealed in hardware. Not even we can look.</p>
          <div class="promises">
            ${promise("face", "Real, verified people", "A live face check on your phone. Your face never leaves it.")}
            ${promise("heart", "Likes stay between two people", "Only the person you like sees it. Nobody else, not even us.")}
            ${promise("lock", "You choose what shows", "Religion, politics, plans: sealed unless you share them.")}
          </div>
          <button class="btn light" id="start">Create account</button>
          ${googleEnabled() ? `<button class="btn ghost-light" id="google">${I("google")} Continue with Google</button>` : ""}
          <button class="btn clear" id="signin" style="margin-top:4px">I already have an account</button>
        </div>
      </div>
    </div>`);
  $("#start").onclick = emailStep;
  $("#signin").onclick = emailStep;
  if (googleEnabled()) $("#google").onclick = googleStep;
}

// Google's button has to be tapped by the person themselves, so it lives in a sheet.
function googleSheet(title, text) {
  let close;
  const token = (nonce) => new Promise((resolve, reject) => {
    close = sheet(`
      <h2>${title}</h2>
      <p class="muted">${text}</p>
      <div id="gbtn" style="display:flex;justify-content:center;min-height:44px;margin:18px 0 8px"></div>
      <button class="btn clear" id="gcancel">Cancel</button>`, (el, c) => {
      $("#gcancel", el).onclick = () => { c(); reject(new Error("Google sign-in was cancelled.")); };
      googleIdToken(nonce, $("#gbtn", el)).then((t) => { c(); resolve(t); }, (e) => { c(); reject(e); });
    });
  });
  return { token, close: () => close?.() };
}

async function googleStep() {
  const g = googleSheet("Continue with Google", "Google only tells Terminal 3's enclave your verified email. Veil gets no contacts, no profile and no access to your Google account.");
  try {
    await t3.signInGoogle(g.token);
    screen(loadingHtml("Setting up your account…"));
    if (!(await t3.ensureCredits())) return creditsScreen("your Google email");
    await afterSignIn();
  } catch (err) {
    g.close();
    if (!/cancelled/.test(err.message)) toast(`Google sign-in failed: ${err.message ?? err}`, "bad");
    welcome();
  }
}

function emailStep(prefill = "") {
  if (typeof prefill !== "string") prefill = "";
  screen(`
    <div class="wizard">
      <div class="wiz-top"><button class="icon-btn" id="back" aria-label="Back">${I("back")}</button></div>
      <div class="body">
        <div class="step-icon">${I("mail")}</div>
        <h1>What's your email?</h1>
        <p class="muted">We'll send a one-time code. No password and no phone number.</p>
        <input id="email" class="big-input" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" value="${esc(prefill)}" />
        <p class="fine" style="text-align:left;margin-top:18px">Your phone checks the enclave's hardware attestation before anything is sent.</p>
      </div>
      <div class="foot"><button class="btn primary" id="next">Send code</button></div>
    </div>`);
  $("#back").onclick = welcome;
  const input = $("#email");
  resends = 0;
  input.focus();
  const submit = async () => {
    const email = input.value.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) return toast("Enter a valid email.", "bad");
    busy($("#next"), true, "Checking the enclave…");
    try {
      await t3.signIn(email, () => codeStep(email));
      screen(loadingHtml("Setting up your account…"));
      if (!(await t3.ensureCredits())) return creditsScreen(email);
      await afterSignIn();
    } catch (err) {
      resends = 0;
      if (/CHANGE_EMAIL/.test(err.message)) return emailStep(email);
      console.error(err);
      toast(`Sign-in failed: ${err.message ?? err}`, "bad");
      emailStep(email);
    }
  };
  $("#next").onclick = submit;
  input.onkeydown = (e) => e.key === "Enter" && submit();
}

let resends = 0;
const RESEND_WAIT = 30;

function codeStep(email) {
  return new Promise((resolve, reject) => {
    screen(`
      <div class="wizard">
        <div class="wiz-top"><button class="icon-btn" id="back" aria-label="Use a different email">${I("back")}</button></div>
        <div class="body">
          <div class="step-icon">${I("key")}</div>
          <h1>Enter your code</h1>
          <p class="muted">${resends ? "We sent a new code to" : "Sent to"} <b style="color:var(--ink)">${esc(email)}</b></p>
          <input id="code" class="otp big-input" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="000000" />
          <div class="resend-row">
            <button class="link-btn" id="resend" disabled>Resend code in <span id="wait">${RESEND_WAIT}</span>s</button>
            <button class="link-btn" id="other">Use a different email</button>
          </div>
          <p class="fine" style="text-align:left;margin-top:14px">Can't find it? Check spam or promotions. Codes expire after a few minutes.</p>
        </div>
        <div class="foot"><button class="btn primary" id="verify">Continue</button></div>
      </div>`);
    const input = $("#code");
    const resend = $("#resend");
    input.focus();
    let left = RESEND_WAIT;
    const timer = setInterval(() => {
      left -= 1;
      if (!document.body.contains(resend)) return clearInterval(timer);
      if (left > 0) return ($("#wait").textContent = left);
      clearInterval(timer);
      resend.disabled = false;
      resend.textContent = "Resend code";
    }, 1000);
    const leave = (why) => { clearInterval(timer); reject(new Error(why)); };
    resend.onclick = () => {
      resends += 1;
      resend.disabled = true;
      resend.textContent = "Sending a new code…";
      leave(t3.RESEND);
    };
    const other = () => { resends = 0; leave("CHANGE_EMAIL"); };
    $("#other").onclick = other;
    $("#back").onclick = other;
    const submit = () => {
      const code = input.value.replace(/\s/g, "");
      if (code.length < 4) return;
      clearInterval(timer);
      busy($("#verify"), true, "Verifying…");
      resolve(code);
    };
    $("#verify").onclick = submit;
    input.oninput = () => input.value.replace(/\D/g, "").length === 6 && submit();
    input.onkeydown = (e) => e.key === "Enter" && submit();
  });
}

// Fallback when automatic starter credits fail: Terminal 3 pre-funds anyone
// who claims an account with the same email, and it resolves to the same DID.
function creditsScreen(email) {
  screen(`
    <div class="wizard">
      <div class="wiz-top"></div>
      <div class="body">
        <div class="step-icon">${I("key")}</div>
        <h1>One quick step</h1>
        <p class="muted">Every action on Veil runs on your own account in Terminal 3's network, so nobody else, including us, can act for you. Your account needs free starter credits.</p>
        <p>Open Terminal 3's page and sign in with <b>${esc(email)}</b>. It's the same account, so you only do this once.</p>
        <a class="btn ghost" href="https://www.terminal3.io/claim-page" target="_blank" rel="noopener noreferrer" style="margin:18px 0 10px">Get free credits ↗</a>
      </div>
      <div class="foot"><button class="btn primary" id="again">I've done it, continue</button></div>
    </div>`);
  $("#again").onclick = async (e) => {
    busy(e.currentTarget, true, "Checking…");
    if (await t3.ensureCredits()) return afterSignIn();
    busy(e.currentTarget, false);
    toast("No credits yet. It can take a minute after claiming.", "bad");
  };
}

async function loadMe() {
  const res = await t3.call("my_profile");
  state.profile = res.profile;
  state.verified = !!res.verified;
  loadSettings();
}

async function loadSettings() {
  try {
    state.settings = await t3.call("my_settings");
  } catch {}
  refreshLikesDot();
}

async function refreshLikesDot() {
  try {
    const r = await t3.call("likes_you");
    state.likes = r;
    const dot = document.getElementById("likes-dot");
    if (dot) dot.hidden = !(r.likes?.length);
  } catch {}
}

async function afterSignIn() {
  screen(loadingHtml("Opening your vault…"));
  try {
    await loadMe();
    discover();
  } catch (err) {
    if (isProfileMissing(err)) return wizard();
    toast(err.message, "bad");
    privacyScreen();
  }
}

// ================================================================== profile wizard

const blankProfile = () => ({
  name: "", birth_date: "", gender: "", interested_in: [], age_min: 21, age_max: 35, city: "", bio: "",
  photos: [], prompts: [], vitals: {}, show: [], dealbreakers: {},
});

const STEPS = ["name", "birthday", "gender", "into", "city", "photos", "prompts", "details", "bio"];
const STEP_ICON = { name: "user", birthday: "cake", gender: "users", into: "heart", city: "pin", photos: "image", prompts: "quote", details: "eye", bio: "text" };

/** New profile: walk every step. Editing: open one step, Save writes it. */
function wizard(only = null) {
  const draft = structuredClone(state.profile ?? blankProfile());
  draft.vitals ??= {};
  draft.show ??= [];
  draft.dealbreakers ??= {};
  let i = only ? STEPS.indexOf(only) : 0;

  const render = () => {
    const step = STEPS[i];
    const last = only || i === STEPS.length - 1;
    screen(`
      <div class="wizard">
        <div class="wiz-top">
          <button class="icon-btn" id="back" aria-label="Back">${I(only ? "x" : "back")}</button>
          ${only ? "" : `<div class="progress"><i style="width:${((i + 1) / STEPS.length) * 100}%"></i></div>`}
        </div>
        <div class="body"><div class="step-icon">${I(STEP_ICON[step])}</div>${stepHtml(step, draft)}</div>
        <div class="foot"><button class="btn primary" id="next">${only ? "Save" : last ? "Create my profile" : "Next"}</button></div>
      </div>`);
    bindStep(step, draft);
    $("#back").onclick = () => (only ? profileScreen() : i > 0 ? (i--, render()) : welcome());
    $("#next").onclick = async () => {
      const problem = readStep(step, draft);
      if (problem) return toast(problem, "bad");
      if (!last) return i++, render();
      const btn = $("#next");
      busy(btn, true, "Sealing…");
      try {
        await t3.call("save_profile", draft);
        const isNew = !state.profile;
        const photosChanged = JSON.stringify(state.profile?.photos) !== JSON.stringify(draft.photos);
        state.profile = draft;
        if (photosChanged) state.verified = false;
        state.feed = [];
        if (isNew) return verifyIntro("new");
        toast(photosChanged ? "Saved. Your photos changed, so verify again to keep your badge." : "Saved inside the enclave.", "good");
        profileScreen();
      } catch (err) {
        busy(btn, false);
        toast(err.message, "bad");
      }
    };
  };
  render();
}

function stepHtml(step, d) {
  switch (step) {
    case "name":
      return `<h1>What's your first name?</h1><p class="muted">This is how you'll appear on Veil.</p>
        <input id="name" class="big-input" maxlength="40" autocomplete="given-name" value="${esc(d.name)}" placeholder="First name" />`;
    case "birthday":
      return `<h1>When's your birthday?</h1><p class="muted">People see your age, never this date. <span class="seal">${I("lock")}sealed</span></p>
        <input id="bday" type="date" class="big-input" value="${esc(d.birth_date)}" max="${new Date(Date.now() - 18 * 365.25 * 864e5).toISOString().slice(0, 10)}" />
        <p class="fine" style="text-align:left">You must be 18 or older.</p>`;
    case "gender":
      return `<h1>Which best describes you?</h1><p class="muted">Shown on your profile.</p>
        <div class="stack">${Object.entries(GENDERS).map(([v, l]) => `<button class="choice ${d.gender === v ? "on" : ""}" data-g="${v}">${l}</button>`).join("")}</div>`;
    case "into":
      return `<h1>Who would you like to meet?</h1><p class="muted">Used only for matching. <span class="seal">${I("lock")}sealed</span></p>
        <div class="stack" style="margin-bottom:22px">${Object.entries({ woman: "Women", man: "Men", nonbinary: "Nonbinary people" })
          .map(([v, l]) => `<button class="choice ${d.interested_in.includes(v) ? "on" : ""}" data-into="${v}">${l}</button>`).join("")}</div>
        <div class="row">
          <label class="field"><span>Ages from</span><input id="amin" type="number" inputmode="numeric" min="18" max="100" value="${d.age_min}" /></label>
          <label class="field"><span>to</span><input id="amax" type="number" inputmode="numeric" min="18" max="100" value="${d.age_max}" /></label>
        </div>`;
    case "city":
      return `<h1>Where do you live?</h1><p class="muted">Just your city. Veil never asks for your location.</p>
        <input id="city" class="big-input" maxlength="60" autocomplete="address-level2" value="${esc(d.city)}" placeholder="Bengaluru" />`;
    case "photos":
      return `<h1>Pick your photos</h1><p class="muted">Include at least one clear photo of your face so you can get verified. Location and camera data are stripped on your phone.</p>
        <div class="photo-grid" id="pgrid"></div><input type="file" id="pin" accept="image/*" multiple hidden />`;
    case "prompts":
      return `<h1>Give them something to talk about</h1><p class="muted">Answer up to 3 prompts. People can like a specific answer.</p>
        <div id="plist"></div>
        <button class="btn ghost slim" id="padd">${I("plus")} Add a prompt</button>`;
    case "details":
      return `<h1>Your details</h1><p class="muted">All optional and <b style="color:var(--ink)">hidden unless you tap Show</b>. Hidden answers still help match you, privately, inside the enclave.</p>
        <div id="vlist"></div>`;
    case "bio":
      return `<h1>Anything else?</h1><p class="muted">A short line in your own words. Optional.</p>
        <textarea id="bio" rows="5" maxlength="500" placeholder="Weekend trekker, terrible at chess, great at chai.">${esc(d.bio)}</textarea>`;
  }
}

function bindStep(step, d) {
  if (step === "gender")
    $$("[data-g]").forEach((b) => (b.onclick = () => { d.gender = b.dataset.g; $$("[data-g]").forEach((x) => x.classList.toggle("on", x === b)); }));
  if (step === "into")
    $$("[data-into]").forEach((b) => (b.onclick = () => {
      const v = b.dataset.into;
      d.interested_in = d.interested_in.includes(v) ? d.interested_in.filter((x) => x !== v) : [...d.interested_in, v];
      b.classList.toggle("on");
    }));
  if (step === "photos") {
    const grid = $("#pgrid");
    const input = $("#pin");
    const draw = () => {
      grid.innerHTML = Array.from({ length: 6 }, (_, k) =>
        d.photos[k]
          ? `<div class="slot filled"><img src="${d.photos[k]}" alt=""/><button class="rm" data-rm="${k}" aria-label="Remove">${I("x")}</button>${k === 0 ? '<span class="main">Main</span>' : ""}</div>`
          : `<button class="slot add" data-add aria-label="Add photo"><span class="plus">${I("plus")}</span></button>`,
      ).join("");
    };
    draw();
    grid.onclick = (e) => {
      if (e.target.closest("[data-add]")) input.click();
      const rm = e.target.closest("[data-rm]");
      if (rm) { d.photos.splice(Number(rm.dataset.rm), 1); draw(); }
    };
    input.onchange = async () => {
      for (const file of input.files) {
        if (d.photos.length >= 6) break;
        try { d.photos.push(await cleanPhoto(file)); } catch (err) { toast(err.message, "bad"); }
      }
      input.value = "";
      draw();
    };
  }
  if (step === "prompts") {
    const list = $("#plist");
    const draw = () => {
      list.innerHTML = d.prompts.map((p, k) => `
        <div class="prompt-edit" data-k="${k}">
          <select data-q>${PROMPTS.concat(PROMPTS.includes(p.question) ? [] : [p.question])
            .map((q) => `<option ${q === p.question ? "selected" : ""}>${esc(q)}</option>`).join("")}</select>
          <textarea data-a rows="2" maxlength="300" placeholder="Your answer">${esc(p.answer)}</textarea>
          <button class="rmp" data-rmp="${k}">Remove</button>
        </div>`).join("");
      $("#padd").hidden = d.prompts.length >= 3;
    };
    draw();
    list.oninput = (e) => {
      const box = e.target.closest("[data-k]");
      if (!box) return;
      const p = d.prompts[Number(box.dataset.k)];
      if (e.target.matches("[data-q]")) p.question = e.target.value;
      if (e.target.matches("[data-a]")) p.answer = e.target.value;
    };
    list.onclick = (e) => {
      const rm = e.target.closest("[data-rmp]");
      if (rm) { d.prompts.splice(Number(rm.dataset.rmp), 1); draw(); }
    };
    $("#padd").onclick = () => {
      const used = new Set(d.prompts.map((p) => p.question));
      d.prompts.push({ question: PROMPTS.find((q) => !used.has(q)), answer: "" });
      draw();
      $$("[data-a]").at(-1)?.focus();
    };
  }
  if (step === "details") detailsEditor($("#vlist"), d);
}

function detailsEditor(root, d) {
  const eye = (key) => {
    const shown = d.show.includes(key);
    return `<button class="eye ${shown ? "shown" : ""}" data-eye="${key}">${shown ? I("eye") + "Shown" : I("lock") + "Hidden"}</button>`;
  };
  const row = (key) => {
    if (key === "height")
      return `<div class="vital-row">${I("ruler")}<div><span class="label">Height (cm)</span><input data-v="height" type="number" inputmode="numeric" min="120" max="230" value="${esc(d.vitals.height ?? "")}" placeholder="Add"/></div>${eye("height")}</div>`;
    if (TEXTS[key])
      return `<div class="vital-row">${I(TEXTS[key].icon)}<div><span class="label">${TEXTS[key].label}</span><input data-v="${key}" maxlength="60" value="${esc(d.vitals[key] ?? "")}" placeholder="Add"/></div>${eye(key)}</div>`;
    const c = CHOICES[key];
    return `<div class="vital-row">${I(c.icon)}<div><span class="label">${c.label}</span><select data-v="${key}"><option value="">Prefer not to say</option>${Object.entries(c.opts)
      .map(([v, l]) => `<option value="${v}" ${d.vitals[key] === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>${eye(key)}</div>`;
  };
  root.innerHTML = GROUPS.map(([title, keys]) => `<div class="section-title">${title}</div><div class="vgroup">${keys.map(row).join("")}</div>`).join("");
  root.oninput = root.onchange = (e) => {
    const k = e.target.dataset.v;
    if (!k) return;
    const v = e.target.value.trim();
    if (v) d.vitals[k] = v;
    else delete d.vitals[k];
  };
  root.onclick = (e) => {
    const b = e.target.closest("[data-eye]");
    if (!b) return;
    const k = b.dataset.eye;
    d.show = d.show.includes(k) ? d.show.filter((x) => x !== k) : [...d.show, k];
    b.outerHTML = eye(k);
  };
}

function readStep(step, d) {
  switch (step) {
    case "name":
      d.name = $("#name").value.trim();
      return d.name ? "" : "Add your first name.";
    case "birthday":
      d.birth_date = $("#bday").value;
      if (!d.birth_date) return "Add your birthday.";
      return ageOf(d.birth_date) >= 18 ? "" : "You must be 18 or older to use Veil.";
    case "gender":
      return d.gender ? "" : "Choose one.";
    case "into":
      d.age_min = Number($("#amin").value);
      d.age_max = Number($("#amax").value);
      if (!d.interested_in.length) return "Choose at least one.";
      return d.age_min >= 18 && d.age_min <= d.age_max && d.age_max <= 100 ? "" : "Ages must be between 18 and 100.";
    case "city":
      d.city = $("#city").value.trim();
      return d.city ? "" : "Add your city.";
    case "photos":
      return d.photos.length ? "" : "Add at least one photo.";
    case "prompts":
      d.prompts = d.prompts.filter((p) => p.answer.trim()).map((p) => ({ question: p.question, answer: p.answer.trim() }));
      return "";
    case "details":
      d.show = d.show.filter((k) => d.vitals[k]);
      if (d.vitals.height && !(d.vitals.height >= 120 && d.vitals.height <= 230)) return "Height must be 120-230 cm.";
      return "";
    case "bio":
      d.bio = $("#bio").value.trim();
      return "";
  }
  return "";
}

// ================================================================== face verification

const verifyExit = (from) => (from === "new" ? discover() : profileScreen());

function verifyIntro(from = "profile") {
  screen(`
    <div class="verify">
      <div class="aura"></div>
      <div><button class="icon-btn" id="close" aria-label="Close">${I("x")}</button></div>
      <div class="hero-badge">${BADGE_SVG}</div>
      <h1>${from === "new" ? "Last step: get verified" : "Get verified"}</h1>
      <p class="muted">Show people you're really you. It takes about 20 seconds.</p>
      <div class="points">
        <div>${I("face")}<span>A quick live check: look at the camera, turn your head, blink.</span></div>
        <div>${I("phone")}<span>It runs on your phone. The camera picture is never uploaded or saved.</span></div>
        <div>${I("shield")}<span>Only a face fingerprint goes into the enclave. It confirms you match your photos and aren't verified on another account. Nobody can read it, including us.</span></div>
      </div>
      <div class="grow"></div>
      <button class="btn light" id="go">${I("camera")} Start the check</button>
      <button class="btn clear" id="later">Not now</button>
    </div>`);
  $("#close").onclick = () => verifyExit(from);
  $("#later").onclick = () => verifyExit(from);
  $("#go").onclick = () => verifyCamera(from);
}

async function verifyCamera(from) {
  screen(`
    <div class="verify">
      <div class="aura"></div>
      <div><button class="icon-btn" id="close" aria-label="Close">${I("x")}</button></div>
      <div class="cam"><video id="cam" playsinline muted></video><div class="ring" id="ring"></div></div>
      <div class="meter"><i id="meter"></i></div>
      <h2 id="say">Getting ready…</h2>
      <p class="muted small">Good light helps. Take off sunglasses.</p>
    </div>`);
  let stop = () => {};
  let cancelled = false;
  cleanup = () => { cancelled = true; stop(); };
  $("#close").onclick = () => verifyIntro(from);
  const say = (text, progress) => {
    const s = document.getElementById("say");
    if (!s) return;
    s.textContent = text;
    document.getElementById("meter").style.width = `${Math.round(progress * 100)}%`;
    document.getElementById("ring").classList.toggle("ok", progress >= 0.25);
  };
  try {
    let result;
    let photos;
    if (t3.isMock()) {
      // Dev preview without a camera: walk through the steps.
      for (const [text, p] of [["Fit your face in the oval", 0], ["Slowly turn your head to one side", 0.25], ["Now turn to the other side", 0.5], ["Look at the camera and blink", 0.75], ["Hold still…", 1]]) {
        say(text, p);
        await new Promise((r) => setTimeout(r, 700));
      }
      result = { selfie: Array(128).fill(0.5), live: true };
      photos = state.profile.photos.map(() => Array(128).fill(0.5));
    } else {
      const face = await import("./face.js");
      await face.load((t) => say(t, 0));
      if (cancelled) return;
      stop = await face.openCamera(document.getElementById("cam"));
      if (cancelled) return stop();
      result = await face.liveCheck(document.getElementById("cam"), say);
      stop();
      say("Checking your photos…", 1);
      photos = [];
      for (const src of state.profile.photos) photos.push(await face.photoFingerprint(src));
      if (!photos.some((p) => p.length)) throw new Error("We couldn't find your face in your photos. Add a clear photo of your face first.");
    }
    if (cancelled) return;
    if (!result.live) throw new Error("The live check didn't pass. Try again facing a window or a lamp.");
    say("Sealing your result…", 1);
    await t3.call("verify_face", { selfie: result.selfie, photos, live: result.live });
    state.verified = true;
    verifyDone(from);
  } catch (err) {
    stop();
    if (cancelled) return;
    const denied = err?.name === "NotAllowedError" || err?.name === "NotFoundError";
    verifyFailed(from, denied ? "Veil needs your camera for the check. Allow camera access in your browser settings and try again." : err.message ?? String(err));
  }
}

function verifyDone(from) {
  screen(`
    <div class="verify">
      <div class="aura"></div>
      <div class="grow"></div>
      <div class="hero-badge">${BADGE_SVG}</div>
      <h1>You're verified</h1>
      <p class="muted">The badge now shows on your profile. If you change your photos, you'll verify again.</p>
      <div class="grow"></div>
      <button class="btn light" id="go">${from === "new" ? "Start meeting people" : "Done"}</button>
    </div>`);
  $("#go").onclick = () => verifyExit(from);
}

function verifyFailed(from, message) {
  screen(`
    <div class="verify">
      <div class="aura"></div>
      <div><button class="icon-btn" id="close" aria-label="Close">${I("x")}</button></div>
      <div class="grow"></div>
      <div class="hero-badge" style="color:#ffb4a8;background:rgba(255,180,168,.12)">${I("face")}</div>
      <h1>Not quite</h1>
      <p class="muted">${esc(message)}</p>
      <div class="grow"></div>
      <button class="btn light" id="retry">Try again</button>
      <button class="btn clear" id="photos">Change my photos</button>
    </div>`);
  $("#close").onclick = () => verifyExit(from);
  $("#retry").onclick = () => verifyCamera(from);
  $("#photos").onclick = () => wizard("photos");
}

// ================================================================== discover

const filtersBtn = `<button class="icon-btn" id="prefs" aria-label="Filters">${I("sliders")}</button>`;

async function discover() {
  if (!state.feed.length) {
    screen(loadingHtml("Finding people…"), { tab: "discover", action: filtersBtn });
    $("#prefs", topAction).onclick = preferences;
    try {
      state.feed = (await t3.call("feed")).people ?? [];
    } catch (err) {
      if (isProfileMissing(err)) return wizard();
      screen(`<div class="empty"><p>${esc(err.message)}</p><button class="btn ghost slim" id="retry" style="margin:auto">Try again</button></div>`, { tab: "discover", action: filtersBtn });
      $("#retry").onclick = discover;
      return;
    }
  }
  const p = state.feed[0];
  if (!p) {
    screen(`
      <div class="empty">
        <div class="art">${I("moon")}</div>
        <h2>You're all caught up</h2>
        <p class="muted">Veil only shows people you're both open to, who pass each other's private filters. Every new person who joins makes it better.</p>
        <button class="btn ghost slim" id="again" style="margin:14px auto 0">Look again</button>
        ${state.canRewind ? `<button class="btn clear" id="rewind" style="margin:4px auto 0">${I("rewind")} Undo last skip</button>` : ""}
      </div>`, { tab: "discover", action: filtersBtn });
    $("#prefs", topAction).onclick = preferences;
    $("#rewind")?.addEventListener("click", rewindLast);
    $("#again").onclick = () => { state.feed = []; discover(); };
    return;
  }

  const banner = !state.verified && !state.bannerHidden
    ? `<button class="verify-banner" id="getv">${BADGE}<span class="grow"><b>Get your verified badge</b><span>A 20-second face check that never leaves your phone.</span></span>${I("chev", "i chev")}</button>`
    : "";
  screen(`
    <div class="person" id="person">
      ${banner}
      <div class="person-head"><h1>${esc(p.name)}</h1>${p.verified ? BADGE : ""}${p.demo ? '<span class="tag">Demo profile</span>' : ""}</div>
      ${personBlocks(p, true)}
      <div class="below">
        <p class="fine">Tap ♥ on a photo or answer. Only ${esc(p.name)} will see your like.</p>
        <button class="report-link" id="report">Report or block ${esc(p.name)}</button>
      </div>
    </div>
    ${state.canRewind ? `<button class="rewind" id="rewind" aria-label="Undo last skip">${I("rewind")}</button>` : ""}
    <button class="skip" id="skip" aria-label="Skip">${I("x")}</button>`, { tab: "discover", action: filtersBtn });
  $("#prefs", topAction).onclick = preferences;
  $("#rewind")?.addEventListener("click", rewindLast);
  $("#getv")?.addEventListener("click", () => verifyIntro("profile"));

  $$(".heart").forEach((h) => (h.onclick = () => likeSheet(p, h.dataset.kind, Number(h.dataset.index))));
  $("#skip").onclick = async (e) => {
    e.currentTarget.disabled = true;
    $("#person").classList.add("leaving");
    try {
      await Promise.all([t3.call("pass", { to: p.id }), new Promise((r) => setTimeout(r, 260))]);
      state.feed.shift();
      state.canRewind = true;
      discover();
    } catch (err) {
      $("#person")?.classList.remove("leaving");
      e.currentTarget.disabled = false;
      toast(err.message, "bad");
    }
  };
  $("#report").onclick = () => reportSheet(p, () => { state.feed.shift(); discover(); });
}

async function rewindLast(e) {
  e.currentTarget.disabled = true;
  try {
    const r = await t3.call("rewind");
    state.canRewind = false;
    if (r.person) state.feed.unshift(r.person);
    discover();
  } catch (err) {
    state.canRewind = false;
    toast(err.message, "bad");
    discover();
  }
}

/** A Hinge-style vertical profile: photos interleaved with details, bio and prompts. */
function personBlocks(p, likeable) {
  const heart = (kind, k) => (likeable ? `<button class="heart" data-kind="${kind}" data-index="${k}" aria-label="Like">${I("heart")}</button>` : "");
  const photo = (k) => `<div class="item photo"><img src="${p.photos[k]}" alt="${esc(p.name)}, photo ${k + 1}" loading="lazy"/>${heart("photo", k)}</div>`;
  const prompt = (k) => `<div class="item prompt"><div class="q">${esc(p.prompts[k].question)}</div><div class="a">${esc(p.prompts[k].answer)}</div>${heart("prompt", k)}</div>`;
  const v = p.vitals ?? {};
  const strip = [[I("cake"), p.age], v.height && [I("ruler"), `${v.height} cm`], [I("pin"), p.city]].filter(Boolean);
  const rows = [
    ...Object.entries(TEXTS).filter(([k]) => v[k]).map(([k, t]) => [I(t.icon), v[k]]),
    ...Object.entries(CHOICES).filter(([k]) => v[k]).map(([k, c]) => [I(c.icon), choiceLabel(k, v[k])]),
  ];
  const vitals = `<div class="item"><div class="vitals">${strip.map(([ic, t]) => `<span>${ic}${esc(t)}</span>`).join("")}</div>${rows.length ? `<div class="vitals-more">${rows.map(([ic, t]) => `<span>${ic}${esc(t)}</span>`).join("")}</div>` : ""}</div>`;

  const out = [];
  const photos = p.photos.map((_, k) => k);
  const prompts = p.prompts.map((_, k) => k);
  if (photos.length) out.push(photo(photos.shift()));
  out.push(vitals);
  if (prompts.length) out.push(prompt(prompts.shift()));
  if (photos.length) out.push(photo(photos.shift()));
  if (p.bio) out.push(`<div class="item bio">${esc(p.bio)}</div>`);
  while (photos.length || prompts.length) {
    if (photos.length) out.push(photo(photos.shift()));
    if (prompts.length) out.push(prompt(prompts.shift()));
  }
  return out.join("");
}

function likeSheet(p, kind, index) {
  const preview = kind === "photo"
    ? `<div class="preview"><img src="${p.photos[index]}" alt=""/></div>`
    : `<div class="preview prompt"><div class="q">${esc(p.prompts[index].question)}</div><div class="a">${esc(p.prompts[index].answer)}</div></div>`;
  sheet(`
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:12px"><h2 style="margin:0">${esc(p.name)}</h2>${p.verified ? BADGE : ""}</div>
    ${preview}
    <textarea id="note" rows="2" maxlength="200" placeholder="Add a comment to stand out"></textarea>
    <p class="fine" style="text-align:left;margin:10px 2px 14px">${esc(p.name)} sees it in their Likes. Nobody else ever does.</p>
    <div class="like-actions">
      <button class="btn rose" id="rose" ${state.settings.rose_available ? "" : "disabled"} aria-label="Send a rose">${I("rose")}<span>${state.settings.rose_available ? "Rose" : "Rose used"}</span></button>
      <button class="btn accent" id="send">${I("heart")} Send like</button>
    </div>
    <p class="fine" style="margin-top:8px">A rose puts you first in their Likes. You get one a day.</p>`,
    (el, close) => {
      const send = async (e, rose) => {
        busy(e.currentTarget, true, rose ? "Sending your rose…" : "Sending…");
        try {
          const res = await t3.call("like", { to: p.id, rose, target: { kind, index, note: $("#note", el).value.trim() } });
          if (rose) state.settings.rose_available = false;
          close();
          state.feed.shift();
          state.canRewind = false;
          if (res.matched) {
            state.matches = [];
            celebrate(p);
          } else {
            toast(rose ? "Rose sent. You'll be first in their Likes." : "Like sent.");
            discover();
          }
        } catch (err) {
          busy(e.currentTarget, false);
          toast(err.message, "bad");
        }
      };
      $("#send", el).onclick = (e) => send(e, false);
      $("#rose", el).onclick = (e) => send(e, true);
    });
}

function celebrate(p) {
  const wrap = document.createElement("div");
  wrap.className = "celebrate";
  wrap.innerHTML = `
    <div class="aura"></div>
    <div class="pair"><img src="${state.profile?.photos?.[0] ?? ""}" alt=""/><img src="${p.photos[0]}" alt=""/></div>
    <h1>It's a match</h1>
    <p>You and ${esc(p.name)} liked each other.<br/>Only the two of you can read this chat.</p>
    <button class="btn light" id="chat-now">Send a message</button>
    <button class="btn clear" id="keep">Keep looking</button>`;
  document.body.append(wrap);
  wrap.querySelector("#keep").onclick = () => { wrap.remove(); discover(); };
  wrap.querySelector("#chat-now").onclick = async () => {
    wrap.remove();
    state.matches = (await t3.call("matches")).matches ?? [];
    const m = state.matches.find((x) => x.person.id === p.id);
    m ? chat(m) : matchesScreen();
  };
}

function reportSheet(p, done) {
  const reasons = ["Fake profile or scam", "Inappropriate photos", "Harassment or hate", "Seems underage", "Something else"];
  sheet(`
    <h2>Report ${esc(p.name)}</h2>
    <p class="muted small">They'll be blocked right away and won't be told.</p>
    <div class="stack" id="reasons">${reasons.map((r) => `<button class="choice" data-r="${esc(r)}">${r}</button>`).join("")}</div>
    <textarea id="more" rows="2" maxlength="300" placeholder="Anything we should know? (optional)" style="margin-top:12px"></textarea>
    <button class="btn danger" id="go" style="margin-top:12px" disabled>Report and block</button>`,
    (el, close) => {
      let reason = "";
      $("#reasons", el).onclick = (e) => {
        const b = e.target.closest("[data-r]");
        if (!b) return;
        reason = b.dataset.r;
        $$("[data-r]", el).forEach((x) => x.classList.toggle("on", x === b));
        $("#go", el).disabled = false;
      };
      $("#go", el).onclick = async (e) => {
        busy(e.currentTarget, true, "Reporting…");
        const extra = $("#more", el).value.trim();
        try {
          await t3.call("report", { target: p.id, reason: extra ? `${reason}: ${extra}` : reason });
          close();
          toast("Reported. You won't see each other again.", "good");
          done();
        } catch (err) {
          busy(e.currentTarget, false);
          toast(err.message, "bad");
        }
      };
    });
}

// Private filters: age, who you're open to, and dealbreakers. Saved into the
// sealed profile and applied inside the enclave.
function preferences() {
  const d = structuredClone(state.profile);
  d.dealbreakers ??= {};
  sheet(`
    <h2>Your filters</h2>
    <p class="muted small">Applied inside the enclave. Nobody, including Veil, can see them. People who left a detail blank still show up.</p>
    <div class="section-title">Open to</div>
    <div class="chips" id="into">${Object.entries(GENDERS).map(([v, l]) => `<button class="chip ${d.interested_in.includes(v) ? "on" : ""}" data-into="${v}">${l}</button>`).join("")}</div>
    <div class="row" style="margin-top:14px">
      <label class="field"><span>Ages from</span><input id="amin" type="number" inputmode="numeric" value="${d.age_min}"/></label>
      <label class="field"><span>to</span><input id="amax" type="number" inputmode="numeric" value="${d.age_max}"/></label>
    </div>
    <div class="section-title">Dealbreakers</div>
    ${Object.entries(CHOICES).map(([k, c]) => `
      <div style="margin-bottom:16px"><div style="font-weight:650;font-size:14px;margin-bottom:8px;display:flex;align-items:center;gap:8px">${I(c.icon)}${c.label} <span class="muted" style="font-weight:500">${d.dealbreakers[k] ? "· only these" : "· anyone"}</span></div>
      <div class="chips" data-db="${k}">${Object.entries(c.opts).map(([v, l]) => `<button class="chip ${d.dealbreakers[k]?.includes(v) ? "on" : ""}" data-v="${v}">${l}</button>`).join("")}</div></div>`).join("")}
    <button class="btn primary" id="save" style="margin-top:8px">Save filters</button>`,
    (el, close) => {
      $("#into", el).onclick = (e) => {
        const b = e.target.closest("[data-into]");
        if (!b) return;
        const v = b.dataset.into;
        d.interested_in = d.interested_in.includes(v) ? d.interested_in.filter((x) => x !== v) : [...d.interested_in, v];
        b.classList.toggle("on");
      };
      $$("[data-db]", el).forEach((group) => (group.onclick = (e) => {
        const b = e.target.closest("[data-v]");
        if (!b) return;
        const k = group.dataset.db;
        const cur = new Set(d.dealbreakers[k] ?? []);
        cur.has(b.dataset.v) ? cur.delete(b.dataset.v) : cur.add(b.dataset.v);
        if (cur.size) d.dealbreakers[k] = [...cur];
        else delete d.dealbreakers[k];
        b.classList.toggle("on");
        group.previousElementSibling.querySelector(".muted").textContent = cur.size ? "· only these" : "· anyone";
      }));
      $("#save", el).onclick = async (e) => {
        d.age_min = Number($("#amin", el).value);
        d.age_max = Number($("#amax", el).value);
        if (!d.interested_in.length) return toast("Choose who you're open to.", "bad");
        busy(e.currentTarget, true, "Sealing…");
        try {
          await t3.call("save_profile", d);
          state.profile = d;
          state.feed = [];
          close();
          toast("Filters saved privately.", "good");
          discover();
        } catch (err) {
          busy(e.currentTarget, false);
          toast(err.message, "bad");
        }
      };
    });
}

// ================================================================== matches & chat

// ================================================================== likes you

function whatTheyLiked(l) {
  const me = state.profile;
  if (!l || !me) return "";
  if (l.kind === "photo" && me.photos[l.index]) return `<div class="liked-what photo"><img src="${me.photos[l.index]}" alt="Your photo"/></div>`;
  const q = me.prompts[l.index];
  return q ? `<div class="liked-what prompt"><div class="q">${esc(q.question)}</div><div class="a">${esc(q.answer)}</div></div>` : "";
}

async function likesScreen() {
  screen(loadingHtml(), { tab: "likes" });
  let r;
  try {
    r = await t3.call("likes_you");
    state.likes = r;
    const dot = document.getElementById("likes-dot");
    if (dot) dot.hidden = !(r.likes?.length);
  } catch (err) {
    if (isProfileMissing(err)) return wizard();
    return screen(`<div class="empty"><p>${esc(err.message)}</p></div>`, { tab: "likes" });
  }
  const likes = r.likes ?? [];
  const hidden = r.hidden ?? [];
  const card = (x, k, list) => `<button class="like-card${x.rose ? " has-rose" : ""}" data-list="${list}" data-k="${k}">
      <img src="${x.person.photos[0]}" alt=""/>
      ${x.rose ? `<span class="rose-tag">${I("rose")} Rose</span>` : ""}
      <span class="who"><b>${esc(x.person.name)}${x.person.verified ? BADGE : ""}</b>${x.liked?.note ? `<small>“${esc(x.liked.note)}”</small>` : `<small>Liked your ${x.liked?.kind === "prompt" ? "answer" : "photo"}</small>`}</span>
    </button>`;
  screen(`
    <div class="pad" style="padding-bottom:4px"><h1>Likes you</h1>
      <p class="muted small">${likes.length ? `${likes.length} ${likes.length === 1 ? "person likes" : "people like"} you. Only you can see this.` : ""}</p></div>
    ${likes.length ? `<div class="like-grid">${likes.map((x, k) => card(x, k, "likes")).join("")}</div>` : `
      <div class="empty" style="padding-top:20px"><div class="art">${I("heart")}</div><h2>No likes yet</h2>
      <p class="muted">When someone likes a photo or answer of yours, they'll show up here with what they liked. A complete profile with three prompts gets far more likes.</p></div>`}
    ${hidden.length ? `<button class="section-row hidden-likes" id="show-hidden">${I("eye")}<span class="grow">Hidden by your words</span><small>${hidden.length}</small>${I("chev", "i chev")}</button>
      <div class="like-grid" id="hidden-grid" hidden>${hidden.map((x, k) => card(x, k, "hidden")).join("")}</div>` : ""}`, { tab: "likes" });
  $$(".like-card").forEach((b) => (b.onclick = () => likeDetail((b.dataset.list === "hidden" ? hidden : likes)[Number(b.dataset.k)])));
  $("#show-hidden")?.addEventListener("click", () => { const g = $("#hidden-grid"); g.hidden = !g.hidden; });
}

function likeDetail(x) {
  const p = x.person;
  const l = x.liked;
  const said = l ? `${esc(p.name)} ${x.rose ? "sent you a rose for" : "liked"} your ${l.kind === "photo" ? "photo" : "answer"}` : `${esc(p.name)} liked you`;
  screen(`
    <div class="person" id="person">
      <div class="like-from">
        <span class="label">${x.rose ? I("rose") : I("heart")} ${said}</span>
        ${whatTheyLiked(l)}
        ${l?.note ? `<div class="their-note">“${esc(l.note)}”</div>` : ""}
      </div>
      <div class="person-head"><h1>${esc(p.name)}</h1>${p.verified ? BADGE : ""}</div>
      ${personBlocks(p, false)}
      <div class="below"><button class="report-link" id="report">Report or block ${esc(p.name)}</button></div>
    </div>
    <button class="skip" id="remove" aria-label="Remove">${I("x")}</button>
    <button class="match-btn" id="match" aria-label="Match">${I("heart")}</button>`, { tab: "likes", title: "Likes you" });
  $("#remove").onclick = async (e) => {
    e.currentTarget.disabled = true;
    try {
      await t3.call("pass", { to: p.id });
      toast(`Removed. ${p.name} won't be told.`);
      likesScreen();
    } catch (err) { e.currentTarget.disabled = false; toast(err.message, "bad"); }
  };
  $("#match").onclick = async (e) => {
    e.currentTarget.disabled = true;
    try {
      const res = await t3.call("like", { to: p.id });
      state.matches = [];
      state.feed = state.feed.filter((f) => f.id !== p.id);
      if (res.matched) celebrate(p);
      else likesScreen();
    } catch (err) { e.currentTarget.disabled = false; toast(err.message, "bad"); }
  };
  $("#report").onclick = () => reportSheet(p, likesScreen);
}

async function matchesScreen() {
  screen(loadingHtml(), { tab: "matches" });
  try {
    state.matches = (await t3.call("matches")).matches ?? [];
  } catch (err) {
    if (isProfileMissing(err)) return wizard();
    return screen(`<div class="empty"><p>${esc(err.message)}</p></div>`, { tab: "matches" });
  }
  if (!state.matches.length) {
    return screen(`
      <div class="pad"><h1>Matches</h1></div>
      <div class="empty" style="padding-top:30px"><div class="art">${I("chat")}</div><h2>No matches yet</h2>
      <p class="muted">When someone you liked likes you back, they'll appear here with what caught their eye.</p></div>`,
      { tab: "matches" });
  }
  const fresh = state.matches.map((m, k) => [m, k]).filter(([m]) => !m.last_message);
  const talking = state.matches.map((m, k) => [m, k]).filter(([m]) => m.last_message)
    .sort((a, b) => b[0].last_message.at - a[0].last_message.at);
  screen(`
    <div class="pad" style="padding-bottom:4px"><h1>Matches</h1></div>
    ${fresh.length ? `<div class="list-title">New matches</div><div class="new-matches">${fresh.map(([m, k]) =>
      `<button data-k="${k}"><img src="${m.person.photos[0]}" alt=""/>${esc(m.person.name)}</button>`).join("")}</div>` : ""}
    ${talking.length ? `<div class="list-title">Conversations</div>${talking.map(([m, k]) => {
      const theirs = m.last_message.from === m.person.id;
      return `<button class="match-row" data-k="${k}"><img src="${m.person.photos[0]}" alt=""/>
        <span class="t"><b>${esc(m.person.name)}${m.person.verified ? BADGE : ""}</b><small>${theirs ? "" : "You: "}${esc(m.last_message.text)}</small></span>
        ${theirs ? '<span class="turn">Your turn</span>' : ""}</button>`;
    }).join("")}` : ""}`, { tab: "matches" });
  $$("[data-k]").forEach((b) => (b.onclick = () => chat(state.matches[Number(b.dataset.k)])));
}

function likedLine(m) {
  const l = m.their_like;
  if (!l) return `You and ${m.person.name} liked each other.`;
  const what = l.kind === "photo" ? "your photo" : `your answer to “${m.person.prompts?.[l.index]?.question ?? "a prompt"}”`;
  return `${m.person.name} liked ${what}${l.note ? `: “${l.note}”` : "."}`;
}

async function chat(m) {
  const p = m.person;
  screen(`
    <div class="chat">
      <div class="chat-head">
        <button class="icon-btn" id="back" aria-label="Back">${I("back")}</button>
        <img src="${p.photos[0]}" alt=""/><b>${esc(p.name)}${p.verified ? BADGE : ""}</b>
        <button class="icon-btn" id="menu" aria-label="Options">${I("more")}</button>
      </div>
      <div class="msgs" id="msgs">
        <div class="liked-note"><span class="card">${esc(likedLine(m))}</span><small>Only you two can read this. Not even Veil.</small></div>
      </div>
      <form class="composer" id="send">
        <input name="text" maxlength="1000" autocomplete="off" placeholder="Message ${esc(p.name)}" enterkeyhint="send"/>
        <button aria-label="Send">${I("send")}</button>
      </form>
    </div>`);
  $("#back").onclick = matchesScreen;
  $("#menu").onclick = () => sheet(`
      <h2>${esc(p.name)}</h2>
      <div class="stack">
        <button class="btn ghost" id="profile">${I("user")} View profile</button>
        <button class="btn ghost" id="unmatch">${I("x")} Unmatch</button>
        <button class="btn ghost" id="rep" style="color:var(--bad)">${I("flag")} Report</button>
      </div>
      <p class="fine">Unmatching deletes this conversation for both of you.</p>`, (el, close) => {
      $("#profile", el).onclick = () => { close(); viewProfile(p, () => chat(m)); };
      $("#unmatch", el).onclick = async (e) => {
        busy(e.currentTarget, true, "Unmatching…");
        try {
          await t3.call("unmatch", { with: p.id });
          close();
          toast("Unmatched. The conversation is gone.", "good");
          matchesScreen();
        } catch (err) { busy(e.currentTarget, false); toast(err.message, "bad"); }
      };
      $("#rep", el).onclick = () => { close(); reportSheet(p, matchesScreen); };
    });

  const box = $("#msgs");
  let last = -1;
  const load = async () => {
    try {
      const res = await t3.call("messages", last >= 0 ? { with: p.id, after: last } : { with: p.id });
      for (const msg of res.messages) {
        last = msg.index;
        box.insertAdjacentHTML("beforeend", `<div class="msg ${msg.mine ? "mine" : ""}"><p>${esc(msg.text)}</p><time>${when(msg.at)}</time></div>`);
      }
      if (res.messages.length) box.scrollTop = box.scrollHeight;
    } catch (err) {
      clearInterval(state.timer);
      toast(err.message, "bad");
    }
  };
  await load();
  state.timer = setInterval(load, 7000);
  $("#send").onsubmit = async (e) => {
    e.preventDefault();
    const input = e.target.text;
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    try {
      await t3.call("send_message", { to: p.id, text });
      await load();
    } catch (err) {
      input.value = text;
      toast(err.message, "bad");
    }
  };
}

function viewProfile(p, back) {
  screen(`
    <div class="person">
      <div class="person-head"><button class="icon-btn" id="back" aria-label="Back" style="margin-left:-8px">${I("back")}</button><h1>${esc(p.name)}</h1>${p.verified ? BADGE : ""}</div>
      ${personBlocks(p, false)}
    </div>`, { tab: "matches" });
  $("#back").onclick = back;
}

// ================================================================== profile

function completion(p) {
  const checks = [p.photos.length >= 3, p.prompts.length >= 3, !!p.bio, (p.show ?? []).length >= 2, state.verified];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

function profileScreen(view = "edit") {
  const p = state.profile;
  if (!p) return wizard();
  const shown = (p.show ?? []).filter((k) => p.vitals?.[k]);
  const hiddenCount = Object.keys(p.vitals ?? {}).length - shown.length;
  const dbCount = Object.keys(p.dealbreakers ?? {}).length;
  const pct = completion(p);
  const seg = `<div class="segment"><button data-view="edit" class="${view === "edit" ? "on" : ""}">Edit</button><button data-view="view" class="${view === "view" ? "on" : ""}">Preview</button></div>`;
  const row = (icon, label, value, attr) => `<button class="section-row" ${attr}>${I(icon)}<span class="grow">${label}</span><small>${value}</small>${I("chev", "i chev")}</button>`;

  if (view === "view") {
    const pv = { ...p, age: ageOf(p.birth_date), verified: state.verified, vitals: Object.fromEntries(shown.map((k) => [k, p.vitals[k]])) };
    screen(`<div class="pad" style="padding-bottom:0">${seg}</div>
      <div class="person" style="padding-top:0"><div class="person-head"><h1>${esc(pv.name)}</h1>${pv.verified ? BADGE : ""}</div>${personBlocks(pv, false)}
      <p class="fine">This is exactly what others see. Everything else stays sealed.</p></div>`, { tab: "profile" });
  } else {
    screen(`
      <div class="pad">
        <div class="me-head">
          <div class="avatar"><img src="${p.photos[0]}" alt=""/>${state.verified ? BADGE : ""}</div>
          <h1>${esc(p.name)}</h1>
          <span class="muted small">${ageOf(p.birth_date)} · ${esc(p.city)}</span>
          <div class="completion">Profile ${pct}% complete<div class="bar"><i style="width:${pct}%"></i></div></div>
        </div>
        ${state.verified ? "" : `<button class="verify-banner" id="getv" style="margin-top:12px">${BADGE}<span class="grow"><b>Get verified</b><span>A 20-second live check. Your face never leaves your phone.</span></span>${I("chev", "i chev")}</button>`}
        ${seg}
        <div class="section">
          ${row("image", "Photos", `${p.photos.length} of 6`, 'data-edit="photos"')}
          ${row("quote", "Prompts", `${p.prompts.length} of 3`, 'data-edit="prompts"')}
          ${row("text", "About you", esc(p.bio || "Add a line"), 'data-edit="bio"')}
        </div>
        <div class="section-title">Privacy</div>
        <div class="section">
          ${row("eye", "Details & visibility", `${shown.length} shown · ${hiddenCount} sealed`, 'data-edit="details"')}
          ${row("sliders", "Filters & dealbreakers", dbCount ? `${dbCount} active` : "None", 'id="filters"')}
          ${row("face", "Verification", state.verified ? "Verified" : "Not yet", 'id="verif"')}
        </div>
        <div class="section-title">Settings</div>
        <div class="section">
          <button class="section-row" id="pause">${I("pause")}<span class="grow">Pause my profile</span><span class="switch ${state.settings.paused ? "on" : ""}"><i></i></span></button>
          ${row("eye", "Hidden words", state.settings.hidden_words?.length ? `${state.settings.hidden_words.length} words` : "None", 'id="hw"')}
        </div>
        <div class="section-title">Basics</div>
        <div class="section">
          ${row("user", "Name", esc(p.name), 'data-edit="name"')}
          ${row("pin", "City", esc(p.city), 'data-edit="city"')}
          ${row("users", "Gender", GENDERS[p.gender] ?? "", 'data-edit="gender"')}
          ${row("heart", "Open to", `${p.interested_in.map((g) => GENDERS[g]).join(", ")} · ${p.age_min}-${p.age_max}`, 'data-edit="into"')}
          ${row("cake", "Birthday", "Sealed", 'data-edit="birthday"')}
        </div>
      </div>`, { tab: "profile" });
    $$("[data-edit]").forEach((b) => (b.onclick = () => wizard(b.dataset.edit)));
    $("#filters").onclick = preferences;
    $("#pause").onclick = togglePause;
    $("#hw").onclick = hiddenWordsSheet;
    $("#verif").onclick = () => (state.verified ? toast("You're verified. The badge lapses if you change your photos.", "good") : verifyIntro("profile"));
    $("#getv")?.addEventListener("click", () => verifyIntro("profile"));
  }
  $$("[data-view]").forEach((b) => (b.onclick = () => profileScreen(b.dataset.view)));
}

async function togglePause(e) {
  const next = !state.settings.paused;
  e.currentTarget.disabled = true;
  try {
    await t3.call("save_settings", { paused: next });
    state.settings.paused = next;
    toast(next ? "Paused. You're hidden from Discover. Your matches and chats stay." : "You're back in Discover.", "good");
  } catch (err) { toast(err.message, "bad"); }
  profileScreen();
}

function hiddenWordsSheet() {
  sheet(`
    <h2>Hidden words</h2>
    <p class="muted small">Likes whose comment contains any of these words go to a separate folder, so you don't have to see them. The list is sealed: nobody else knows it.</p>
    <textarea id="words" rows="4" maxlength="1500" placeholder="One word or phrase per line">${esc((state.settings.hidden_words ?? []).join("\n"))}</textarea>
    <button class="btn primary" id="save" style="margin-top:12px">Save</button>`, (el, close) => {
    $("#save", el).onclick = async (e) => {
      const words = $("#words", el).value.split(/[\n,]/).map((w) => w.trim()).filter(Boolean);
      busy(e.currentTarget, true, "Saving…");
      try {
        await t3.call("save_settings", { hidden_words: words });
        state.settings.hidden_words = [...new Set(words.map((w) => w.toLowerCase()))];
        close();
        toast("Hidden words saved.", "good");
        profileScreen();
      } catch (err) { busy(e.currentTarget, false); toast(err.message, "bad"); }
    };
  });
}

// ================================================================== vault

const googleKey = () => `veil.google.${t3.myDid()}`;
const googleLinked = () => localStorage.getItem(googleKey()) === "1";

async function linkGoogleFlow() {
  if (googleLinked()) return toast("Google is already linked. You can use it next time you sign in.", "good");
  let picked = "";
  const g = googleSheet("Link Google", "Pick the Google account with the same email you use on Veil. After that you can sign in with either. Veil gets no access to your Google account.");
  try {
    const ok = await t3.linkGoogle(async (nonce) => { const t = await g.token(nonce); picked = emailInToken(t); return t; });
    if (!ok) return toast(`${picked || "That Google account"} isn't the email on this account, so it can't be linked. Pick the Google account with the same email.`, "bad");
    localStorage.setItem(googleKey(), "1");
    toast("Google linked. Use “Continue with Google” next time.", "good");
    privacyScreen();
  } catch (err) {
    g.close();
    if (!/cancelled/.test(err.message)) toast(`Couldn't link Google: ${err.message ?? err}`, "bad");
  }
}

async function privacyScreen() {
  const fact = (cls, icon, title, text) => `<div class="fact ${cls}">${I(icon)}<div><b>${title}</b><span>${text}</span></div></div>`;
  screen(`
    <div class="pad">
      <div class="vault-hero"><div class="aura"></div><h2>Your vault</h2>
        <p>Everything you give Veil lives inside Intel TDX enclaves in Terminal 3's network, in storage only Veil's open-source contract can open. The contract has no internet access, so nothing can be sent out.</p></div>
      <div class="section">
        ${fact("shown", "eye", "Shown to people", "Name, age, city, photos, prompts, bio, your verified badge, and only the details you set to Shown.")}
        ${fact("sealed", "lock", "Sealed, used only for matching", "Birthday, who you're open to, age range, hidden details, filters and dealbreakers, your face fingerprint.")}
        ${fact("sealed", "heart", "Never revealed", "Who you skipped, blocked or reported, and your hidden words. A like is seen only by the person you liked.")}
        ${fact("never", "shield", "Never collected", "GPS, contacts, ad ID, device fingerprint, photo metadata, camera images, ID documents. No analytics or ad SDKs.")}
      </div>
      <div class="section-title">Your session</div>
      <div class="section">
        ${fact("", "key", "Your ID (DID)", `<span class="mono">${esc(t3.myDid() ?? "")}</span>`)}
        ${fact("", "cpu", "Credits", '<span class="mono" id="bal">checking…</span>')}
      </div>
      ${googleEnabled() ? `<div class="section-title">Sign-in methods</div>
      <div class="section">
        ${fact("", "mail", "Email code", "Always on. It's how your account was made.")}
        <button class="section-row" id="glink">${I("google")}<span class="grow">${googleLinked() ? "Google linked" : "Link Google account"}</span>${googleLinked() ? I("check") : I("chev")}</button>
      </div>` : ""}
      <div class="section">
        <button class="section-row" id="out">${I("out")}<span class="grow">Sign out</span></button>
        <button class="section-row" id="del" style="color:var(--bad)">${I("trash")}<span class="grow">Delete my account</span></button>
      </div>
    </div>`, { tab: "privacy" });
  if (googleEnabled()) $("#glink").onclick = linkGoogleFlow;
  $("#out").onclick = () => { t3.signOut(); Object.assign(state, { profile: null, verified: false, feed: [], matches: [] }); welcome(); };
  $("#del").onclick = () => sheet(`
      <h2>Delete everything?</h2>
      <p class="muted">This removes your profile, face fingerprint, every like you sent or received, your matches and all conversations from the enclave. It can't be undone. Reports you filed are kept so moderation still works.</p>
      <button class="btn danger" id="yes">Delete my account</button>
      <button class="btn clear" id="no" style="margin-top:6px">Cancel</button>`, (el, close) => {
      $("#no", el).onclick = close;
      $("#yes", el).onclick = async (e) => {
        busy(e.currentTarget, true, "Deleting…");
        try {
          await t3.call("delete_account");
          close();
          t3.signOut();
          Object.assign(state, { profile: null, verified: false, feed: [], matches: [] });
          toast("Your account and everything in it are gone.", "good");
          welcome();
        } catch (err) { busy(e.currentTarget, false); toast(err.message, "bad"); }
      };
    });
  const b = await t3.balance();
  const el = document.getElementById("bal");
  if (el) el.textContent = b ? `${(Number(b.available ?? 0) / 1e6).toLocaleString()} credits` : "unavailable";
}

welcome();
