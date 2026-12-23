import * as t3 from "./t3.js";
import { cleanPhoto } from "./photo.js";

const app = document.getElementById("app");
const nav = document.getElementById("nav");
const toastEl = document.getElementById("toast");

const PROMPT_QUESTIONS = [
  "The quickest way to win me over",
  "A small thing that makes my week",
  "I'll never stop arguing that",
  "My most useless skill",
  "A place I keep going back to",
  "On a slow Sunday you'll find me",
  "What I'm learning right now",
  "Green flags I look for",
];

const state = {
  profile: null,
  feed: [],
  matches: [],
  chatWith: null,
  chatTimer: null,
};

// ------------------------------------------------------------------ helpers

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function toast(msg, kind = "") {
  toastEl.textContent = msg;
  toastEl.className = `show ${kind}`;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (toastEl.className = ""), 4200);
}

function busy(btn, on, label) {
  if (!btn) return;
  if (on) {
    btn.dataset.label = btn.textContent;
    btn.textContent = label ?? "Working…";
    btn.disabled = true;
  } else {
    btn.textContent = btn.dataset.label ?? btn.textContent;
    btn.disabled = false;
  }
}

function render(html) {
  stopChatPolling();
  app.innerHTML = html;
  window.scrollTo(0, 0);
}

function setNav(active) {
  nav.hidden = !t3.myDid();
  nav.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.go === active));
}

const when = (secs) => new Date(secs * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

// ------------------------------------------------------------------ routing

document.addEventListener("click", (e) => {
  const go = e.target.closest("[data-go]");
  if (go && t3.myDid()) {
    e.preventDefault();
    show(go.dataset.go);
  }
});

function show(screen) {
  setNav(screen);
  ({ discover, matches: matchesScreen, profile: profileScreen, privacy })[screen]?.();
}

// ------------------------------------------------------------------ sign in

function landing() {
  setNav();
  if (!t3.configured()) {
    render(`
      <section class="card narrow">
        <h1>Almost there</h1>
        <p>This build has no Veil contract set. Run <code>node scripts/deploy.mjs</code>, put the
        printed <code>VITE_VEIL_CONTRACT</code> in <code>web/.env</code>, then rebuild.</p>
      </section>`);
    return;
  }
  render(`
    <section class="hero">
      <div>
        <p class="eyebrow">Dating, sealed</p>
        <h1>Meet people.<br/>Keep yourself.</h1>
        <p class="lede">Veil keeps your profile, your likes and your conversations inside a
        hardware-sealed enclave on Terminal 3's network. Not even we can read them.</p>
        <ul class="promises">
          <li><b>A one-sided like stays secret.</b> Nobody learns you liked them unless they like you back. There is no "who liked me" list to sell.</li>
          <li><b>Your birth date and preferences are only used for matching.</b> Others see your age, never the date or who you're open to.</li>
          <li><b>No trackers, no ad ID, no location.</b> You type your city. Photos are re-encoded on your device, so their GPS tags never leave it.</li>
          <li><b>Delete means delete.</b> One button removes your profile, likes in both directions, matches and chats.</li>
        </ul>
      </div>
      <form id="signin" class="card">
        <h2>Sign in or join</h2>
        <p class="muted">We'll email you a one-time code. No password, no phone number.</p>
        <label>Email<input type="email" name="email" required autocomplete="email" placeholder="you@example.com" /></label>
        <button class="primary" type="submit">Send my code</button>
        <div id="code-step" hidden>
          <label>Code from your inbox<input name="code" inputmode="numeric" autocomplete="one-time-code" placeholder="123456" /></label>
          <button class="primary" type="button" id="code-btn">Continue</button>
        </div>
        <p class="fine">Signing in opens an encrypted session only after your browser checks the
        enclave's hardware attestation.</p>
      </form>
    </section>`);

  const form = document.getElementById("signin");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button[type=submit]");
    const email = form.email.value.trim();
    busy(btn, true, "Checking the enclave…");
    try {
      await t3.signIn(email, () =>
        new Promise((resolve) => {
          busy(btn, false);
          btn.hidden = true;
          document.getElementById("code-step").hidden = false;
          form.code.focus();
          toast(`Code sent to ${email}`);
          const codeBtn = document.getElementById("code-btn");
          const submit = () => {
            const code = form.code.value.trim();
            if (!code) return;
            busy(codeBtn, true, "Verifying…");
            resolve(code);
          };
          codeBtn.onclick = submit;
          form.code.onkeydown = (ev) => ev.key === "Enter" && (ev.preventDefault(), submit());
        }),
      );
      t3.requestCredits().catch(() => {});
      await afterSignIn();
    } catch (err) {
      console.error(err);
      toast(`Sign-in failed: ${err.message ?? err}`, "bad");
      landing();
    }
  });
}

