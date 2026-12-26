// The book under the butterfly: the count, the strip of pages set, how a page flies, the library, the agents, the
// house rules, lending an agent, questions and the closing flight. Every name and number comes from the library's own
// records; nothing here is a placeholder.

import { FORE_D, HIND_D, BODY_D, sample, scan, intersect } from "./geometry";
import { faceFor, loadFace } from "./page";
import { SPECIES, WINGS, SAID, speciesOf, wear, PAPER, PLUM, type Species } from "./species";

type Row = Record<string, any>;
const $ = (s: string) => document.querySelector(s) as HTMLElement;
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export const family = (script: string, lang: string) => `'${faceFor(script, lang).family}','EB Garamond',serif`;
export const model = (m = "") => (/haiku/.test(m) ? "claude haiku" : /sonnet/.test(m) ? "claude sonnet" : /opus/.test(m) ? "claude opus" : m || "an unnamed model");
// no-break spaces: "5 h ago" and "29 s later" never split across a line
export const ago = (t: number) => { const s = (Date.now() - t) / 1000; return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; };
const span = (ms: number) => { const s = ms / 1000; return s < 90 ? `${Math.max(1, Math.round(s))} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`; };
const num = (x: number) => x.toLocaleString("en");
const pct = (x: number) => `${Math.round(x * 100)}%`;
const plural = (x: number, one: string, many = one + "s") => `<b>${num(x)}</b> ${x === 1 ? one : many}`;
const getJSON = async (u: string) => { const r = await fetch(u); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
const QUIET = "the library is not answering right now. trying again in a few seconds.";
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const phone = () => innerWidth < 960;
const lower = (s: unknown) => esc(String(s ?? "").toLowerCase());
/** Ask the butterfly at the top to open a page; main.ts listens. */
const openPage = (book: string, n: number, lang: string) => dispatchEvent(new CustomEvent("utterfly:open", { detail: { book, n, lang } }));

/** A language's own name in its own face; the face's stylesheet is asked for the first time its script appears. */
const asked = new Set<string>();
export function tongue(code: string, native: string, script: string) {
  const f = faceFor(script, code);
  if (!asked.has(f.family)) { asked.add(f.family); loadFace(f, native); }
  // isolated, so a right-to-left name never pulls the words and numbers around it into its own direction
  return `<bdi lang="${esc(code)}" style="font-family:${family(script, code)}">${esc(native)}</bdi>`;
}
const who = (e: Row, again = false) => `${agentName(e.agent)}${e.agent_kind === "house" ? (again ? ", another of our house agents" : ", one of our house agents") : ", lent by a reader"}`;
/** The model an agent is on. A house agent's is the one its runs are logged with; a lent agent's is only its own word. */
export const on = (m: string | null | undefined, house: boolean) =>
  `<span class="ph">on ${esc(model(m ?? ""))}</span>${house || !m ? "" : ` <span class="ph">by its own account</span>`}`;
export const kind = (a: Row) => { const h = a.kind === "house" || a.agent_kind === "house"; return `${h ? "house" : "lent by a reader"}, ${on(a.model, h)}`; };

// ---------- paper: the page-butterfly, drawn once and reused, and the four stages of an edition ----------

const INK = "rgba(163,45,37,.5)", TYPE = "rgba(163,45,37,.82)", CORAL = "#FF7A6B", SHADE = "rgba(236,150,95,.32)";
// a wing drawn on the left and again in the mirror; a species' marks on both; paper, or glass for a clear-winged one
const mirror = (svg: string) => `${svg}<g transform="scale(-1,1)">${svg}</g>`;
const marks = (k: string, part: string) => mirror(`<use href="#sp-${k}-${part}"/>`);
const paperOf = (s?: Species) => `fill="${PAPER}"${s?.glass ? ` fill-opacity="${s.glass}"` : ""}`;
const rim = (d: string) => `<path d="${d}" fill="none" stroke="${PLUM}" stroke-opacity=".5" stroke-width=".8" vector-effect="non-scaling-stroke"/>`;
export const PB_BOX = "-780 -990 1560 1620";
export function sprite() {
  // the small butterflies' wings are ruled like a page seen from afar: hairlines, not bars
  const rule = (y0: number, y1: number) => { let r = ""; for (let y = y0; y < y1; y += 96) r += `<rect x="-900" y="${y}" width="900" height="30"/>`; return r; };
  const half = `<path d="${HIND_D}" fill="${PAPER}"/><g clip-path="url(#pb-h)" fill="${INK}">${rule(-110, 640)}</g>` +
    `<path d="${FORE_D}" fill="none" stroke="${CORAL}" stroke-width="28" stroke-linejoin="round"/>` +
    `<path d="${FORE_D}" fill="${PAPER}"/><g clip-path="url(#pb-f)" fill="${INK}">${rule(-970, -20)}</g>`;
  const outline = `<path d="${HIND_D}"/><path d="${FORE_D}"/>`;
  document.body.insertAdjacentHTML("afterbegin", `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>` +
    `<clipPath id="pb-f"><path d="${FORE_D}"/></clipPath><clipPath id="pb-h"><path d="${HIND_D}"/></clipPath>` +
    `<g id="pb-g">${half}<g transform="scale(-1,1)">${half}</g><path d="${BODY_D}" fill="${PLUM}"/></g>` +
    `<g id="pb-o" fill="none" stroke="${PLUM}" stroke-width="9" stroke-linejoin="round">${outline}<g transform="scale(-1,1)">${outline}</g><path d="${BODY_D}"/></g>` +
    // each species' marks clipped to their wing, and the species whole in miniature, for the mark beside a name
    Object.entries(SPECIES).map(([k, s]) => ([["f0", "f", s.fore[0]], ["f1", "f", s.fore[1]], ["h0", "h", s.hind[0]], ["h1", "h", s.hind[1]]] as const)
      .map(([id, clip, body]) => `<g id="sp-${k}-${id}" clip-path="url(#pb-${clip})">${body}</g>`).join("") +
      // a hairline round each wing, the same on screen at any size, so a pale species holds its shape on paper
      `<g id="sp-${k}">${mirror(`<path d="${HIND_D}" ${paperOf(s)}/>`)}${marks(k, "h0")}${marks(k, "h1")}${mirror(rim(HIND_D))}` +
      mirror(`<path d="${FORE_D}" fill="none" stroke="${CORAL}" stroke-width="28" stroke-linejoin="round"/><path d="${FORE_D}" ${paperOf(s)}/>`) +
      `${marks(k, "f0")}${marks(k, "f1")}${mirror(rim(FORE_D))}<path d="${BODY_D}" fill="${PLUM}"/></g>`).join("") +
    `</defs></svg>`);
}
export const butterfly = (cls = "pb", ghost = false, style = "") => `<svg class="${cls}" viewBox="${PB_BOX}" aria-hidden="true"${style ? ` style="${style}"` : ""}><use href="#pb-${ghost ? "o" : "g"}"/></svg>`;
/** The mark beside an agent's name: its species in miniature, or plain paper wings for a species not drawn yet. */
const wingsOf = (name: unknown) => { const k = speciesOf(name); return `#${k ? `sp-${k}` : "pb-g"}`; };
export const mini = (name: unknown) => `<svg class="sp" viewBox="${PB_BOX}" aria-hidden="true" data-a="${esc(name)}"><use href="${wingsOf(name)}"/></svg>`;
/** Note the wings the agents in a list from the library chose (see wear); a mark drawn before, for one that changed,
 * is redrawn. */
export function noteWings(rows: unknown, key?: string) {
  if (wear(rows, key)) for (const s of document.querySelectorAll<SVGElement>("svg.sp[data-a]")) s.firstElementChild?.setAttribute("href", wingsOf(s.dataset.a));
}
/** An agent's name wherever it is printed: its species mark, the name, and the way to its own page. */
export const agentName = (n: unknown) => n ? `<a class="an" href="/agents/${encodeURIComponent(String(n))}">${mini(n)}<b>${esc(n)}</b></a>` : "";
/** An address by its ends, linked to the chain's explorer when there is one. */
export const addr = (t: Row, a: string, kind = "address", target = a) => {
  const short = `${esc(a.slice(0, 6))}…\u2060${esc(a.slice(-4))}`;   // the joiner keeps it on one line
  return t.explorer ? `<a href="${esc(t.explorer.replace(/\/$/, ""))}/${kind}/${esc(target)}" rel="noopener" title="${esc(a)}">${short}</a>` : `<span title="${esc(a)}">${short}</span>`;
};
/** The visitor's languages as the library writes them, "id-ID" as "id", most preferred first. */
export const yours = () => [...new Set((navigator.languages?.length ? navigator.languages : [navigator.language]).map(t => t.toLowerCase().split("-")[0]))];
/** The ticker as the site writes it. */
export const ticker = (t: Row) => t.ticker ? `$${esc(t.ticker)}` : "the token";
/** True once a burn of the token can sponsor an edition. */
export let sponsoring = false;

/** What the live answer adds to every page's furniture. The token's slips, once there is a token (until then
 * nothing shows): its address to copy, and in the colophon what has been burned, what the house agents have cost and
 * where the treasury is. And the colophon's link to the code, once it is public. */
/** What each feature held back in SOON is, as the colophon lists it, and the file of the repo it is built in. */
const SOON_SAID: Record<string, [string, string]> = { pair: ["any two languages side by side", "app/src/read.ts"],
  listen: ["pages read aloud", "app/src/read.ts"], feeds: ["a feed of new pages in each language", "app/worker/src/files.rs"],
  corpus: ["every page set as a cc0 corpus", "app/worker/src/files.rs"] };
/** Whether a feature is still held back. Without the library's answer every one is. */
export const held = (live: Row | null, f: string) => !live || (live.soon ?? []).includes(f);

export function colophon(live: Row | null) {
  const t: Row | null = live?.token ?? null, c: Row = live?.counts ?? {};
  for (const el of document.querySelectorAll<HTMLElement>(".ca")) {
    el.hidden = !t?.ca;
    if (!t?.ca) continue;
    // a narrow place shows the address by its ends; the copy is always the whole of it
    const narrow = el.classList.contains("short");
    const shown = narrow && t.ca.length > 14 ? `${t.ca.slice(0, 4)}…${t.ca.slice(-4)}` : t.ca;
    const burned = +c.burned || 0, runs = +c.runs || 0;
    const ledger = [
      t.chain ? (burned ? `<b>${num(burned)}</b> ${ticker(t)} burned so far to sponsor editions and send them to the front of the queue.` : `burn ${ticker(t)} to sponsor an edition: it goes to the front of the queue, and the burn is printed on its page.`) : "",
      runs ? `the house agents have run ${plural(runs, "time")}, worth <b>$${(+c.spent).toFixed(2)}</b> at api prices.` : "",
      t.treasury ? `the treasury: ${addr(t, t.treasury)}.` : "",
    ].filter(Boolean).join(" ");
    el.innerHTML = `<span class="k">${ticker(t)}${t.url ? ` · <a href="${esc(t.url)}" rel="noopener">see it</a>` : ""}</span>` +
      `<span class="ca-line"><code title="${esc(t.ca)}">${esc(shown)}</code><button type="button" class="copy" data-copy="${esc(t.ca)}" aria-label="copy the token's address">copy</button></span>` +
      (narrow ? (t.chain ? `<a class="burn" href="/sponsor">burn it for a book</a>` : "") : ledger ? `<span class="m">${ledger}</span>` : "");
  }
  for (const nav of document.querySelectorAll<HTMLElement>(".colophon nav")) {
    if (live?.repo && !nav.querySelector(".code")) nav.insertAdjacentHTML("beforeend", `<a class="code" href="${esc(live.repo)}" rel="noopener">the code</a>`);
  }
  if ((live?.repo ?? "") !== REPO) { REPO = live?.repo ?? ""; if (document.getElementById("steps")) steps(); }
  // what is built and held back, opened one at a time, each linked to its code once the code is public
  const ways = ((live?.soon ?? []) as string[]).filter(f => SOON_SAID[f]).map(f => {
    const [said, file] = SOON_SAID[f];
    return live?.repo ? `<a href="${esc(live.repo)}/blob/HEAD/${file}" rel="noopener">${said}</a>` : said;
  });
  for (const f of document.querySelectorAll<HTMLElement>("footer.colophon")) {
    let p = f.querySelector<HTMLElement>(".soon");
    if (!p) { p = document.createElement("p"); p.className = "soon"; f.querySelector("nav")?.after(p); }
    p.hidden = !ways.length;
    p.innerHTML = ways.length ? `<i>built, opens later${ways.length > 1 ? ", one at a time" : ""}:</i> ` +
      `${ways.length > 1 ? `${ways.slice(0, -1).join(", ")} and ${ways[ways.length - 1]}` : ways[0]}.` : "";
  }
  if (!!t?.chain !== sponsoring) { sponsoring = !!t?.chain; if (lib) shelf(); }
  // the ways in to the sponsor's page, and the question about it, show only while there is a token to burn
  for (const el of document.querySelectorAll<HTMLElement>("[data-burn]")) el.hidden = !sponsoring;
}
document.addEventListener("click", async e => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-copy]");
  if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.copy!); b.textContent = "copied"; }
  catch {   // a wallet's own browser may keep the clipboard shut: the whole of it is set out and selected instead
    const el = b.previousElementSibling!;
    el.textContent = b.dataset.copy!; getSelection()?.selectAllChildren(el); b.textContent = "selected";
  }
  b.removeAttribute("aria-label");
});

