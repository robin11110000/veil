import * as t3 from "./t3.js";
import { cleanPhoto } from "./photo.js";

// ================================================================== setup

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
    label: "Looking for",
    opts: {
      life_partner: "Someone for life",
      long_term: "Something long-term",
      long_term_open: "Long-term, open to short",
      short_term_open: "Short-term, open to long",
      short_term: "Something casual",
      figuring_out: "Still figuring it out",
    },
  },
  religion: {
    label: "Religion",
    opts: {
      agnostic: "Agnostic", atheist: "Atheist", buddhist: "Buddhist", christian: "Christian", hindu: "Hindu",
      jain: "Jain", jewish: "Jewish", muslim: "Muslim", sikh: "Sikh", spiritual: "Spiritual", other: "Other",
    },
  },
  politics: { label: "Politics", opts: { liberal: "Liberal", moderate: "Moderate", conservative: "Conservative", not_political: "Not political", other: "Other" } },
  drinking: { label: "Drinks", opts: { yes: "Yes", sometimes: "Sometimes", no: "No" } },
  smoking: { label: "Smokes", opts: { yes: "Yes", sometimes: "Sometimes", no: "No" } },
  kids: { label: "Children", opts: { have: "Has children", dont_have: "No children" } },
  family_plans: { label: "Family plans", opts: { want: "Wants children", dont_want: "Doesn't want children", open: "Open to children", not_sure: "Not sure yet" } },
};
const TEXTS = { job: "Work", school: "School", hometown: "Hometown" };
const GENDERS = { woman: "Woman", man: "Man", nonbinary: "Nonbinary" };

const state = { profile: null, feed: [], matches: [], timer: null };

// ================================================================== helpers

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const $ = (sel, root = app) => root.querySelector(sel);
const $$ = (sel, root = app) => [...root.querySelectorAll(sel)];
const ICON = {
  heart: `<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>`,
  x: `<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>`,
  back: `<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>`,
  sliders: `<svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>`,
  send: `<svg viewBox="0 0 24 24"><path d="M3 20l18-8L3 4l3 8-3 8zm3-8h8" stroke="currentColor" stroke-width="0"/></svg>`,
  more: `<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/></svg>`,
  eye: `<svg viewBox="0 0 24 24"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/></svg>`,
  lock: `<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`,
};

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

/** Swap the screen. `tab` lights a tab and shows the bar; omit to hide it. */
function screen(html, { tab = null, title = "", action = "" } = {}) {
  clearInterval(state.timer);
  state.timer = null;
  app.innerHTML = html;
  app.scrollTop = 0;
  app.classList.toggle("with-tabs", !!tab);
  tabs.hidden = !tab;
  $$("button", tabs).forEach((b) => b.classList.toggle("on", b.dataset.go === tab));
  topTitle.textContent = title;
  topAction.innerHTML = action;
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
const heightLabel = (cm) => `${cm} cm`;
const when = (secs) => {
  const d = new Date(secs * 1000);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { day: "numeric", month: "short" });
};
const isProfileMissing = (e) => /create your profile first/.test(e.message);

tabs.addEventListener("click", (e) => {
  const b = e.target.closest("[data-go]");
  if (b) go(b.dataset.go);
});

function go(where) {
  ({ discover, matches: matchesScreen, profile: profileScreen, privacy: privacyScreen })[where]?.();
}

// ================================================================== welcome & sign-in

function welcome() {
  if (!t3.configured()) {
    screen(`<div class="pad"><h1>Almost there</h1><p class="muted">This build has no Veil contract set.</p></div>`);
    return;
  }
  screen(`
    <div class="welcome">
      <div class="hero">
        <div class="eyebrow">Dating, sealed</div>
        <h1>Meet people.<br/>Keep yourself.</h1>
        <p class="lede">Your profile, your likes and your chats live inside a hardware-sealed enclave. Not even we can read them.</p>
        <div style="margin-top:18px">
          <div class="promise"><i>🤫</i><div><b>Your likes stay secret</b><span>No one learns you liked them unless they like you back. No paid "who liked me" list.</span></div></div>
          <div class="promise"><i>🔒</i><div><b>You choose what shows</b><span>Religion, politics, plans: hidden by default, matched privately inside the enclave.</span></div></div>
          <div class="promise"><i>📍</i><div><b>No tracking, no GPS</b><span>No ad SDKs, no location. Photos are cleaned on your phone before upload.</span></div></div>
        </div>
      </div>
      <button class="btn primary" id="start" style="margin-top:22px">Get started</button>
      <p class="fine">Already on Veil? Same button. We'll email you a code.</p>
    </div>`);
  $("#start").onclick = emailStep;
}