async function afterSignIn() {
  try {
    const mine = await t3.call("my_profile");
    state.profile = mine.profile;
    show("discover");
  } catch (err) {
    if (/create your profile first/.test(err.message)) {
      state.profile = null;
      profileScreen(true);
    } else {
      toast(err.message, "bad");
      show("privacy");
    }
  }
}

// ------------------------------------------------------------------ profile

function profileScreen(isNew = false) {
  setNav("profile");
  const p = state.profile ?? {
    name: "",
    birth_date: "",
    gender: "woman",
    interested_in: [],
    age_min: 18,
    age_max: 40,
    city: "",
    bio: "",
    photos: [],
    prompts: [],
  };
  const draft = structuredClone(p);
  const genders = [
    ["woman", "Woman"],
    ["man", "Man"],
    ["nonbinary", "Nonbinary"],
  ];

  render(`
    <section class="card wide">
      <h1>${isNew ? "Make your profile" : "Your profile"}</h1>
      <p class="muted">Only your name, age, city, bio, photos and prompts are ever shown to anyone.
      Your birth date and who you're open to stay sealed and are only used for matching.</p>
      <form id="pf">
        <div class="grid2">
          <label>First name<input name="name" maxlength="40" required value="${esc(draft.name)}" /></label>
          <label>City<input name="city" maxlength="60" required value="${esc(draft.city)}" placeholder="Bengaluru" /></label>
          <label>Birth date <span class="seal">sealed</span><input type="date" name="birth_date" required value="${esc(draft.birth_date)}" /></label>
          <label>I am<select name="gender">${genders
            .map(([v, l]) => `<option value="${v}" ${draft.gender === v ? "selected" : ""}>${l}</option>`)
            .join("")}</select></label>
        </div>
        <fieldset><legend>Open to meeting <span class="seal">sealed</span></legend>
          ${genders
            .map(
              ([v, l]) =>
                `<label class="check"><input type="checkbox" name="into" value="${v}" ${draft.interested_in.includes(v) ? "checked" : ""}/> ${l}</label>`,
            )
            .join("")}
        </fieldset>
        <div class="grid2">
          <label>Ages from <span class="seal">sealed</span><input type="number" name="age_min" min="18" max="100" value="${draft.age_min}" /></label>
          <label>to<input type="number" name="age_max" min="18" max="100" value="${draft.age_max}" /></label>
        </div>
        <label>About you<textarea name="bio" maxlength="500" rows="3">${esc(draft.bio)}</textarea></label>

        <h3>Photos <span class="muted small">(1 to 6, location data removed on your device)</span></h3>
        <div id="photos" class="photo-grid"></div>
        <label class="file-btn">Add photos<input type="file" id="photo-in" accept="image/*" multiple hidden /></label>

        <h3>Prompts <span class="muted small">(up to 3; people can like a prompt directly)</span></h3>
        <div id="prompts"></div>
        <button type="button" class="ghost" id="add-prompt">Add a prompt</button>

        <div class="actions">
          <button class="primary" type="submit">${isNew ? "Join Veil" : "Save changes"}</button>
        </div>
      </form>
    </section>
    ${
      isNew
        ? ""
        : `<section class="card wide danger-zone">
      <h2>Delete my account</h2>
      <p>Removes your profile, every like you sent or received, your matches and all your conversations from the enclave. Reports you filed are kept so moderation still works.</p>
      <button class="danger" id="del">Delete everything</button>
    </section>`
    }`);

  const photosEl = document.getElementById("photos");
  const promptsEl = document.getElementById("prompts");

  const drawPhotos = () => {
    photosEl.innerHTML = draft.photos
      .map(
        (src, i) =>
          `<figure><img src="${src}" alt="Photo ${i + 1}"/><button type="button" data-rm="${i}" aria-label="Remove photo">×</button></figure>`,
      )
      .join("");
  };
  const drawPrompts = () => {
    promptsEl.innerHTML = draft.prompts
      .map(
        (pr, i) => `
        <div class="prompt-edit" data-i="${i}">
          <select data-q>${PROMPT_QUESTIONS.concat(PROMPT_QUESTIONS.includes(pr.question) || !pr.question ? [] : [pr.question])
            .map((q) => `<option ${q === pr.question ? "selected" : ""}>${esc(q)}</option>`)
            .join("")}</select>
          <textarea data-a maxlength="300" rows="2" placeholder="Your answer">${esc(pr.answer)}</textarea>
          <button type="button" class="ghost small" data-rmp="${i}">Remove</button>
        </div>`,
      )
      .join("");
  };
  drawPhotos();
  drawPrompts();

  photosEl.addEventListener("click", (e) => {
    const i = e.target.dataset.rm;
    if (i !== undefined) {
      draft.photos.splice(Number(i), 1);
      drawPhotos();
    }
  });
  document.getElementById("photo-in").addEventListener("change", async (e) => {
    for (const file of e.target.files) {
      if (draft.photos.length >= 6) break;
      try {
        draft.photos.push(await cleanPhoto(file));
      } catch (err) {
        toast(err.message, "bad");
      }
    }
    e.target.value = "";
    drawPhotos();
  });
  promptsEl.addEventListener("input", (e) => {
    const box = e.target.closest(".prompt-edit");
    if (!box) return;
    const pr = draft.prompts[Number(box.dataset.i)];
    if (e.target.matches("[data-q]")) pr.question = e.target.value;
    if (e.target.matches("[data-a]")) pr.answer = e.target.value;
  });
  promptsEl.addEventListener("click", (e) => {
    const i = e.target.dataset.rmp;
    if (i !== undefined) {
      draft.prompts.splice(Number(i), 1);
      drawPrompts();
    }
  });
  document.getElementById("add-prompt").onclick = () => {
    if (draft.prompts.length >= 3) return toast("Three prompts is the limit.");
    const used = new Set(draft.prompts.map((p) => p.question));
    draft.prompts.push({ question: PROMPT_QUESTIONS.find((q) => !used.has(q)), answer: "" });
    drawPrompts();
  };

  document.getElementById("pf").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector("button[type=submit]");
    const profile = {
      name: f.name.value.trim(),
      birth_date: f.birth_date.value,
      gender: f.gender.value,
      interested_in: [...f.querySelectorAll("input[name=into]:checked")].map((x) => x.value),
      age_min: Number(f.age_min.value),
      age_max: Number(f.age_max.value),
      city: f.city.value.trim(),
      bio: f.bio.value.trim(),
      photos: draft.photos,
      prompts: draft.prompts.filter((p) => p.answer.trim()).map((p) => ({ question: p.question, answer: p.answer.trim() })),
    };
    if (!profile.interested_in.length) return toast("Choose who you're open to meeting.", "bad");
    if (!profile.photos.length) return toast("Add at least one photo.", "bad");
    busy(btn, true, "Sealing…");
    try {
      await t3.call("save_profile", profile);
      state.profile = profile;
      toast("Saved inside the enclave.", "good");
      show("discover");
    } catch (err) {
      toast(err.message, "bad");
    } finally {
      busy(btn, false);
    }
  });

  document.getElementById("del")?.addEventListener("click", async (e) => {
    const btn = e.target;
    if (btn.dataset.armed !== "1") {
      btn.dataset.armed = "1";
      btn.textContent = "Tap again to delete for good";
      return;
    }
    busy(btn, true, "Deleting…");
    try {
      await t3.call("delete_account");
      t3.signOut();
      state.profile = null;
      toast("Your Veil account and everything in it are gone.", "good");
      landing();
    } catch (err) {
      toast(err.message, "bad");
      busy(btn, false);
    }
  });
}