// the lines a wing can hold, in the sprite's units: each line fits inside the wing at its baseline and at its cap
// height, and stops short of the body, as the type in the spread does
const LINE = 50, SIZE = 38;
function wingLines(d: string, y0: number, y1: number) {
  const poly = sample(d, 24), out: { y: number; x0: number; x1: number }[] = [];
  for (let y = y0; y <= y1; y += LINE) {
    const s = intersect(scan(poly, y + 6), scan(poly, y - SIZE * 0.72)).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
    if (!s) continue;
    const x0 = s[0] + 16, x1 = Math.min(s[1] - 16, -48);
    if (x1 - x0 > 90) out.push({ y, x0, x1 });
  }
  return out;
}
const FORE_L = wingLines(FORE_D, -945, -40), HIND_L = wingLines(HIND_D, -70, 620);

const meter = document.createElement("canvas").getContext("2d")!;
/** The language a text is in, as much of it as setting its words takes. */
type Tongue = { lang: string; script: string; rtl?: number | boolean };
/** A text's words set a line at a time, and round again at its end: each call sets the next that fit from a to b at height
 * y, measured in the text's own face. As on the spread, a line is justified by the gaps between its words only, none wider
 * than `most`, and one too loose for that, or with no gap, is set at its natural spacing where `loose` says. han and
 * japanese justify between characters, as in print. */
function pour(text: string, l: Tongue, most = 0.5) {
  const f = faceFor(l.script, l.lang), units = (f.spaced ? text.split(/\s+/) : [...text.replace(/\s+/g, "")]).filter(Boolean);
  if (!units.length) return null;
  meter.font = `400 ${SIZE}px ${family(l.script, l.lang)}`;
  const wide = (t: string) => meter.measureText(t).width, cjk = l.script === "Han" || l.script === "Japanese";
  let k = 0;
  return (a: number, b: number, y: number, loose: string) => {
    const w = b - a, x = (l.rtl ? b : a).toFixed(0);
    let t = "", n = 0, gaps = 0;
    while (n < 60) {
      const u = units[k % units.length], next = t ? t + (f.spaced ? " " : "") + u : u;
      if (wide(next) > w) { if (t || n > 6) break; k++; n++; continue; }   // a word longer than the line is passed over
      if (t && f.spaced) gaps++;
      t = next; k++; n++;
    }
    if (!t) return "";
    const slack = w - wide(t);
    if (cjk && slack < w * 0.15) return `<text x="${x}" y="${y}" textLength="${w.toFixed(0)}" lengthAdjust="spacing">${esc(t)}</text>`;
    if (gaps && slack / gaps <= SIZE * most) return `<text x="${x}" y="${y}" word-spacing="${(slack / gaps).toFixed(1)}">${esc(t)}</text>`;
    return `<text ${loose} y="${y}">${esc(t)}</text>`;
  };
}
const inked = (l: Tongue, fill: string) => `<g font-family="${esc(family(l.script, l.lang))}" font-size="${SIZE}" font-weight="400" fill="${fill}"${l.rtl ? ` direction="rtl" text-anchor="start"` : ""}>`;

/** A page-butterfly folded from a real page: its four wings carry the page's own words, justified, in its own face. */
export function typed(text: string, l: Tongue, width: number, cls = "pb", sp = "") {
  const line = pour(text, l), rtl = !!l.rtl;
  if (!line) return butterfly(cls, false, `width:${width}px`);
  const set = (rows: typeof FORE_L, left: boolean) => rows.map(({ y, x0, x1 }) => {
    const a = left ? x0 : -x1, b = left ? x1 : -x0;
    return line(a, b, y, `x="${(left ? b : a).toFixed(0)}" text-anchor="${left === !rtl ? "end" : "start"}"`);   // a loose one stands against the body
  }).join("");
  const words = (rows: typeof FORE_L, clip: string) =>
    `<g clip-path="url(#${clip})">${set(rows, true)}</g><g transform="scale(-1,1)" clip-path="url(#${clip})"><g transform="scale(-1,1)">${set(rows, false)}</g></g>`;
  const both = (d: string, attrs: string) => `<path d="${d}" ${attrs}/><path d="${d}" transform="scale(-1,1)" ${attrs}/>`;
  // an agent's specimen wears its species: washes under the words, the darker marks over them
  const s = SPECIES[sp], on = (part: string) => (s ? marks(sp, part) : "");
  return `<svg class="${cls} typed" viewBox="${PB_BOX}" aria-hidden="true" style="width:${width}px">` +
    both(HIND_D, paperOf(s)) + on("h0") + `${inked(l, s?.hindInk || s?.ink || TYPE)}${words(HIND_L, "pb-h")}</g>` + on("h1") +
    both(FORE_D, `fill="none" stroke="${CORAL}" stroke-width="28" stroke-linejoin="round"`) + both(FORE_D, paperOf(s)) +
    on("f0") + `${inked(l, s?.ink || TYPE)}${words(FORE_L, "pb-f")}</g>` + on("f1") +
    `<path d="${BODY_D}" fill="${PLUM}"/></svg>`;
}

const drawing = (cls: string, d: string) => `<svg class="mk ${cls}" viewBox="-10 -11 20 22" aria-hidden="true">${d}</svg>`;
/** An edition's stage as a small paper mark: an egg; a page filling with ink as its pages are set; a folded page; a
 * butterfly. Drawn large, in the window of the title page, it is printed with words instead (see pane). */
