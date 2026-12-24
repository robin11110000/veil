// Development-only stand-in for the enclave, used to check layouts at
// http://localhost:5173/?mock. Never included in production builds.
const svg = (hue, label) =>
  "data:image/svg+xml," +
  encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 500'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='hsl(${hue},55%,62%)'/><stop offset='1' stop-color='hsl(${hue + 40},50%,38%)'/></linearGradient></defs><rect width='400' height='500' fill='url(#g)'/><text x='200' y='260' font-size='42' text-anchor='middle' fill='white' font-family='sans-serif'>${label}</text></svg>`);

let mine = null;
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
const chat = [{ index: 0, mine: false, text: "Hi! Which films are we arguing about?", at: Date.now() / 1000 - 600 }];

export async function call(fn, input) {
  await new Promise((r) => setTimeout(r, 250));
  switch (fn) {
    case "my_profile": if (!mine) throw new Error("create your profile first"); return { profile: mine, verified };
    case "save_profile": if (mine && JSON.stringify(mine.photos) !== JSON.stringify(input.photos)) verified = false; mine = input; return { saved: true };
    case "verify_face": verified = true; return { verified: true };
    case "feed": return { people: [...people] };
    case "like": return { matched: input.to === "aa01" };
    case "pass": return { passed: true };
    case "matches": return { matches };
    case "messages": return { messages: input.after == null ? chat : chat.filter((m) => m.index > input.after), total: chat.length };
    case "send_message": chat.push({ index: chat.length, mine: true, text: input.text, at: Date.now() / 1000 }); return { sent: true };
    default: return {};
  }
}