// ------------------------------------------------------------------ discover

async function discover() {
  setNav("discover");
  if (!state.feed.length) {
    render(`<section class="card narrow center"><p class="muted">Finding people you might like…</p></section>`);
    try {
      state.feed = (await t3.call("feed")).people ?? [];
    } catch (err) {
      if (/create your profile first/.test(err.message)) return profileScreen(true);
      render(`<section class="card narrow"><p>${esc(err.message)}</p></section>`);
      return;
    }
  }
  const person = state.feed[0];
  if (!person) {
    render(`
      <section class="card narrow center">
        <h2>That's everyone for now</h2>
        <p class="muted">Veil only shows people you're both open to. Check back soon, or invite a friend: every new person makes it better.</p>
        <button class="ghost" id="refresh">Look again</button>
      </section>`);
    document.getElementById("refresh").onclick = () => discover();
    return;
  }

  const items = [];
  person.photos.forEach((src, i) => {
    items.push(`<figure class="item photo"><img src="${src}" alt="${esc(person.name)}, photo ${i + 1}" />
      <button class="heart" data-kind="photo" data-index="${i}" aria-label="Like this photo">♥</button></figure>`);
    const pr = person.prompts[i];
    if (pr)
      items.push(`<div class="item prompt"><p class="q">${esc(pr.question)}</p><p class="a">${esc(pr.answer)}</p>
        <button class="heart" data-kind="prompt" data-index="${i}" aria-label="Like this answer">♥</button></div>`);
  });
  person.prompts.slice(person.photos.length).forEach((pr, j) => {
    const i = person.photos.length + j;
    items.push(`<div class="item prompt"><p class="q">${esc(pr.question)}</p><p class="a">${esc(pr.answer)}</p>
      <button class="heart" data-kind="prompt" data-index="${i}" aria-label="Like this answer">♥</button></div>`);
  });

  render(`
    <section class="person">
      <header><h1>${esc(person.name)}, ${person.age}</h1><p class="muted">${esc(person.city)}</p></header>
      ${person.bio ? `<p class="bio">${esc(person.bio)}</p>` : ""}
      <div class="items">${items.join("")}</div>
      <div class="person-actions">
        <button class="ghost" id="pass">Not for me</button>
        <button class="ghost small" id="report">Report</button>
      </div>
      <p class="fine center">Like a specific photo or answer. They'll only ever know if they like you too.</p>
    </section>
    <dialog id="like-dlg">
      <form method="dialog">
        <h3>Say something about it?</h3>
        <p class="muted small">Optional. Shown to them only if it becomes a match.</p>
        <textarea name="note" maxlength="200" rows="3" placeholder="That trail looks amazing. Where is it?"></textarea>
        <div class="actions"><button value="cancel" class="ghost">Cancel</button><button value="send" class="primary">Send like</button></div>
      </form>
    </dialog>`);

  const dlg = document.getElementById("like-dlg");
  app.querySelectorAll(".heart").forEach((h) =>
    h.addEventListener("click", () => {
      dlg.querySelector("textarea").value = "";
      dlg.onclose = async () => {
        if (dlg.returnValue !== "send") return;
        const target = { kind: h.dataset.kind, index: Number(h.dataset.index), note: dlg.querySelector("textarea").value.trim() };
        try {
          const res = await t3.call("like", { to: person.id, target });
          state.feed.shift();
          if (res.matched) {
            state.matches = [];
            toast(`It's mutual. You and ${person.name} matched.`, "good");
          } else {
            toast("Like sent. Sealed until it's mutual.");
          }
          discover();
        } catch (err) {
          toast(err.message, "bad");
        }
      };
      dlg.showModal();
    }),
  );
  document.getElementById("pass").onclick = async (e) => {
    busy(e.target, true, "…");
    try {
      await t3.call("pass", { to: person.id });
      state.feed.shift();
      discover();
    } catch (err) {
      toast(err.message, "bad");
      busy(e.target, false);
    }
  };
  document.getElementById("report").onclick = () => reportFlow(person, () => (state.feed.shift(), discover()));
}