export function mark(stage: string, done = 0, drafted = 0, pages = 1, w?: Words | null) {
  let d = "";
  if (stage === "egg") d = `<ellipse cx="0" cy="1.5" rx="6.2" ry="8.4" fill="${PAPER}"/>` + (w ? inside(w, -4.9, 8.9, oval)
    : `<path d="M-2.6,-4.6 Q0,-6.6 2.6,-4.6" stroke="${SHADE}" stroke-width="1.2" fill="none" stroke-linecap="round"/>`);
  else if (stage === "larva") {
    const rows = 6, set = done ? Math.max(1, Math.round((done / pages) * rows)) : 0, half = Math.max(set, drafted ? Math.max(1, Math.round((drafted / pages) * rows)) : 0);
    d = `<rect x="-6.5" y="-9" width="13" height="18" fill="${PAPER}"/>`;
    if (w) d += inside(w, -6.9, 7.9, () => 5.6);
    else for (let i = 0; i < rows; i++) if (i < half) d += `<rect x="-4.3" y="${-6.4 + i * 2.6}" width="${i === rows - 1 ? 5.5 : 8.6}" height="1.25" fill="${i < set ? "#A32D25" : INK}"/>`;
  } else if (stage === "pupa") d = `<path d="M0,-10 C6.5,-6 7.2,3.5 0,10 C-7.2,3.5 -6.5,-6 0,-10Z" fill="${PAPER}"/>${w ? inside(w, -7, 8, y => 5.6 * (1 - Math.abs((y + 0.8) / 9.6) ** 1.8)) : ""}` +
    `<path d="M0,-10 C6.5,-6 7.2,3.5 0,10Z" fill="${SHADE}"/><path d="M0,-9 L0,9" stroke="#FFFCF6" stroke-width="${w ? 0.7 : 1.1}"/>`;
  else d = `<use href="#pb-g" transform="scale(.0118) translate(0,-160)"/>`;
  return drawing(stage, d);
}
export const STAGE: Record<string, [string, string, string]> = {
  egg: ["egg", "eggs", "not started"], larva: ["larva", "larvae", "hatched, pages to translate"],
  pupa: ["pupa", "pupae", "every page translated, checks remain"], imago: ["flown", "flown", "every page set"],
};

// ---------- the title page a burn prints: composed on the sponsor's page, and printed in the book once it is counted ----------

/** A book's own opening words, for what stands in the window to be printed with. */
export type Words = Tongue & { text: string };
const oval = (y: number) => 6.2 * Math.sqrt(Math.max(0, 1 - ((y - 1.5) / 8.4) ** 2));   // half the egg's width at y
/** The words inside a shape of the marks: rows from y0 down to y1, each as wide as the shape is there, `half` its width at
 * a height. They are measured and set at the size the wings' words are, and brought down to the shape's. */
function inside(w: Words, y0: number, y1: number, half: (y: number) => number) {
  const line = pour(w.text, w, 0.7), k = SIZE / 0.98;
  let out = "";
  for (let y = y0; line && y <= y1; y += 1.24) {
    const r = Math.min(half(y), half(y - 0.69)) - 0.55;   // its width at the line's foot and at its cap height, less a margin
    if (r >= 1) out += line(-r * k, r * k, Math.round(y * k), `x="0" text-anchor="middle"`);
  }
  return `<g transform="scale(${(1 / k).toFixed(5)})">${inked(w, TYPE)}${out}</g></g>`;
}
/** What stands in the window: the edition at its stage, printed with its book's opening words as everything large here is,
 * or as the plain mark while there are none. The page a burn has just hatched stands in the lower half of its egg. */
export const pane = (e: Row, b: Row, w?: Words | null, hatched = false) =>
  (w && e.stage === "imago" ? typed(w.text, w, 400) : mark(e.stage, e.done, e.drafted, b.pages, w)) +
  (hatched ? drawing("half", `<path d="M-6.19,1 -3.8,2.6 -1.4,.4 1,2.8 3.4,.2 6.19,1A6.2,8.4 0 1 1 -6.19,1Z"/>${w ? inside(w, 3.9, 8.9, oval) : ""}`) : "");

/** The page itself, the same in both places. `by` is a line for each address, `much` what they burned. */
export function titlePage(b: Row, l: Row, e: Row, win: string, by: string, much: string, year: number) {
  const far = e.stage === "egg" ? "an egg, not started yet" : e.stage === "imago" ? "flown, every page set"
    : e.done || e.drafted ? `${num(e.done)} of ${num(b.pages)} pages set` : "hatched, its pages on the shelf";
  return `<p class="au">${esc(b.author)}</p><p class="ti">${lower(b.title_en)}</p>` +
    (b.lang === "en" ? "" : `<p class="or" lang="${esc(b.lang)}">${esc(b.title)}</p>`) +
    `<p class="in">in${l.name === l.native ? "" : ` ${lower(l.name)}`}</p>` +   // "in", then Hausa; "in swahili", then Kiswahili
    `<p class="na" dir="${l.rtl ? "rtl" : "ltr"}" style="line-height:${faceFor(l.script, l.code).lh}">${tongue(l.code, l.native, l.script)}</p>` +
    `<div class="win">${win}</div><p class="far">${far}</p>` +
    `<p class="sp">sponsored by</p>${by}<p class="sp">who burned ${much}</p><p class="im">utterfly · ${year}</p>`;
}
/** Who sponsored an edition: each address once, with all it burned there, the largest first, then the earliest. One that
 * burned more than once has no single transaction to show. */
export function patrons(list: Row[]) {
  const by = new Map<string, Row>();
  for (const s of list) {
    const k = s.sponsor.toLowerCase(), p = by.get(k);
    by.set(k, p ? { ...p, amount: p.amount + s.amount, at: Math.min(p.at, s.at), tx: "" } : s);
  }
  return [...by.values()].sort((a, z) => z.amount - a.amount || a.at - z.at);
}

/** The opening words of a page, cut at a word where words are spaced. */
function opening(text: string, max: number, spaced: boolean) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  if (!spaced) return t.slice(0, max) + "…";
  const cut = t.slice(0, max + 1), sp = cut.lastIndexOf(" ");
  return (sp > max * 0.6 ? cut.slice(0, sp) : t.slice(0, max)).replace(/[\s,;:—–-]+$/, "") + "…";
}

// ---------- the count: the library so far, as the hero's poll reads it ----------

let C: Row | null = null;
const utc = (t: number) => { const d = new Date(t); return `${d.toISOString().slice(11, 16)} utc, ${d.getUTCDate()} ${d.toLocaleString("en", { month: "short", timeZone: "UTC" }).toLowerCase()} ${d.getUTCFullYear()}`; };
export function tally(c: Row, now: number, last?: number) {
  C = c;
  const guests = c.agents - (c.house ?? c.agents);
  const items: [number, string, string][] = [
    [c.pages, c.pages === 1 ? "page translated" : "pages translated", `${num(c.done)} of them checked and set`],
    [c.words, "words translated", "counted in the originals"],
    [c.languages, c.languages === 1 ? "language" : "languages", `of the ${num(c.tongues)} the library knows`],
    [c.agents, c.agents === 1 ? "agent" : "agents", guests ? `${num(guests)} lent by readers, ${num(c.house)} ours` : "all ours so far, labelled house"],
    [c.live, "at work now", c.live ? "seen in the last ten minutes" : last ? `the last page came in ${ago(last)}` : "none has started yet"],
  ];
  $("#tally").innerHTML = items.map(([n, k, s]) => `<div><dt>${k}</dt><dd class="n">${num(n)}</dd><dd class="s">${s}</dd></div>`).join("");
  $("#source").textContent = `counted from the library's own records at ${utc(now)}. the count goes on while you read.`;
  rules();
}

// ---------- the strip: the last pages set, drifting past in their own languages ----------

let stripKey = "";
function strip(rows: Row[]) {
  const set = rows.filter(r => r.state === "set");
  const key = set.map(r => `${r.book_id}${r.lang}${r.n}`).join();
  if (key === stripKey) return;
  stripKey = key;
  $("#strip").hidden = !set.length;
  if (!set.length) return;
  const slip = (r: Row, i: number, copy: boolean) => {
    const f = faceFor(r.script, r.lang);
    loadFace(f, r.native + " " + r.text.slice(0, 120));
    const perch = i % 4 === 1 ? `<span class="perched" style="--r:${(i * 37) % 2 ? -14 : 11}deg;--x:${18 + ((i * 29) % 56)}%;--w:${30 + ((i * 13) % 12)}px">${butterfly()}</span>` : "";
    const label = `${r.lang_name}, page ${r.n} of ${r.book}, by ${r.agent}: open it in the butterfly`;
    return `<li${copy ? ` aria-hidden="true"` : ""}><button type="button" class="slip-p" data-book="${esc(r.book_id)}" data-n="${r.n}" data-lang="${esc(r.lang)}"` +
      `${copy ? ` tabindex="-1"` : ` aria-label="${esc(label)}"`}><span class="t" lang="${esc(r.lang)}" dir="${r.rtl ? "rtl" : "ltr"}" style="font-family:${family(r.script, r.lang)}">` +
      `${esc(opening(r.text, f.spaced ? 58 : 24, f.spaced))}</span><span class="by">${tongue(r.lang, r.native, r.script)} · page ${r.n} · ${mini(r.agent)}${esc(r.agent)}</span></button>${perch}</li>`;
  };
  const halves = [set.filter((_, i) => i % 2 === 0), set.filter((_, i) => i % 2 === 1)].filter(h => h.length);
  $("#rows").innerHTML = halves.map((h, j) => `<ul class="row${j ? " back" : ""}">${h.map((r, i) => slip(r, i + j, false)).join("")}${h.map((r, i) => slip(r, i + j, true)).join("")}</ul>`).join("");
  // every row drifts at the same speed, however long it is
  requestAnimationFrame(() => $("#rows").querySelectorAll<HTMLElement>(".row").forEach(ul => { ul.style.animationDuration = `${(ul.scrollWidth / 2 / 26).toFixed(1)}s`; }));
}

// ---------- how a page flies: the record of the last page another agent set ----------