function emailStep() {
  screen(`
    <div class="wizard">
      <div class="body">
        <h1>What's your email?</h1>
        <p class="muted">We'll send a one-time code. No password, no phone number, no social login.</p>
        <input id="email" class="big-input" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" />
        <p class="fine" style="text-align:left">Your browser checks the enclave's hardware attestation before anything is sent.</p>
      </div>
      <div class="foot"><button class="btn ghost" id="back" aria-label="Back">${ICON.back}</button><button class="btn primary" id="next">Send code</button></div>
    </div>`);
  $("#back").onclick = welcome;
  const input = $("#email");
  input.focus();
  const submit = async () => {
    const email = input.value.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) return toast("Enter a valid email.", "bad");
    const btn = $("#next");
    busy(btn, true, "Checking the enclave…");
    try {
      await t3.signIn(email, () => codeStep(email));
      screen(`<p class="loading">Setting up your account…</p>`);
      if (!(await t3.ensureCredits())) return creditsScreen(email);
      await afterSignIn();
    } catch (err) {
      console.error(err);
      toast(`Sign-in failed: ${err.message ?? err}`, "bad");
      emailStep();
    }
  };
  $("#next").onclick = submit;
  input.onkeydown = (e) => e.key === "Enter" && submit();
}

function codeStep(email) {
  return new Promise((resolve) => {
    screen(`
      <div class="wizard">
        <div class="body">
          <h1>Enter your code</h1>
          <p class="muted">Sent to <b>${esc(email)}</b>.</p>
          <input id="code" class="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="······" />
        </div>
        <div class="foot"><button class="btn primary" id="verify">Continue</button></div>
      </div>`);
    const input = $("#code");
    input.focus();
    const submit = () => {
      const code = input.value.replace(/\s/g, "");
      if (code.length < 4) return;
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
      <div class="body">
        <h1>One quick step</h1>
        <p class="muted">Every action on Veil runs on your own account in Terminal 3's network, so nobody else, including us, can act for you. Your account needs starter credits, which are free.</p>
        <p>Open Terminal 3's page and sign in with <b>${esc(email)}</b>. It's the same account, so you only do this once.</p>
        <a class="btn ghost" href="https://www.terminal3.io/claim-page" target="_blank" rel="noopener noreferrer" style="text-decoration:none;margin:18px 0 10px">Get free credits ↗</a>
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

async function afterSignIn() {
  screen(`<p class="loading">Opening your vault…</p>`);
  try {
    state.profile = (await t3.call("my_profile")).profile;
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
        ${only ? "" : `<div class="progress"><i style="width:${((i + 1) / STEPS.length) * 100}%"></i></div>`}
        <div class="body">${stepHtml(step, draft)}</div>
        <div class="foot">
          <button class="btn ghost" id="back" aria-label="Back">${ICON.back}</button>
          <button class="btn primary" id="next">${only ? "Save" : last ? "Join Veil" : "Next"}</button>
        </div>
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
        state.profile = draft;
        state.feed = [];
        toast(isNew ? "Welcome to Veil." : "Saved inside the enclave.", "good");
        isNew ? discover() : profileScreen();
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
      return `<h1>What's your first name?</h1><p class="muted">This is how you'll appear.</p>
        <input id="name" class="big-input" maxlength="40" autocomplete="given-name" value="${esc(d.name)}" placeholder="First name" />`;
    case "birthday":
      return `<h1>When's your birthday?</h1><p class="muted">Others see your age, never this date. <span class="seal">sealed</span></p>
        <input id="bday" type="date" class="big-input" value="${esc(d.birth_date)}" max="${new Date(Date.now() - 18 * 365.25 * 864e5).toISOString().slice(0, 10)}" />
        <p class="fine" style="text-align:left">You must be 18 or older.</p>`;
    case "gender":
      return `<h1>Which best describes you?</h1>
        <div class="stack" style="margin-top:18px">${Object.entries(GENDERS)
          .map(([v, l]) => `<button class="chip ${d.gender === v ? "on" : ""}" data-g="${v}" style="padding:16px;font-size:16px">${l}</button>`)
          .join("")}</div>`;
    case "into":
      return `<h1>Who are you open to meeting?</h1><p class="muted">Used only for matching. <span class="seal">sealed</span></p>
        <div class="chips" style="margin:14px 0 22px">${Object.entries(GENDERS)
          .map(([v, l]) => `<button class="chip accent ${d.interested_in.includes(v) ? "on" : ""}" data-into="${v}">${l}</button>`)
          .join("")}</div>
        <div class="row">
          <label class="field"><span>Ages from</span><input id="amin" type="number" inputmode="numeric" min="18" max="100" value="${d.age_min}" /></label>
          <label class="field"><span>to</span><input id="amax" type="number" inputmode="numeric" min="18" max="100" value="${d.age_max}" /></label>
        </div>`;
    case "city":
      return `<h1>Where do you live?</h1><p class="muted">Just your city. Veil never asks for GPS.</p>
        <input id="city" class="big-input" maxlength="60" autocomplete="address-level2" value="${esc(d.city)}" placeholder="Bengaluru" />`;
    case "photos":
      return `<h1>Add your photos</h1><p class="muted">1 to 6. Each is redrawn on your phone, which strips location and camera data before upload.</p>
        <div class="photo-grid" id="pgrid"></div><input type="file" id="pin" accept="image/*" multiple hidden />`;
    case "prompts":
      return `<h1>Answer a few prompts</h1><p class="muted">Up to 3. People can like a specific answer.</p>
        <div class="prompt-pick" id="plist"></div>
        <button class="btn ghost slim" id="padd" style="margin-top:12px">+ Add a prompt</button>`;
    case "details":
      return `<h1>Your details</h1><p class="muted">All optional, and <b>hidden unless you tap Show</b>. Hidden details are still used to match you privately, inside the enclave.</p>
        <div id="vlist"></div>`;
    case "bio":
      return `<h1>Anything else?</h1><p class="muted">A short line about you. Optional.</p>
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
          ? `<div class="slot filled"><img src="${d.photos[k]}" alt=""/><button class="rm" data-rm="${k}" aria-label="Remove">×</button><span class="num">${k + 1}</span></div>`
          : `<button class="slot" data-add aria-label="Add photo">+</button>`,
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
        <div class="prompt-card-edit" data-k="${k}">
          <select data-q>${PROMPTS.concat(PROMPTS.includes(p.question) ? [] : [p.question])
            .map((q) => `<option ${q === p.question ? "selected" : ""}>${esc(q)}</option>`).join("")}</select>
          <textarea data-a rows="3" maxlength="300" placeholder="Your answer">${esc(p.answer)}</textarea>
          <button class="muted small" data-rmp="${k}" style="justify-self:end">Remove</button>
        </div>`).join("");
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
      if (d.prompts.length >= 3) return toast("Three prompts is the limit.");
      const used = new Set(d.prompts.map((p) => p.question));
      d.prompts.push({ question: PROMPTS.find((q) => !used.has(q)), answer: "" });
      draw();
    };
  }
  if (step === "details") detailsEditor($("#vlist"), d);
}

function detailsEditor(root, d) {
  const eye = (key) => {
    const shown = d.show.includes(key);
    return `<button class="eye ${shown ? "shown" : ""}" data-eye="${key}">${shown ? ICON.eye + "Shown" : ICON.lock + "Hidden"}</button>`;
  };
  const rows = [
    `<div class="vital-row"><div><span class="label">Height (cm)</span><input data-v="height" type="number" inputmode="numeric" min="120" max="230" value="${esc(d.vitals.height ?? "")}" placeholder="170"/></div>${eye("height")}</div>`,
    ...Object.entries(TEXTS).map(([k, label]) =>
      `<div class="vital-row"><div><span class="label">${label}</span><input data-v="${k}" maxlength="60" value="${esc(d.vitals[k] ?? "")}" placeholder="Optional"/></div>${eye(k)}</div>`),
    ...Object.entries(CHOICES).map(([k, c]) =>
      `<div class="vital-row"><div><span class="label">${c.label}</span><select data-v="${k}"><option value="">Prefer not to say</option>${Object.entries(c.opts)
        .map(([v, l]) => `<option value="${v}" ${d.vitals[k] === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>${eye(k)}</div>`),
  ];
  root.innerHTML = rows.join("");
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
    case "birthday": {
      d.birth_date = $("#bday").value;
      if (!d.birth_date) return "Add your birthday.";
      const age = (Date.now() - new Date(d.birth_date)) / (365.25 * 864e5);
      return age >= 18 ? "" : "You must be 18 or older to use Veil.";
    }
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

// ================================================================== discover

async function discover() {
  const action = `<button class="icon-btn" id="prefs" aria-label="Filters">${ICON.sliders}</button>`;
  if (!state.feed.length) {
    screen(`<p class="loading">Finding people…</p>`, { tab: "discover", action });
    $("#prefs", topAction).onclick = preferences;
    try {
      state.feed = (await t3.call("feed")).people ?? [];
    } catch (err) {
      if (isProfileMissing(err)) return wizard();
      screen(`<div class="empty"><p>${esc(err.message)}</p><button class="btn ghost slim" id="retry">Try again</button></div>`, { tab: "discover", action });
      $("#retry").onclick = discover;
      return;
    }
  }
  const p = state.feed[0];
  if (!p) {
    screen(`
      <div class="empty">
        <div class="art">🌙</div>
        <h2>You're all caught up</h2>
        <p class="muted">Veil only shows people you're both open to, who pass each other's private filters. Invite a friend: every new person makes it better.</p>
        <button class="btn ghost slim" id="again" style="margin:10px auto 0">Look again</button>
      </div>`, { tab: "discover", action });
    $("#prefs", topAction).onclick = preferences;
    $("#again").onclick = () => { state.feed = []; discover(); };
    return;
  }

  const blocks = [];
  const photoBlock = (k) => `<div class="item photo"><img src="${p.photos[k]}" alt="${esc(p.name)}, photo ${k + 1}" loading="lazy"/>
      <button class="heart" data-kind="photo" data-index="${k}" aria-label="Like photo">${ICON.heart}</button></div>`;
  const promptBlock = (k) => `<div class="item prompt"><div class="q">${esc(p.prompts[k].question)}</div><div class="a">${esc(p.prompts[k].answer)}</div>
      <button class="heart" data-kind="prompt" data-index="${k}" aria-label="Like answer">${ICON.heart}</button></div>`;
  const vitals = vitalsList(p.vitals);
  const n = Math.max(p.photos.length, p.prompts.length);
  for (let k = 0; k < n; k++) {
    if (p.photos[k]) blocks.push(photoBlock(k));
    if (k === 0 && vitals.length) blocks.push(`<div class="item"><div class="vitals">${vitals.map((v) => `<span>${esc(v)}</span>`).join("")}</div></div>`);
    if (k === 0 && p.bio) blocks.push(`<div class="item bio">${esc(p.bio)}</div>`);
    if (p.prompts[k]) blocks.push(promptBlock(k));
  }

  screen(`
    <div class="person">
      <div class="person-head"><h1>${esc(p.name)}, ${p.age}</h1><span class="where">${esc(p.city)}</span></div>
      ${blocks.join("")}
      <p class="fine">Tap ♥ on a photo or answer to like it. They'll only know if they like you back.</p>
      <button class="report-link" id="report">Report ${esc(p.name)}</button>
    </div>
    <button class="skip" id="skip" aria-label="Skip">${ICON.x}</button>`, { tab: "discover", action });
  $("#prefs", topAction).onclick = preferences;

  $$(".heart").forEach((h) => (h.onclick = () => likeSheet(p, h.dataset.kind, Number(h.dataset.index))));
  $("#skip").onclick = async (e) => {
    e.currentTarget.disabled = true;
    try {
      await t3.call("pass", { to: p.id });
      state.feed.shift();
      discover();
    } catch (err) {
      e.currentTarget.disabled = false;
      toast(err.message, "bad");
    }
  };
  $("#report").onclick = () => reportSheet(p, () => { state.feed.shift(); discover(); });
}

function vitalsList(v = {}) {
  const out = [];
  if (v.height) out.push(heightLabel(v.height));
  for (const k of Object.keys(TEXTS)) if (v[k]) out.push(v[k]);
  for (const k of Object.keys(CHOICES)) {
    if (!v[k]) continue;
    out.push(k === "drinking" || k === "smoking" ? `${CHOICES[k].label}: ${choiceLabel(k, v[k])}` : choiceLabel(k, v[k]));
  }
  return out;
}

function likeSheet(p, kind, index) {
  const preview = kind === "photo"
    ? `<div class="preview"><img src="${p.photos[index]}" alt=""/></div>`
    : `<div class="preview prompt"><div class="small muted" style="font-weight:700">${esc(p.prompts[index].question)}</div><div style="font:600 20px/1.3 var(--serif);margin-top:6px">${esc(p.prompts[index].answer)}</div></div>`;
  sheet(`
    ${preview}
    <textarea id="note" rows="2" maxlength="200" placeholder="Add a comment (optional)"></textarea>
    <p class="fine" style="text-align:left">Sealed. ${esc(p.name)} only sees this if you match.</p>
    <button class="btn primary" id="send">${ICON.heart.replace("<svg", '<svg style="width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2.2"')} Send like</button>`,
    (el, close) => {
      $("#send", el).onclick = async (e) => {
        busy(e.currentTarget, true, "Sending…");
        try {
          const res = await t3.call("like", { to: p.id, target: { kind, index, note: $("#note", el).value.trim() } });
          close();
          state.feed.shift();
          if (res.matched) {
            state.matches = [];
            celebrate(p);
          } else {
            toast("Like sent. Sealed until it's mutual.");
            discover();
          }
        } catch (err) {
          busy(e.currentTarget, false);
          toast(err.message, "bad");
        }
      };
    });
}

function celebrate(p) {
  const wrap = document.createElement("div");
  wrap.className = "celebrate";
  wrap.innerHTML = `
    <div class="eyebrow" style="color:#ffd9c2">It's mutual</div>
    <h1>You matched with ${esc(p.name)}</h1>
    <div class="pair"><img src="${state.profile?.photos?.[0] ?? ""}" alt=""/><img src="${p.photos[0]}" alt=""/></div>
    <button class="btn" id="chat-now" style="background:#fff;color:var(--accent)">Send a message</button>
    <button class="btn ghost" id="keep">Keep looking</button>`;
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
  const reasons = ["Fake profile or scam", "Inappropriate photos", "Harassment or hate", "Underage", "Something else"];
  sheet(`
    <h2>Report ${esc(p.name)}</h2>
    <p class="muted small">They'll be blocked for you right away and won't be told.</p>
    <div class="stack" id="reasons">${reasons.map((r) => `<button class="chip" data-r="${esc(r)}" style="text-align:left;padding:14px 16px">${r}</button>`).join("")}</div>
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
    <p class="muted small">Matched inside the enclave. Nobody, including Veil, can see them. People who left a detail blank still show up.</p>
    <div class="section-title">Open to</div>
    <div class="chips" id="into">${Object.entries(GENDERS).map(([v, l]) => `<button class="chip accent ${d.interested_in.includes(v) ? "on" : ""}" data-into="${v}">${l}</button>`).join("")}</div>
    <div class="row" style="margin-top:14px">
      <label class="field"><span>Ages from</span><input id="amin" type="number" inputmode="numeric" value="${d.age_min}"/></label>
      <label class="field"><span>to</span><input id="amax" type="number" inputmode="numeric" value="${d.age_max}"/></label>
    </div>
    <div class="section-title">Dealbreakers</div>
    ${Object.entries(CHOICES).map(([k, c]) => `
      <div style="margin-bottom:14px"><div class="small" style="font-weight:700;margin-bottom:8px">${c.label} <span class="muted" style="font-weight:400">${d.dealbreakers[k] ? "· only these" : "· anyone"}</span></div>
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

async function matchesScreen() {
  screen(`<p class="loading">Loading matches…</p>`, { tab: "matches", title: "Matches" });
  try {
    state.matches = (await t3.call("matches")).matches ?? [];
  } catch (err) {
    if (isProfileMissing(err)) return wizard();
    return screen(`<div class="empty"><p>${esc(err.message)}</p></div>`, { tab: "matches", title: "Matches" });
  }
  if (!state.matches.length) {
    return screen(`
      <div class="empty"><div class="art">💌</div><h2>No matches yet</h2>
      <p class="muted">When someone you liked likes you back, they'll show up here with what caught their eye.</p></div>`,
      { tab: "matches", title: "Matches" });
  }
  screen(state.matches.map((m, k) => `
    <button class="match-row" data-k="${k}">
      <img src="${m.person.photos[0]}" alt=""/>
      <span><b>${esc(m.person.name)}</b><small>${m.last_message ? `${m.last_message.from === m.person.id ? "" : "You: "}${esc(m.last_message.text)}` : esc(likedLine(m))}</small></span>
    </button>`).join(""), { tab: "matches", title: "Matches" });
  $$("[data-k]").forEach((b) => (b.onclick = () => chat(state.matches[Number(b.dataset.k)])));
}

function likedLine(m) {
  const l = m.their_like;
  if (!l) return "You matched. Say hello.";
  const what = l.kind === "photo" ? "your photo" : `your answer to "${m.person.prompts[l.index]?.question ?? "a prompt"}"`;
  return `Liked ${what}${l.note ? `: "${l.note}"` : ""}`;
}

async function chat(m) {
  const p = m.person;
  screen(`
    <div class="chat">
      <div class="chat-head">
        <button class="icon-btn" id="back" aria-label="Back">${ICON.back}</button>
        <img src="${p.photos[0]}" alt=""/><b>${esc(p.name)}</b>
        <button class="icon-btn" id="menu" aria-label="Options">${ICON.more}</button>
      </div>
      <div class="liked-note">${esc(likedLine(m))}</div>
      <div class="msgs" id="msgs"></div>
      <form class="composer" id="send">
        <input name="text" maxlength="1000" autocomplete="off" placeholder="Message ${esc(p.name)}" enterkeyhint="send"/>
        <button aria-label="Send">${ICON.send}</button>
      </form>
    </div>`);
  topTitle.textContent = "";
  $("#back").onclick = matchesScreen;
  $("#menu").onclick = () => sheet(`
      <h2>${esc(p.name)}</h2>
      <div class="stack">
        <button class="btn ghost" id="unmatch">Unmatch (deletes this chat for both of you)</button>
        <button class="btn ghost" id="rep" style="color:var(--bad)">Report</button>
      </div>`, (el, close) => {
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

// ================================================================== profile

function profileScreen(view = "edit") {
  const p = state.profile;
  if (!p) return wizard();
  const shown = (p.show ?? []).filter((k) => p.vitals?.[k]);
  const hiddenCount = Object.keys(p.vitals ?? {}).length - shown.length;
  const dbCount = Object.keys(p.dealbreakers ?? {}).length;
  const seg = `<div class="segment"><button data-view="edit" class="${view === "edit" ? "on" : ""}">Edit</button><button data-view="view" class="${view === "view" ? "on" : ""}">How others see you</button></div>`;

  if (view === "view") {
    const age = Math.floor((Date.now() - new Date(p.birth_date)) / (365.25 * 864e5));
    const pv = { ...p, age, vitals: Object.fromEntries(shown.map((k) => [k, p.vitals[k]])) };
    const items = [];
    const n = Math.max(pv.photos.length, pv.prompts.length);
    const vl = vitalsList(pv.vitals);
    for (let k = 0; k < n; k++) {
      if (pv.photos[k]) items.push(`<div class="item photo"><img src="${pv.photos[k]}" alt=""/></div>`);
      if (k === 0 && vl.length) items.push(`<div class="item"><div class="vitals">${vl.map((v) => `<span>${esc(v)}</span>`).join("")}</div></div>`);
      if (k === 0 && pv.bio) items.push(`<div class="item bio">${esc(pv.bio)}</div>`);
      if (pv.prompts[k]) items.push(`<div class="item prompt"><div class="q">${esc(pv.prompts[k].question)}</div><div class="a">${esc(pv.prompts[k].answer)}</div></div>`);
    }
    screen(`<div class="pad" style="padding-bottom:0">${seg}</div><div class="person" style="padding-top:0">
      <div class="person-head"><h1>${esc(pv.name)}, ${age}</h1><span class="where">${esc(pv.city)}</span></div>${items.join("")}</div>`,
      { tab: "profile", title: "Profile" });
  } else {
    screen(`
      <div class="pad">
        ${seg}
        <div class="section">
          <button class="section-row" data-edit="photos">Photos <small>${p.photos.length} of 6</small></button>
          <button class="section-row" data-edit="prompts">Prompts <small>${p.prompts.length} of 3</small></button>
          <button class="section-row" data-edit="bio">About you <small>${esc(p.bio || "Add a line")}</small></button>
        </div>
        <div class="section-title">Details</div>
        <div class="section">
          <button class="section-row" data-edit="details">Details & visibility <small>${shown.length} shown · ${hiddenCount} sealed</small></button>
          <button class="section-row" id="filters">Filters & dealbreakers <small>${dbCount ? `${dbCount} active` : "None"}</small></button>
        </div>
        <div class="section-title">Basics</div>
        <div class="section">
          <button class="section-row" data-edit="name">Name <small>${esc(p.name)}</small></button>
          <button class="section-row" data-edit="city">City <small>${esc(p.city)}</small></button>
          <button class="section-row" data-edit="gender">Gender <small>${GENDERS[p.gender] ?? ""}</small></button>
          <button class="section-row" data-edit="into">Open to <small>${p.interested_in.map((g) => GENDERS[g]).join(", ")} · ${p.age_min}-${p.age_max}</small></button>
          <button class="section-row" data-edit="birthday">Birthday <small>Sealed</small></button>
        </div>
      </div>`, { tab: "profile", title: "Profile" });
    $$("[data-edit]").forEach((b) => (b.onclick = () => wizard(b.dataset.edit)));
    $("#filters").onclick = () => { discover(); preferences(); };
  }
  $$("[data-view]").forEach((b) => (b.onclick = () => profileScreen(b.dataset.view)));
}

// ================================================================== privacy

async function privacyScreen() {
  screen(`
    <div class="pad">
      <h2>What Veil knows</h2>
      <p class="muted small">Everything lives in Terminal 3's network inside Intel TDX enclaves, in storage only the Veil contract can open. The contract has no internet access, so nothing can be sent out. Its code is public.</p>
      <div class="section">
        <div class="fact"><b>Shown to matches-to-be</b><span>Name, age, city, photos, prompts, bio, and only the details you set to Shown.</span></div>
        <div class="fact"><b>Sealed (used only for matching)</b><span>Birthday, who you're open to, age range, hidden details, every filter and dealbreaker.</span></div>
        <div class="fact"><b>Never revealed</b><span>Who you liked (unless mutual), who you skipped, who you blocked or reported.</span></div>
        <div class="fact"><b>Never collected</b><span>GPS, contacts, ad ID, device fingerprint, photo metadata, ID or face scans. No analytics or ad SDKs.</span></div>
      </div>
      <div class="section-title">Your session</div>
      <div class="section">
        <div class="fact"><b>Your ID (DID)</b><span class="mono">${esc(t3.myDid() ?? "")}</span></div>
        <div class="fact"><b>Credits</b><span class="mono" id="bal">checking…</span></div>
      </div>
      <div class="stack" style="margin-top:6px">
        <button class="btn ghost" id="out">Sign out</button>
        <button class="btn ghost" id="del" style="color:var(--bad)">Delete my account</button>
      </div>
    </div>`, { tab: "privacy", title: "Privacy" });
  $("#out").onclick = () => { t3.signOut(); Object.assign(state, { profile: null, feed: [], matches: [] }); welcome(); };
  $("#del").onclick = () => sheet(`
      <h2>Delete everything?</h2>
      <p class="muted">This removes your profile, every like you sent or received, your matches and all conversations from the enclave. It can't be undone. Reports you filed are kept so moderation still works.</p>
      <button class="btn danger" id="yes">Delete my account</button>
      <button class="btn ghost" id="no" style="margin-top:10px">Cancel</button>`, (el, close) => {
      $("#no", el).onclick = close;
      $("#yes", el).onclick = async (e) => {
        busy(e.currentTarget, true, "Deleting…");
        try {
          await t3.call("delete_account");
          close();
          t3.signOut();
          Object.assign(state, { profile: null, feed: [], matches: [] });
          toast("Your account and everything in it are gone.", "good");
          welcome();
        } catch (err) { busy(e.currentTarget, false); toast(err.message, "bad"); }
      };
    });
  const b = await t3.balance();
  const el = document.getElementById("bal");
  if (el) el.textContent = b ? String(b.available ?? JSON.stringify(b)) : "unavailable";
}

welcome();