function reportFlow(person, done) {
  const wrap = document.createElement("dialog");
  wrap.innerHTML = `<form method="dialog">
      <h3>Report ${esc(person.name)}</h3>
      <p class="muted small">They'll be blocked for you straight away and won't be told.</p>
      <textarea name="reason" maxlength="500" rows="3" required placeholder="What happened?"></textarea>
      <div class="actions"><button value="cancel" class="ghost" formnovalidate>Cancel</button><button value="send" class="danger">Report and block</button></div>
    </form>`;
  document.body.append(wrap);
  wrap.onclose = async () => {
    const reason = wrap.querySelector("textarea").value.trim();
    wrap.remove();
    if (wrap.returnValue !== "send" || !reason) return;
    try {
      await t3.call("report", { target: person.id, reason });
      toast("Reported. You won't see each other again.", "good");
      done();
    } catch (err) {
      toast(err.message, "bad");
    }
  };
  wrap.showModal();
}

// ------------------------------------------------------------------ matches & chat

async function matchesScreen() {
  setNav("matches");
  render(`<section class="card narrow center"><p class="muted">Loading your matches…</p></section>`);
  try {
    state.matches = (await t3.call("matches")).matches ?? [];
  } catch (err) {
    if (/create your profile first/.test(err.message)) return profileScreen(true);
    render(`<section class="card narrow"><p>${esc(err.message)}</p></section>`);
    return;
  }
  if (!state.matches.length) {
    render(`<section class="card narrow center"><h2>No matches yet</h2>
      <p class="muted">When someone you liked likes you back, they'll appear here, along with what caught their eye.</p></section>`);
    return;
  }
  render(`
    <section class="card wide">
      <h1>Matches</h1>
      <ul class="match-list">
        ${state.matches
          .map(
            (m, i) => `<li><button data-open="${i}">
              <img src="${m.person.photos[0]}" alt="" />
              <span><b>${esc(m.person.name)}, ${m.person.age}</b>
              <small>${m.last_message ? esc(m.last_message.text.slice(0, 60)) : likedLine(m)}</small></span>
            </button></li>`,
          )
          .join("")}
      </ul>
    </section>`);
  app.querySelectorAll("[data-open]").forEach((b) => (b.onclick = () => chat(state.matches[Number(b.dataset.open)])));
}