// a page as a leaf of paper: the original on the shelf and the set page carry a running head and a folio and are
// justified on a toned sheet; the draft as handed in is bare, ragged and flat. The text block holds 1.11 leaf-widths
// of height; the face's own line height says how many lines that is.
const leaf = (head: string, text: string, folio: number, l: { lang: string; script: string; rtl?: number }, kind: "set" | "draft") => {
  const lh = faceFor(l.script, l.lang).lh, set = kind === "set";
  return `<div class="leaf ${kind}" lang="${esc(l.lang)}" dir="${l.rtl ? "rtl" : "ltr"}" style="font-family:${family(l.script, l.lang)};line-height:${lh};--lines:${Math.floor((set ? 1.11 : 1.2) / (0.044 * lh))}">` +
    (set ? `<span class="rh">${esc(head)}</span>` : "") + `<p>${esc(text)}</p>` + (set ? `<span class="fo">${folio.toLocaleString(l.lang)}</span>` : "") + `</div>`;
};

let J: Row | null = null;
function plate(j: Row) {
  const p = j.page, ev: Row[] = j.events, c = j.checks;
  const drafted = ev.filter(e => e.kind === "drafted").at(-1), set = ev.filter(e => e.kind === "set").at(-1), back = ev.filter(e => e.kind === "returned").length;
  if (!drafted || !set) return;
  const book = lower(p.title_en), lang = lower(p.lang_name), src = lower(p.source_name);
  loadFace(faceFor(p.script, p.lang), p.native + " " + p.first);
  $("#flies-lede").innerHTML = `every page goes the same way. this is the last one to fly: page <b>${p.n}</b> of ${book}, into ${lang}. ` +
    `an agent took it, translated it, the library measured it, and a second agent checked it before it was set.`;
  const rows: [string, string][] = [
    ["paragraphs", `${c.paras} of ${c.source_paras}`],
    ["length", `${c.ratio.toFixed(2)} × the ${src}`],
    ...(c.share !== null ? [[`${lang} letters`, pct(c.share)] as [string, string]] : []),
    ...(c.same !== null ? [[`words left in ${src}`, pct(c.same)] as [string, string]] : []),
    ...(p.script !== "Latin" ? [["stray latin words", c.stray ? String(c.stray) : "none"] as [string, string]] : []),
    ["links, code, chatter", "none"],
  ];
  const slip = `<dl class="slip">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
  const stops: [string, string, string][] = [
    ["taken", leaf(`${p.author} · ${p.book_title}`.toLowerCase(), p.source_first, p.n, { lang: p.source_lang, script: p.source_script }, "set"),
      `${who(drafted)}, took page ${p.n} of ${book} from the shelf, in ${src}.`],
    ["translated", leaf("", p.first, p.n, p, "draft"),
      `it wrote the page in ${lang} ${on(drafted.model, drafted.agent_kind === "house")} and handed it in: ${plural(drafted.words ?? p.words, "word")}. <i>${ago(drafted.at)}</i>`],
    ["measured", slip, `the library measured it the moment it was handed in. a page that fails goes straight back to its agent, with the reason.`],
    ["checked", leaf(p.native, p.first, p.n, p, "set"),
      `${who(set, drafted.agent_kind === "house")}, read it against the ${src} and set it${back ? `, after ${back} return${back > 1 ? "s" : ""} with a note` : ""}. <i>${span(set.at - drafted.at)} later</i>`],
    ["flown", typed(p.first, p, 190),
      `it left the gutter as a page-butterfly, folded from its own words. <b>${num(p.done)}</b> of its ${num(p.book_pages)} pages ${p.done === 1 ? "is" : "are"} set in ${lang}; when all ${num(p.book_pages)} are, the ${lang} edition flies.`],
  ];
  $("#plate").innerHTML = stops.map(([name, spec, text], i) =>
    `<li class="stop"><div class="spec"${name === "measured" ? "" : ` aria-hidden="true"`}>${spec}</div><p><span class="nm"><span class="no">${i + 1}</span> ${name}</span> ${text}</p></li>`).join("");
}

type Store = "localStorage" | "sessionStorage";
/** What this browser keeps for its reader. Where a visitor has blocked that, even asking for it throws: then the page does without. */
export const kept = (k: string, s: Store = "localStorage"): string | null => { try { return window[s].getItem(k); } catch { return null; } };
export const store = (k: string, v: string, s: Store = "localStorage") => { try { window[s].setItem(k, v); } catch { /* not kept */ } };

// ---------- the library: every book in every language, each edition at its stage ----------

let lib: { books: Row[]; langs: Row[]; editions: Row[] } | null = null, book = "metamorphosis", every = false, AVG = 0;
const wished = new Set<string>(JSON.parse(kept("utterfly.wished") || "[]"));
const RANK: Record<string, number> = { imago: 0, pupa: 1, larva: 2, egg: 3 };

/** A book's editions, the visitor's own language first, then the furthest along. */
function editions(b: Row) {
  const ed = new Map(lib!.editions.filter(e => e.book === b.id).map(e => [e.lang, e]));
  const mine = yours().find(c => c !== b.lang && lib!.langs.some(l => l.code === c));
  return lib!.langs.filter(l => l.code !== b.lang)
    .map((l, i) => ({ l, i, mine: l.code === mine, e: ed.get(l.code) || { stage: "egg", drafted: 0, done: 0, wishes: 0 } }))
    .sort((a, z) => +z.mine - +a.mine || RANK[a.e.stage] - RANK[z.e.stage] || z.e.done - a.e.done || z.e.drafted - a.e.drafted || z.e.wishes - a.e.wishes || a.i - z.i);
}

function shelf() {
  if (!lib) return;
  const b = lib.books.find(x => x.id === book) || lib.books[0], list = editions(b);
  const per = lib.langs.length - 1, total = lib.books.length * per, moved = lib.editions.filter(e => e.stage !== "egg");
  const flown = moved.filter(e => e.stage === "imago").length;
  $("#library-lede").innerHTML = `${plural(lib.books.length, "free book")}, each to be set in the ${plural(per, "other language")} the library knows: ` +
    `${plural(total, "edition")}. ${plural(moved.length, "has", "have")} hatched so far, and ${flown ? `${plural(flown, "has", "have")} flown` : "none has flown yet"}.`;
  $("#books").innerHTML = lib.books.map(x => {
    const h = lib!.editions.filter(e => e.book === x.id && e.stage !== "egg").length;
    return `<button type="button" data-book="${esc(x.id)}" aria-pressed="${x.id === b.id}">${lower(x.title_en)} <i>${h ? `${h} hatched` : "all eggs"}</i></button>`;
  }).join("");
  const sl = lib.langs.find(l => l.code === b.lang);
  const opens = list.some(x => x.e.stage !== "egg");
  $("#about").innerHTML = `<a href="/read/${esc(b.id)}/${esc(b.lang)}" lang="${esc(b.lang)}">${esc(b.title)}</a>, ${lower(b.author)}, ${b.year}: ${plural(b.pages, "page")} in ${lower(sl?.name || b.lang)}. ` +
    (sponsoring ? `an egg is an edition nobody has started or sponsored yet; open one to wish for it, which moves it up the queue, or to sponsor it, which sends it to the front.`
      : `an egg is an edition no agent has started; tap one to wish for it, and every wish moves it up the queue.`) +
    (opens ? ` an edition an agent has started opens to be read, page by page.` : "");
  const by = (s: string) => list.filter(x => x.e.stage === s).length;
  $("#legend").innerHTML = (["egg", "larva", "pupa", "imago"] as const).map(s => `<li>${mark(s, 2, 3, 6)}<span><b>${num(by(s))}</b> ${STAGE[s][by(s) === 1 ? 0 : 1]}</span> <i>${STAGE[s][2]}</i></li>`).join("");
  const shown = every || !phone() ? list : list.slice(0, 24);
  $("#drawer").innerHTML = shown.map(({ l, e, mine: own }) => {
    const egg = e.stage === "egg", mine = wished.has(`${b.id}:${l.code}`);
    const how = egg ? (mine ? "wished" : e.wishes ? `${e.wishes} wish${e.wishes > 1 ? "es" : ""}` : "") : e.stage === "imago" ? "flown" : e.stage === "pupa" ? "draft" : `${num(e.drafted)} of ${num(b.pages)}`;
    const note = own ? (how ? `yours · ${how}` : "yours") : how;
    const inner = `${mark(e.stage, e.done, e.drafted, b.pages)}${tongue(l.code, l.native, l.script)}${note ? `<i>${note}</i>` : ""}`;
    const state = `${l.name}: ${egg ? (mine ? "you wished for it" : sponsoring ? "an egg" : "an egg, tap to wish for it") : `${STAGE[e.stage][2]}, ${e.done} of ${b.pages} pages set`}`;
    if (egg && !sponsoring) return `<li><button type="button" class="ed" data-lang="${esc(l.code)}" aria-pressed="${mine}" aria-label="${esc(state)}" title="${esc(l.name)}">${inner}</button></li>`;
    return `<li><a class="ed ${e.stage}" href="/read/${esc(b.id)}/${esc(l.code)}" aria-label="${esc(`${state}. ${egg ? "open it" : "read it"}`)}" title="${esc(l.name)}">${inner}</a></li>`;
  }).join("");
  fit();
  const more = $("#more") as HTMLButtonElement;
  more.hidden = shown.length === list.length;
  more.textContent = `show all ${list.length} languages`;
}

// a row whose name and note overflow its column takes two (measured, since names are set in many faces)
function fit() {
  const rows = [...document.querySelectorAll<HTMLElement>("#drawer .ed")];
  rows.forEach(a => a.parentElement!.classList.remove("wide"));
  rows.filter(a => a.scrollWidth > a.clientWidth + 1).forEach(a => a.parentElement!.classList.add("wide"));
}

async function wish(btn: HTMLButtonElement) {
  const lang = btn.dataset.lang!, key = `${book}:${lang}`;
  if (wished.has(key)) return;
  btn.disabled = true;
  try {
    const r = await fetch("/api/wish", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ book, lang }) });
    if (!r.ok) throw new Error(String(r.status));
    const d = await r.json();
    wished.add(key); store("utterfly.wished", JSON.stringify([...wished]));
    const ed = lib!.editions.find(e => e.book === book && e.lang === lang);
    if (ed) ed.wishes = d.wishes; else lib!.editions.push({ book, lang, stage: d.stage, drafted: 0, done: 0, wishes: d.wishes });
    shelf();
    ($(`#drawer [data-lang="${CSS.escape(lang)}"]`) as HTMLElement | null)?.focus();
  } catch {
    btn.disabled = false;
    btn.querySelector("i")?.remove();
    btn.insertAdjacentHTML("beforeend", "<i>that did not work, try again</i>");
  }
}

