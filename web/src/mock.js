// Development-only stand-in for the enclave, used to check layouts at
// http://localhost:5173/?mock. Never included in production builds.
const svg = (hue, label) =>
  "data:image/svg+xml," +
  encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 500'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='hsl(${hue},55%,62%)'/><stop offset='1' stop-color='hsl(${hue + 40},50%,38%)'/></linearGradient></defs><rect width='400' height='500' fill='url(#g)'/><text x='200' y='260' font-size='42' text-anchor='middle' fill='white' font-family='sans-serif'>${label}</text></svg>`);

let mine = null;
// ?mock&me starts signed up, to check the main screens quickly.
if (new URLSearchParams(location.search).has("me")) {
  mine = { name: "Robin", birth_date: "1996-05-01", gender: "man", interested_in: ["woman"], age_min: 21, age_max: 35, city: "Bengaluru", bio: "Hi",
    photos: [svg(250, "Me 1"), svg(160, "Me 2")], prompts: [{ question: "Green flags I look for", answer: "Kindness to waiters." }], vitals: {}, show: [], dealbreakers: {} };
}
let verified = false;
const people = [
  { id: "aa01", name: "Meera", age: 27, city: "Bengaluru", bio: "Architect by day, terrible potter by night.",
    photos: [svg(20, "Meera 1"), svg(200, "Meera 2"), svg(280, "Meera 3")],
    prompts: [{ question: "A small thing that makes my week", answer: "Finding a bookshop I haven't been to yet." }, { question: "Our first date, if I'm planning it", answer: "Dosa, a long walk, and an argument about films." }],
    vitals: { height: "165", job: "Architect", intention: "long_term", drinking: "sometimes", religion: "spiritual" }, verified: true, demo: false },
  { id: "aa02", name: "Tara", age: 29, city: "Bengaluru", bio: "", photos: [svg(120, "Tara")],
    prompts: [{ question: "I'm weirdly good at", answer: "Parallel parking on the first try." }], vitals: {}, verified: false, demo: true },
];
const matches = [{ person: people[0], matched_at: 0, their_like: { kind: "prompt", index: 1, note: "Which films though?" }, last_message: { from: "aa01", text: "Hi! Which films are we arguing about?", at: Date.now() / 1000 - 600 } },
  { person: people[1], matched_at: 0, their_like: null, last_message: null }];
const admirers = [
  { id: "aa03", name: "Kavya", age: 26, city: "Bengaluru", bio: "Climbing walls, reading on trains.", photos: [svg(330, "Kavya 1"), svg(10, "Kavya 2")],
    prompts: [{ question: "Green flags I look for", answer: "Asks a second question." }], vitals: { job: "Doctor" }, verified: true, demo: false },
  { id: "aa04", name: "Nisha", age: 30, city: "Bengaluru", bio: "", photos: [svg(60, "Nisha")],
    prompts: [{ question: "My most useless skill", answer: "Naming any raga in two notes." }], vitals: {}, verified: false, demo: false },
];
let likesYou = [
  { person: admirers[0], liked: { kind: "prompt", index: 0, note: "Okay but which bookshop?" }, rose: true, at: Date.now() / 1000 - 300 },
  { person: admirers[1], liked: { kind: "photo", index: 0, note: "" }, rose: false, at: Date.now() / 1000 - 3600 },
];
const settings = { paused: false, hidden_words: [], rose_available: true };
let lastPass = null;
const chat = [{ index: 0, mine: false, text: "Hi! Which films are we arguing about?", at: Date.now() / 1000 - 600 }];

export async function call(fn, input) {
  await new Promise((r) => setTimeout(r, 250));
  switch (fn) {
    case "my_profile": if (!mine) throw new Error("create your profile first"); return { profile: mine, verified };
    case "save_profile": if (mine && JSON.stringify(mine.photos) !== JSON.stringify(input.photos)) verified = false; mine = input; return { saved: true };
    case "verify_face": verified = true; return { verified: true };
    case "feed": return { people: [...people] };
    case "like": {
      if (input.rose) { if (!settings.rose_available) throw new Error("invalid input: you've sent today's rose. You get a new one tomorrow"); settings.rose_available = false; }
      const fromLikes = likesYou.find((x) => x.person.id === input.to);
      likesYou = likesYou.filter((x) => x.person.id !== input.to);
      if (fromLikes) { matches.unshift({ person: fromLikes.person, matched_at: Date.now() / 1000, their_like: fromLikes.liked, last_message: null }); return { matched: true, match: fromLikes.person }; }
      return { matched: input.to === "aa01" };
    }
    case "pass": likesYou = likesYou.filter((x) => x.person.id !== input.to); lastPass = people.find((x) => x.id === input.to) ?? null; return { passed: true };
    case "rewind": { if (!lastPass) throw new Error("invalid input: there's nothing to undo"); const person = lastPass; lastPass = null; return { person }; }
    case "likes_you": {
      const words = settings.hidden_words;
      const hide = (x) => x.liked?.note && words.some((w) => x.liked.note.toLowerCase().includes(w));
      return { likes: likesYou.filter((x) => !hide(x)), hidden: likesYou.filter(hide) };
    }
    case "my_settings": return { ...settings };
    case "save_settings": if ("paused" in input) settings.paused = input.paused; if (input.hidden_words) settings.hidden_words = input.hidden_words.map((w) => w.toLowerCase()); return { saved: true };
    case "matches": return { matches };
    case "messages": return { messages: input.after == null ? chat : chat.filter((m) => m.index > input.after), total: chat.length };
    case "send_message": chat.push({ index: chat.length, mine: true, text: input.text, at: Date.now() / 1000 }); return { sent: true };
    default: return {};
  }
}