function likedLine(m) {
  const l = m.their_like;
  if (!l) return "You matched. Say hello.";
  const what = l.kind === "photo" ? `your photo ${l.index + 1}` : `your answer to "${m.person.prompts[l.index]?.question ?? "a prompt"}"`;
  return `They liked ${what}${l.note ? `: "${l.note}"` : ""}`;
}

async function chat(m) {
  setNav("matches");
  state.chatWith = m.person.id;
  render(`
    <section class="card wide chat">
      <header class="chat-head">
        <button class="ghost small" data-go="matches">← Matches</button>
        <img src="${m.person.photos[0]}" alt="" /><h2>${esc(m.person.name)}</h2>
        <span class="spacer"></span>
        <button class="ghost small" id="unmatch">Unmatch</button>
        <button class="ghost small" id="report">Report</button>
      </header>
      <p class="liked">${esc(likedLine(m))}</p>
      <div id="msgs" class="msgs"></div>
      <form id="send" class="send">
        <input name="text" maxlength="1000" autocomplete="off" placeholder="Write a message" required />
        <button class="primary">Send</button>
      </form>
      <p class="fine">Only the two of you can read this conversation. Unmatching deletes it for both of you.</p>
    </section>`);

  const box = document.getElementById("msgs");
  let last = -1;
  const load = async () => {
    try {
      const res = await t3.call("messages", last >= 0 ? { with: m.person.id, after: last } : { with: m.person.id });
      for (const msg of res.messages) {
        last = msg.index;
        box.insertAdjacentHTML(
          "beforeend",
          `<div class="msg ${msg.mine ? "mine" : ""}"><p>${esc(msg.text)}</p><time>${when(msg.at)}</time></div>`,
        );
      }
      if (res.messages.length) box.scrollTop = box.scrollHeight;
    } catch (err) {
      stopChatPolling();
      toast(err.message, "bad");
    }
  };
  await load();
  state.chatTimer = setInterval(load, 8000);

  document.getElementById("send").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = e.target.text;
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    try {
      await t3.call("send_message", { to: m.person.id, text });
      await load();
    } catch (err) {
      input.value = text;
      toast(err.message, "bad");
    }
  });
  document.getElementById("unmatch").onclick = async (e) => {
    if (e.target.dataset.armed !== "1") {
      e.target.dataset.armed = "1";
      e.target.textContent = "Tap again: deletes the chat";
      return;
    }
    try {
      await t3.call("unmatch", { with: m.person.id });
      toast("Unmatched. The conversation is gone for both of you.", "good");
      show("matches");
    } catch (err) {
      toast(err.message, "bad");
    }
  };
  document.getElementById("report").onclick = () => reportFlow(m.person, () => show("matches"));
}