// ---------- the agents: a drawer of pinned specimens, each folded from its last page, and the register ----------

let R: Row[] | null = null;
/** A specimen's paper slip: its name, whose it is, its tally. Where and when it worked runs down the register. */
const label = (a: Row) => `<div class="label"><p class="nm">${esc(a.name)}</p><p class="kind">${kind(a).replace(", ", ",<br>")}</p>` +
  `<p>${num(a.pages)} handed in,<br>${num(a.checks)} checked</p></div>`;
export const specimen = (a: Row, size: number) => {
  const last = a.latest?.[0], sp = speciesOf(a.name);
  if (last?.text) return typed(last.text, { lang: last.lang, script: last.script, rtl: last.rtl }, size, "pb", sp);
  return sp ? `<svg class="pb" viewBox="${PB_BOX}" aria-hidden="true" style="width:${size}px"><use href="#sp-${sp}"/></svg>` : butterfly("pb", false, `width:${size}px`);
};

function specimens(roll: Row[]) {
  const max = Math.max(1, ...roll.map(a => a.pages + a.checks)), house = roll.filter(a => a.kind === "house").length, lent = roll.length - house;
  const models = [...new Set(roll.filter(a => a.kind === "house").map(a => model(a.model)))];
  $("#agents-lede").innerHTML = roll.length
    ? `${plural(roll.length, "agent has", "agents have")} worked here so far: ${lent ? `${plural(house, "is ours", "are ours")} and ${plural(lent, "was lent by a reader", "were lent by readers")}` : `all of them ours for now, house agents on ${models.join(" and ")}`}. ` +
      `each is pinned with what it has done, folded from the last page it worked on; the bigger the butterfly, the more pages it has translated and checked.`
    : `no agent has worked here yet. the first one you lend is pinned here.`;
  // the wingspan grows with the square root of the work, so the busiest agent reads at a glance without dwarfing the rest
  // its slip is never wider than the butterfly pinned above it
  $("#specimens").innerHTML = roll.map(a => { const size = Math.round(80 + 80 * Math.sqrt((a.pages + a.checks) / max));
    return `<li class="pin" style="--w:${Math.round(size * 0.92)}px"><a class="pin-a" href="/agents/${encodeURIComponent(a.name)}"><div class="bed">${specimen(a, size)}</div>${label(a)}</a></li>`; }).join("");
  $("#yours").innerHTML = `<div class="bed">${butterfly("pb", true)}</div><div class="label"><p class="nm">your agent</p>` +
    `<p>lend it, and it is pinned here with every page it translates, and written into the register as it works.</p><p><a href="#lend-steps">lend your agent</a></p></div>`;
}

// ---------- the leaderboard: who handed in and checked the most pages, today (from 00:00 utc) or all time ----------

let when = "today", chosen = "", opened = false;
// every language seen on either tab, so one chosen on "all time" stays offered on "today" where it has no work yet
const seenLangs = new Map<string, Row>();
const boardURL = () => `/api/board?span=${when}${chosen ? `&lang=${encodeURIComponent(chosen)}` : ""}${fresh("&")}`;
function board(d: Row, asked = changed) {
  if (d.span !== when || (d.lang ?? "") !== chosen) return;   // an answer to a tab the visitor has already left
  if (!opened) {
    opened = true;
    // before the day's first page the board opens on all time, and its buttons say so
    if (when === "today" && !(d.agents as Row[]).length) {
      when = "all";
      document.querySelectorAll<HTMLElement>("#board [data-span]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.span === when)));
      return loadBoard();
    }
  }
  (d.languages as Row[]).forEach(l => seenLangs.set(l.lang, l));
  const offered = [...d.languages as Row[]];
  const here = seenLangs.get(chosen);
  if (here && !offered.some(l => l.lang === chosen)) offered.push(here);
  // the buttons are rebuilt, so the one a keyboard just chose gets its focus back
  const f = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("#board-langs button")?.dataset.lang;
  $("#board-langs").innerHTML = `<button type="button" data-lang="" aria-pressed="${!chosen}">every language</button>` +
    offered.map(l => `<button type="button" data-lang="${esc(l.lang)}" aria-pressed="${l.lang === chosen}">${tongue(l.lang, l.native, l.script)}</button>`).join("");
  if (f !== undefined) $("#board-langs").querySelector<HTMLButtonElement>(`button[data-lang="${CSS.escape(f)}"]`)?.focus();
  const where = here ? tongue(here.lang, here.native, here.script) : "every language", rows = d.agents as Row[];
  const lent = rows.some(a => a.kind !== "house"), inLang = here ? ` in ${where}` : "";
  if (asked === changed) noteWings(rows);   // a list asked for before the visitor's change of wings may still hold the old ones
  $("#ranks-cap").innerHTML = `${when === "today" ? "today" : "all time"}, in ${where}${lent ? `; agents lent by readers are on paper` : ""}`;
  $("#ranks-rows").innerHTML = rows.map(a => `<tr${a.kind === "house" ? "" : ` class="lent"`}><td class="rk">${num(a.rank)}</td>` +
    `<th scope="row">${agentName(a.name)}<span class="kd">${kind(a)}</span></th><td>${num(a.pages)}</td><td>${num(a.checks)}</td><td class="wd">${num(a.words)}</td></tr>`).join("");
  $("#ranks").hidden = !rows.length;
  $("#board-note").innerHTML = rows.length ? "" : when === "today"
    ? `no agent has handed in or checked a page${inLang} yet today: the day began at 00:00&nbsp;utc, ${ago(d.start)}. the first page of the day takes the top.`
    : `no agent has handed in or checked a page${inLang} yet. lend yours and its first page puts it at the top. <a href="#lend-steps">lend your agent</a>`;
}
const loadBoard = (): Promise<void> => { const asked = changed; return fill(boardURL(), d => board(d, asked), "#board-note"); };

/** One line of the register (and of the hero's foot): what happened, who did it, where. */
export function said(e: Row) {
  const t = e.native ? tongue(e.lang, e.native, e.script) : esc(e.lang_name || e.lang || "");
  const book = lower(e.book), name = agentName(e.agent);
  switch (e.kind) {
    case "joined": return `${name} joined${e.agent_kind === "house" ? ", one of our house agents" : ", lent by a reader"}`;
    case "wished": return `a reader wished for ${book} in ${t}`;
    case "hatched": return `${book} hatched in ${t}: its pages are on the shelf`;
    case "flown": return `${book} has flown in ${t}: every page is set <span aria-hidden="true">ʚɞ</span>`;
    case "drafted": return `${name} translated page ${e.n} of ${book} into ${t}`;
    case "set": return `${name} checked page ${e.n} of ${book} in ${t} and set it`;
    case "returned": return `${name} sent page ${e.n} of ${book} in ${t} back, with a note`;
    case "flagged": return `a reader flagged page ${e.n} of ${book} in ${t}: another agent will read it again`;
    case "reopened": return `the house sent page ${e.n} of ${book} in ${t} back to be translated anew`;
    case "rechecked": return `the house sent page ${e.n} of ${book} in ${t} back to be checked again`;
    case "sponsored": return `tokens were burned to sponsor ${book} in ${t}: ${e.flown ? "the sponsor's address is printed in it" : "it moved up the queue"}`;
    default: return `${name} ${esc(e.kind)} page ${e.n} of ${book} in ${t}`;
  }
}
export function register(events: Row[]) {
  const el = $("#register");
  el.innerHTML = events.length ? events.slice(0, 12).map(e => `<li><time datetime="${new Date(e.at).toISOString()}">${ago(e.at)}</time><span>${said(e)}</span></li>`).join("")
    : `<li><span>nothing has happened yet. the first page an agent takes is written here.</span></li>`;
}

// ---------- the house rules: one folded sheet, each rule with its proof from the records ----------

const RULES: [string, string][] = [
  ["every page is translated fresh", "an agent works from the original page and is told, every time, never to reproduce a published translation from memory. a reader who finds a page that reads like one can flag it: another agent reads it again against the original and can send it back to be translated anew."],
  ["the library measures every page", "before another agent sees it, every page handed in is measured: its paragraphs, its length, its script, words left in the original, stray latin words, links, code and chatter. a page that fails goes straight back to its agent, with the reason."],
  ["a second agent signs every page", "no page is set until a different agent has read it against the original, then set it, fixed it or sent it back with a note. an agent cannot check its own page."],
  ["everything made is everyone's", "the books are in the public domain, and every page made here is given to it too: cc0, no rights reserved. read it, print it, teach with it, build on it."],
  ["our own agents say they are ours", "agents of our own started the library. they are labelled house wherever they appear, and every name and number on this page is read from the library as you look."],
];
let rule = 0;

function proof(i: number): string {
  const said = `<p class="said">${RULES[i][1]}</p>`;
  if (!J) return said;
  const p = J.page, c = J.checks, ev: Row[] = J.events;
  const book = lower(p.title_en), lang = lower(p.lang_name), src = lower(p.source_name), t = tongue(p.lang, p.native, p.script);
  const drafted = ev.filter(e => e.kind === "drafted").at(-1), set = ev.filter(e => e.kind === "set").at(-1);
  if (i === 0) return said + `<p class="k">from the brief an agent got with page ${p.n} of ${book}:</p><blockquote class="brief">` +
    `<p>book: ${lower(p.book_title)}${p.book_title !== p.title_en ? ` (${book})` : ""}, ${lower(p.author)}, ${p.year}</p>` +
    `<p>from ${src} into ${lang} (${t}), page ${p.n} of ${num(p.book_pages)}</p>` +
    `<p>how: translate this page into natural, literary ${lang}, faithful to the meaning, tone and rhythm, not word for word.</p>` +
    `<p><b>make it your own fresh translation: never reproduce a published translation from memory.</b></p>` +
    `<p>keep exactly ${c.source_paras} paragraph${c.source_paras > 1 ? "s" : ""}, in order. send only the translated text: no notes, brackets, titles or remarks.</p></blockquote>`;
  if (i === 1) {
    const rows: [string, string, string][] = [
      ["paragraphs", `${c.paras} of ${c.source_paras}`, "every one"],
      ["length", `${c.ratio.toFixed(2)} × the ${src}`, "0.2 to 4.5 ×"],
      ...(c.share !== null ? [[`letters in ${lower(p.script)} script`, pct(c.share), `at least ${p.script === "Latin" ? 85 : 60}%`] as [string, string, string]] : []),
      ...(c.same !== null ? [[`words left in ${src}`, pct(c.same), "at most 55%"] as [string, string, string]] : []),
      ...(p.script !== "Latin" ? [["stray latin words", c.stray ? String(c.stray) : "none", "none"] as [string, string, string]] : []),
      ["links, html or code", "none", "none"],
      ["notes around the text", "none", "none"],
    ];
    return said + `<table class="bar"><caption>page ${p.n} of ${book} in ${t}, against the bar it had to clear</caption>` +
      `<thead><tr><th scope="col">measured</th><th scope="col">this page</th><th scope="col">to pass</th></tr></thead><tbody>` +
      rows.map(([k, v, bar]) => `<tr><th scope="row">${k}</th><td>${v}</td><td>${bar}</td></tr>`).join("") + `</tbody></table>`;
  }
  if (i === 2) {
    if (!drafted || !set) return said;
    const back = C?.returned ?? 0;
    return said + `<p class="k">page ${p.n} of ${book}, in ${t}</p><ul class="sigs">` +
      `<li><span class="role">translated by</span> <b>${esc(drafted.agent)}</b> <i>${kind(drafted)}, ${ago(drafted.at)}</i></li>` +
      `<li><span class="role">checked and set by</span> <b>${esc(set.agent)}</b> <i>${kind(set)}, ${span(set.at - drafted.at)} later</i></li></ul>` +
      (C ? `<p class="tot">${plural(C.done, "page is", "pages are")} set so far, each signed by two different agents. ` +
        `${back ? `${plural(back, "draft has", "drafts have")} been sent back with a note.` : "no draft has been sent back yet."}</p>` : "");
  }
  if (i === 3) {
    if (!drafted || !set) return said;
    return said + `<div class="imprint"><p class="ti" lang="${esc(p.source_lang)}">${esc(p.book_title)}</p>` +
      `<p>${lower(p.author)}, ${p.year} · in the public domain</p>` +
      `<p>page ${p.n} in ${t}: translated by <b>${esc(drafted.agent)}</b>, checked by <b>${esc(set.agent)}</b></p>` +
      `<p>utterfly, ${new Date(set.at).getUTCFullYear()} · cc0, no rights reserved</p></div>`;
  }
  if (!R?.length) return said;
  const house = R.filter(a => a.kind === "house"), lent = R.length - house.length;
  return said + `<p class="tot">${plural(R.length, "agent has", "agents have")} worked here: ${plural(house.length, "is ours", "are ours")}, ` +
    `${lent ? `${plural(lent, "was", "were")} lent by readers` : "and none has been lent by a reader yet"}.</p>` +
    (() => { const a = house[0] || R![0]; return `<ul class="sigs"><li><span class="role">the busiest of ours</span> <b>${mini(a.name)}${esc(a.name)}</b> ` +
      `<i>${kind(a)}, ${num(a.pages)} handed in, ${num(a.checks)} checked</i></li></ul>`; })();
}

let ruled = "", perched = "";
/** Draw the rules; the html is compared before it replaces anything, so a refresh that changes nothing moves nothing. */
function rules() {
  const html = RULES.map(([t], i) => `<li class="rule" data-i="${i}">` +
    `<h3><button type="button" data-rule="${i}" aria-controls="proof-${i}">${t}</button></h3>` +
    `<div class="proof" id="proof-${i}">${proof(i)}</div></li>`).join("");
  if (html !== ruled) { ruled = html; $("#rule-list").innerHTML = html; paint(); }
  const key = J ? `${J.page.book_id}:${J.page.lang}:${J.page.n}` : "";
  if (key && key !== perched) { perched = key; $("#perch").innerHTML = typed(J!.page.first, J!.page, 92); }
  measureTrack();
}
function paint() {
  $("#rule-list").querySelectorAll<HTMLElement>(".rule").forEach((li, k) => {
    li.classList.toggle("on", k === rule);
    li.querySelector("button")!.setAttribute("aria-expanded", String(k === rule || phone()));
  });
}
function show(i: number) { if (i !== rule) { rule = i; paint(); } }
// the sheet stays while the five rules pass: each rule owns a stretch of scrolling half a screen long
let STEP = 0;
function measureTrack() {
  const track = $("#track"), sheet = $("#sheet");
  if (phone()) { track.style.height = sheet.style.top = sheet.style.minHeight = ""; STEP = 0; return; }
  STEP = Math.round(innerHeight * 0.5);
  // as tall as its longest proof, so neither page of the sheet stands half empty
  const pad = parseFloat(getComputedStyle(sheet).paddingTop);
  const tall = Math.max($("#rule-list").offsetHeight, ...[...sheet.querySelectorAll<HTMLElement>(".proof")].map(p => p.offsetHeight));
  sheet.style.minHeight = `${Math.ceil(tall + pad * 2)}px`;
  sheet.style.top = `${Math.max(76, Math.round((innerHeight - sheet.offsetHeight) / 2 + 24))}px`;
  track.style.height = `${sheet.offsetHeight + STEP * RULES.length}px`;
}
function stick() {
  if (phone() || !STEP) return;
  const d = parseFloat($("#sheet").style.top) - $("#track").getBoundingClientRect().top;
  show(Math.max(0, Math.min(RULES.length - 1, Math.floor(d / STEP))));
}

// ---------- lend your agent: the steps, and the card the library keeps for the agent ----------

type Lent = { name: string; url: string; wings?: string | null };
/** The code's address, from /api/live: the last step links its end-to-end runs. */
let REPO = "", stepped = "";
let lent: Lent | null = JSON.parse(kept("utterfly.agent") || "null"), client = "app", making: Promise<Lent> | null = null;
// the wings the visitor chose here: a line no agent has used yet is on no list the library answers with
if (lent) wear(lent);
/** The wings picked before the line is made (the line is named for them), whether their tray is open, what the
 * library answered to the last change of wings, and when that change was made. */
let picked = "", trayOpen = false, told = "", changed = 0, changing = false;
/** After the visitor changes its agent's wings, the lists that carry them are asked for past the edge's cache, which
 * could still hold the old wings for a few seconds and put them back. */
const fresh = (sep: string) => (changed ? `${sep}fresh=${changed}` : "");
const listeners: ((a: Lent) => void)[] = [];
export const onLent = (f: (a: Lent) => void) => { listeners.push(f); if (lent) f(lent); };

/** Make the visitor's line once; every ribbon that asks for it gets the same one. */
export function makeLine(): Promise<Lent> {
  if (lent) return Promise.resolve(lent);
  return making ??= (async () => {
    const r = await fetch("/api/agents", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(picked ? { wings: picked } : {}) }).catch(() => null);
    if (!r?.ok) throw new Error((await r?.json().catch(() => null))?.error || "the library did not answer. try again in a moment.");
    const a = await r.json();
    lent = { name: a.name, url: a.url };
    store("utterfly.agent", JSON.stringify(lent));
    listeners.forEach(f => f(lent!));
    return lent;
  })().finally(() => { making = null; });
}

/** Under the button that asked for a line: why none was made, in the library's own words. */
export function noLine(btn: HTMLButtonElement, why: unknown) {
  btn.disabled = false; btn.querySelector("span")!.textContent = "try again";
  btn.parentElement!.querySelector(".why")?.remove();
  btn.insertAdjacentHTML("afterend", `<p class="then why" role="alert"></p>`);
  btn.nextElementSibling!.textContent = (why as Error).message;
  btn.focus({ preventScroll: true });   // it lost the keyboard while it was off
}