function stopChatPolling() {
  clearInterval(state.chatTimer);
  state.chatTimer = null;
}

// ------------------------------------------------------------------ privacy

async function privacy() {
  setNav("privacy");
  render(`
    <section class="card wide">
      <h1>What Veil knows about you</h1>
      <p>Everything below lives in Terminal 3's network inside a hardware enclave (Intel TDX), in maps
      only the Veil contract can read or write. The contract has no internet access, so nothing it holds can be
      sent anywhere. Its code is open source in this project's repository.</p>
      <table class="facts">
        <tr><th>Stored</th><td>Your profile; likes, passes and blocks you sent; your matches; your conversations; reports you filed.</td></tr>
        <tr><th>Shown to others</th><td>First name, age (not birth date), city, bio, photos, prompts. Only to people you're both open to.</td></tr>
        <tr><th>Never shown to anyone</th><td>Your birth date, who you're open to, your age range, who you liked (unless it's mutual), who you passed on, who you blocked.</td></tr>
        <tr><th>Not collected at all</th><td>GPS location, contacts, advertising ID, device fingerprint, photo metadata, ID scans, face scans. Veil has no analytics or ad SDKs.</td></tr>
        <tr><th>Who pays</th><td>Each action runs under your own account (your DID) and uses a little of its Terminal 3 credit.</td></tr>
      </table>
      <h2>Your session</h2>
      <p class="mono small">DID: ${esc(t3.myDid())}</p>
      <p class="mono small" id="bal">Credits: checking…</p>
      <p class="mono small">Contract: ${esc(t3.CONTRACT)}</p>
      <div class="actions"><button class="ghost" id="out">Sign out</button></div>
    </section>`);
  document.getElementById("out").onclick = () => {
    t3.signOut();
    state.profile = null;
    state.feed = [];
    state.matches = [];
    landing();
  };
  const b = await t3.balance();
  const el = document.getElementById("bal");
  if (el) el.textContent = b ? `Credits: ${b.available ?? JSON.stringify(b)}` : "Credits: unavailable";
}

landing();