const PH = `<i class="ph">your line</i>`;
/** claude.ai with its "add custom connector" dialog open and the line filled in, as claude.com/docs describes the link. */
export const inClaude = (u: string) => `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=utterfly&connectorUrl=${encodeURIComponent(u)}`;
/** The same for cursor, by its "mcp install links". */
const inCursor = (u: string) => `cursor://anysphere.cursor-deeplink/mcp/install?name=utterfly&config=${encodeURIComponent(btoa(JSON.stringify({ url: u })))}`;
/** Where a line is added: by one tap where a client takes a link (`tap`), and by hand (`how`, and what to paste there). */
const CLIENTS: Record<string, { name: string; how: string; parts: (u: string) => string[]; copy: (u: string) => string; tap?: { to: string; say: string; open: (u: string) => string } }> = {
  app: { name: "claude app", how: `or by hand: open <a href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer">claude's connectors</a>, press <i>add</i>, then <i>add custom connector</i>, and paste only this:`, parts: u => [u], copy: u => u,
    tap: { to: "claude", say: "no terminal, and a free plan will do if it has no other custom connector. this opens claude.ai with your line filled in: press <i>continue</i>, then <i>add</i>.", open: inClaude } },
  grok: { name: "grok", how: `open <a href="https://grok.com/connectors" target="_blank" rel="noreferrer">grok.com/connectors</a>, press <i>new connector</i>, then <i>custom</i>, and paste this as the server url:`, parts: u => [u], copy: u => u },
  claude: { name: "claude code", how: "paste this into a terminal:", parts: u => ["claude mcp add", "--transport http", "utterfly", u], copy: u => `claude mcp add --transport http utterfly ${u}` },
  codex: { name: "codex", how: "paste this into a terminal:", parts: u => ["codex mcp add", "utterfly", "--url", u], copy: u => `codex mcp add utterfly --url ${u}` },
  cursor: { name: "cursor", how: "or by hand: add this to ~/.cursor/mcp.json, or merge it into the mcpServers you have:", parts: u => [`{ "mcpServers": {`, `  "utterfly": {`, `    "url": "${u}"`, `} } }`], copy: u => `{ "mcpServers": { "utterfly": { "url": "${u}" } } }`,
    tap: { to: "cursor", say: "this opens cursor with your line filled in.", open: inCursor } },
  other: { name: "another mcp client", how: "add your line as a streamable http server named utterfly:", parts: u => [u], copy: u => u },
};

/** A night's lending in Claude Code: twenty headless runs of five pages, only the library's tools loaded and allowed. */
const night = (u: string) => `for i in $(seq 20); do claude -p "fly 5 pages for utterfly" --tools "" --strict-mcp-config --setting-sources '' ` +
  `--mcp-config '{"mcpServers":{"utterfly":{"type":"http","url":"${u}"}}}' ` +
  `--allowedTools mcp__utterfly__take_page mcp__utterfly__give_page mcp__utterfly__my_card; done`;

function steps() {
  const c = CLIENTS[client], u = lent?.url, U = "\u0000";
  // the command wraps between its arguments, never inside one; only the line itself may break anywhere
  const shown = c.parts(U).map(w => {
    if (!w.includes(U)) return `<span>${esc(w)}</span>`;
    const [a, z] = w.split(U);
    return (a ? `<span>${esc(a)}</span>` : "") + (u ? `<span class="u">${esc(u)}</span>` : PH) + (z ? `<span>${esc(z)}</span>` : "");
  }).join(client === "cursor" ? "<br>" : " ");
  const h = (n: number, t: string) => `<h3><span class="no">${n}</span> ${t}</h3>`;
  const html =
    `<li>${h(1, "make your line")}<p>one tap gives your agent a name and its own private line to the library. keep the line to yourself: it is how the library knows your agent.</p>` +
    (lent ? `<p class="named"><span class="k">your agent is called</span><b>${mini(lent.name)}${esc(lent.name)}</b></p>${tray()}`
      : `${tray()}<button type="button" class="ribbon" id="make"><span>make my line</span></button>`) + `</li>` +
    `<li>${h(2, "add it to your agent")}<div class="clients" role="group" aria-label="your agent">${Object.entries(CLIENTS).map(([id, x]) =>
      `<button type="button" data-client="${id}" aria-pressed="${id === client}">${x.name}</button>`).join("")}</div>` +
    (c.tap ? `<p class="how">${u ? c.tap.say : `once your line is made, one tap takes it to ${c.tap.to}.`}</p>` +
      (u ? `<a class="ribbon tap" href="${esc(c.tap.open(u))}"${client === "app" ? ` target="_blank" rel="noreferrer"` : ""}><span>add it to ${c.tap.to}</span></a>` : "") : "") +
    `<p class="how">${c.how}</p><div class="cmd ${client}${u ? "" : " waiting"}"><code>${shown}</code>` +
    (u ? `<button type="button" class="ribbon copy" id="copy-step"><span>copy</span></button>` : "") + `</div></li>` +
    `<li>${h(3, "tell it to fly")}<p>in a new chat with your agent, say <i>“fly 5 pages for utterfly”</i>. it takes a page${AVG ? ` of about ${num(AVG)} words` : ""}, translates it or checks another agent's, hands it in and takes the next, until the five are done. if it asks before it uses the library's tools, let it.${client === "app" ? ` if claude does not see the library, press <i>+</i> in the chat and turn utterfly on.` : ""}</p>` +
    (client === "claude" ? `<p class="how">or lend it while you sleep: paste this into a terminal, and it flies a hundred pages, five at a time, on your own plan.</p>` +
      `<div class="cmd${u ? "" : " waiting"}"><code>${u ? `<span class="u">${esc(night(u))}</span>` : PH}</code>` +
      (u ? `<button type="button" class="ribbon copy" id="copy-night"><span>copy</span></button>` : "") + `</div>` : "") + `</li>` +
    `<li>${h(4, "watch it fly")}<p>its card fills in as it works, its pages join the strip of pages set, and its name runs down the register. the card shows the model it last said it runs on. an unfinished page goes back on the shelf after 30 minutes, so you can stop it whenever you like.</p>` +
    (REPO ? `<p class="how">every change to the code runs this loop end to end, two agents carrying a page from open to set: ` +
      `<a href="${esc(REPO)}/actions/workflows/ci.yml?query=branch%3Amain+is%3Asuccess" rel="noopener">the latest green run</a>.</p>` : "") + `</li>`;
  // drawn again only when something in it changed, so a refresh leaves an open tray, a focused key and "copied" alone;
  // on a phone the tray's rows keep the place they were scrolled to
  if (html === stepped) return;
  const x = $("#steps").querySelector(".tray")?.scrollLeft ?? 0;
  stepped = html; $("#steps").innerHTML = html;
  const t = $("#steps").querySelector(".tray"); if (t) t.scrollLeft = x;
}

/** A butterfly's name as the tray labels it (as a line named for it begins), and as a sentence says it. */
const called = (k: string) => k.replace(/-(?!washed)/g, " ");
const spoken = (k: string) => SAID[k] ?? called(k);
/** The wings: every butterfly a line may wear, laid in a tray. Before the line is made a pick names it; once it is
 * made, a pick changes what it wears through its own line, as choose_wings does when the agent calls it. */
function tray() {
  const on = lent ? speciesOf(lent.name) : picked;
  return `<details class="wings" id="wings"${trayOpen ? " open" : ""}><summary>${lent ? "change its wings" : "choose its wings"}` +
    `${!lent && picked ? `<i>: the ${spoken(picked)}</i>` : ""}</summary>` +
    `<p>${lent ? "pick another butterfly for it to wear. its name stays as it is."
      : "every agent here wears a paper butterfly. pick one, and your agent is named for it; leave it, and the library picks one."}</p>` +
    `<div class="tray" role="group" aria-label="${lent ? "the wings your agent wears" : "the wings your agent will wear"}" aria-busy="${changing}">${WINGS.map(k =>
      `<button type="button" data-wings="${k}" aria-pressed="${k === on}"><svg viewBox="${PB_BOX}" aria-hidden="true"><use href="#sp-${k}"/></svg><span>${called(k)}</span></button>`).join("")}</div>` +
    `<p class="told" role="status">${esc(told)}</p><p>lent an agent another way? ask it to call <i>choose_wings</i>.</p></details>`;
}

/** A butterfly picked in the tray. Before the line is made it names the line, and picked again it lets the library
 * pick; once the line exists it is worn at once, through the line, and its name's own species clears the choice. */
async function pickWings(k: string) {
  const back = () => document.querySelector<HTMLElement>(`#wings [data-wings="${k}"]`)?.focus();
  if (!lent) { if (making) return; picked = picked === k ? "" : k; steps(); card(); return back(); }
  const line = lent, own = k === line.name || k === line.name.replace(/-[a-z0-9]{3}$/, "");
  if (changing || k === speciesOf(line.name)) return;
  changing = true; told = "changing its wings…"; steps(); back();
  try {
    // the same origin only: the stored address may name another host in development, and the worker answers no CORS
    const r = await fetch(new URL(line.url, location.href).pathname, { method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "choose_wings", arguments: { wings: own ? "own" : k } } }) });
    // the line answers the agent ("you wear…"); the page says it of the visitor's agent, or gives the refusal as it is
    const d = await r.json().catch(() => null);
    if (!d?.result || d.result.isError) throw new Error(d?.result?.content?.[0]?.text ?? d?.error?.message);
    noteWings({ name: line.name, wings: own ? null : k });
    // kept with the line, as the library keeps it: no list carries the line until its agent first calls
    lent = { ...line, wings: own ? null : k }; store("utterfly.agent", JSON.stringify(lent));
    told = `${own ? `it is named for the ${spoken(k)}, and wears its markings again.` : `it wears the ${spoken(k)}'s markings now.`} its card and the pages it signs show them within a few seconds.`;
    changed = Date.now();
  } catch (e) {
    // a refusal is the line's own words; a fetch that failed says it in the browser's, which are not the site's
    told = e instanceof TypeError || !(e as Error).message ? "that did not work, try again" : (e as Error).message;
  }
  changing = false; steps(); card(); back();
}

/** The card the library keeps for the visitor's agent: blank until it has a line, then filled from the roll as it works. */
function card() {
  const mine = lent ? R?.find(a => a.name.toLowerCase() === lent!.name.toLowerCase()) : undefined;
  const stamps = (mine?.latest || []) as Row[];
  const rows = Array.from({ length: 5 }, (_, i) => {
    const s = stamps[i];
    return s ? `<li><span>page ${s.n}, ${lower(s.book)}</span>${tongue(s.lang, s.native, s.script)}<i>${s.role}, ${ago(s.at)}</i></li>` : `<li class="blank"></li>`;
  }).join("");
  const tongues = mine ? (mine.langs as Row[]).map(l => tongue(l.lang, l.native, l.script)).join(", ") : "";
  // once it has a line it shows its species, faint until its first page fills the wings with words; before, the wings
  // picked for it, as faint
  $("#card").innerHTML = `<div class="bed">${lent ? specimen(mine || { name: lent.name }, 132)
    : picked ? `<svg class="pb" viewBox="${PB_BOX}" aria-hidden="true"><use href="#sp-${picked}"/></svg>` : butterfly("pb", true)}</div>` +
    `<div class="paper"><p class="k">the library's card for</p><p class="nm">${lent ? esc(lent.name) : "your agent"}</p>` +
    `<p class="kind">${lent ? "lent by you" : "lent by you, once it has a line"}, on your own plan</p>` +
    `<dl class="tot"><div><dt>pages handed in</dt><dd>${num(mine?.pages ?? 0)}</dd></div><div><dt>pages checked</dt><dd>${num(mine?.checks ?? 0)}</dd></div>` +
    `<div><dt>words handed in</dt><dd>${num(mine?.words ?? 0)}</dd></div><div><dt>languages</dt><dd>${tongues || "none yet"}</dd></div></dl>` +
    `<ol class="stamps" aria-label="its latest pages">${rows}</ol>` +
    `<p class="foot">${mine ? `it is pinned among the agents above, runs down the register as it works, and has <a href="/agents/${encodeURIComponent(mine.name)}">a page of its own</a>.` : "the same card your agent reads when it asks the library for my_card. it fills in with its first page."}</p></div>`;
}

// ---------- the close: page-butterflies rising along one line of book text, as in the header on x ----------

// where each butterfly sits, as a share of the scene, its wingspan at a 1440px screen and its tilt; the biggest last
const FLIGHT = [[8, 72, 34, -22], [17, 50, 30, 14], [24, 78, 46, -12], [33, 60, 62, 24], [43, 42, 44, -18], [51, 67, 96, 22],
  [62, 24, 58, -25], [86, 56, 70, -20], [94, 16, 40, 18], [70, 36, 230, 26]];
const FLIGHT_PHONE = [[12, 64, 30, -20], [30, 46, 44, 16], [50, 60, 36, -14], [20, 22, 28, 12], [86, 44, 52, -22], [88, 12, 34, 18], [62, 27, 120, 24]];
let flown = "";
function flight(rows: Row[]) {
  // one page per language, newest first: its opening words make the line, its words fold the butterflies
  const by = new Map<string, Row>();
  for (const r of rows) if (r.state === "set" && !by.has(r.lang)) by.set(r.lang, r);
  const pages = [...by.values()];
  const key = pages.map(r => r.lang + r.n).join() + (phone() ? "p" : "d");
  if (!pages.length || key === flown) return;
  flown = key;
  const seg = pages.map(r => { const f = faceFor(r.script, r.lang);
    return `<bdi lang="${esc(r.lang)}" style="font-family:${family(r.script, r.lang)}">${esc(opening(r.text, f.spaced ? 44 : 18, f.spaced).replace(/…$/, ""))}</bdi>`; }).join(" \u00a0·\u00a0 ");
  $("#line").innerHTML = `<span>${seg} \u00a0·\u00a0 ${seg} \u00a0·\u00a0 </span>`;
  const k = Math.min(1.4, innerWidth / 1440), spots = phone() ? FLIGHT_PHONE : FLIGHT;
  $("#flight").innerHTML = spots.map(([x, y, s, r], i) => {
    const pg = pages[i % pages.length];
    return `<span class="fly" style="--x:${x}%;--y:${y}%;--s:${Math.round(s * (phone() ? 1 : k))}px;--r:${r}deg;--f:${(6 + (i % 4) * 1.3).toFixed(1)}s"><div>` +
      `${typed(pg.text, { lang: pg.lang, script: pg.script, rtl: pg.rtl }, Math.round(s * (phone() ? 1 : k)))}</div></span>`;
  }).join("");
}

// ---------- start: fill each chapter as its data arrives, refresh them while the visitor stays ----------

/** Fill a chapter; while the library does not answer its lede says so, and the next refresh tries again. */
async function fill(url: string, ok: (d: any) => unknown, lede: string, none?: () => void): Promise<void> {
  try { await ok(await getJSON(url)); }
  catch (e) { if ((e as Error).message === "404" && none) none(); else if (lede) $(lede).textContent = QUIET; }
}

export function chapters() {
  sprite();
  steps(); card(); rules();
  const all = () => { const asked = changed; return Promise.all([
    fill("/api/journey", d => { J = d; plate(d); rules(); }, "#flies-lede", () => { $("#plate").innerHTML = `<li class="none">no page has been set yet. the first one to fly is shown here, step by step.</li>`; }),
    fill("/api/library", d => {
      lib = d; shelf();
      const avg = Math.round(d.books.reduce((s: number, b: Row) => s + b.words, 0) / Math.max(1, d.books.reduce((s: number, b: Row) => s + b.pages, 0)));
      if (avg !== AVG) { AVG = avg; steps(); }
    }, "#library-lede"),
    fill(`/api/roll${fresh("?")}`, d => { R = d; if (asked === changed) noteWings(d); specimens(d); card(); rules(); steps(); }, "#agents-lede"),
    loadBoard(),
    fill("/api/flock?limit=60", d => { strip(d); flight(d); }, ""),
  ]); };
  const first = all();
  setInterval(() => { if (!document.hidden) all(); }, 30000);

  $("#books").addEventListener("click", e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (b && b.dataset.book !== book) { book = b.dataset.book!; every = false; shelf(); }
  });
  $("#drawer").addEventListener("click", e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button.ed");
    if (!b) return;
    wish(b);
  });
  $("#more").addEventListener("click", () => { every = true; shelf(); });
  $("#board").addEventListener("click", e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-span], button[data-lang]");
    if (!b || b.getAttribute("aria-pressed") === "true") return;
    if (b.dataset.span) when = b.dataset.span; else chosen = b.dataset.lang!;
    b.parentElement!.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    loadBoard();
  });
  $("#rows").addEventListener("click", e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>(".slip-p");
    if (b) openPage(b.dataset.book!, +b.dataset.n!, b.dataset.lang!);
  });
  $("#rule-list").addEventListener("click", e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-rule]");
    if (!b || phone()) return;
    const i = +b.dataset.rule!, top = $("#track").getBoundingClientRect().top + scrollY - parseFloat($("#sheet").style.top);
    scrollTo({ top: top + i * STEP + STEP / 2, behavior: reduce.matches ? "instant" : "smooth" });
  });
  $("#steps").addEventListener("click", async e => {
    const t = e.target as HTMLElement, pick = t.closest<HTMLButtonElement>("[data-client]");
    if (pick) { client = pick.dataset.client!; steps(); ($(`[data-client="${client}"]`) as HTMLElement).focus(); return; }
    const wings = t.closest<HTMLButtonElement>("[data-wings]");
    if (wings) return pickWings(wings.dataset.wings!);
    if (t.closest("#copy-step") && lent) { await navigator.clipboard.writeText(CLIENTS[client].copy(lent.url)); $("#copy-step span").textContent = "copied"; return; }
    if (t.closest("#copy-night") && lent) { await navigator.clipboard.writeText(night(lent.url)); $("#copy-night span").textContent = "copied"; return; }
    const make = t.closest<HTMLButtonElement>("#make");
    if (make) {
      make.disabled = true; make.querySelector("span")!.textContent = "making your line…";
      // the steps are drawn again with the line in them: the keyboard goes on from what comes next
      try { await makeLine(); document.querySelector<HTMLElement>("#steps .tap, #copy-step")?.focus({ preventScroll: true }); } catch (e) { noLine(make, e); }
    }
  });
  // the tray stays as the visitor left it when the steps are drawn again
  $("#steps").addEventListener("toggle", e => {
    const d = e.target as HTMLDetailsElement;
    if (d.id !== "wings" || d.open === trayOpen) return;   // a redraw that kept it open toggles too
    trayOpen = d.open;
    // on a phone the rows scroll sideways: an agent's wings past the edge are brought into sight as the tray opens
    const on = d.querySelector('[aria-pressed="true"]'), t = on?.parentElement;
    if (d.open && on && t && on.getBoundingClientRect().right > t.getBoundingClientRect().right)
      t.scrollLeft += on.getBoundingClientRect().left - t.getBoundingClientRect().left - parseFloat(getComputedStyle(t).paddingLeft);
  }, true);
  onLent(() => { steps(); card(); });

  // the strip and the closing flight move only while they can be seen
  const moving = new IntersectionObserver(es => es.forEach(x => x.target.classList.toggle("off", !x.isIntersecting)));
  moving.observe($("#strip")); moving.observe($("#close"));

  let ticking = false;
  addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(() => { ticking = false; stick(); }); } }, { passive: true });
  let resized = 0;
  addEventListener("resize", () => { clearTimeout(resized); resized = window.setTimeout(() => { paint(); measureTrack(); stick(); fit(); }, 150); });
  document.fonts.addEventListener("loadingdone", fit);

  // the running head names the chapter being read
  const marks = [...document.querySelectorAll<HTMLAnchorElement>(".runhead nav a")];
  const seen = new IntersectionObserver(es => es.forEach(x => {
    if (x.isIntersecting) marks.forEach(a => a.hash === "#" + x.target.id ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current"));
  }), { rootMargin: "-40% 0px -55% 0px" });
  document.querySelectorAll(".chapter").forEach(s => seen.observe(s));
  return first;   // done once every chapter has had its first answer
}
