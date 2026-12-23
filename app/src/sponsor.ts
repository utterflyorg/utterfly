// The sponsor's page: pick a book and a language, burn the token for it, and see the title page the burn prints.
// The library reads the chain itself, so nothing is claimed here: however the tokens are sent, the page asks
// /api/burns until the burn is on its list. What a wallet is asked to send is the order as it stands on the page, once.
import "./style.css";
import "./pages.css";
import { faceFor, loadFace } from "./page";
import { esc, family, tongue, ago, mark, sprite, colophon, addr, ticker, yours, pane, titlePage, type Words } from "./sections";

type Row = Record<string, any>;
type Wallet = { name: string; eth: { request: (a: { method: string; params?: unknown[] }) => Promise<any> } };
const $ = (s: string) => document.querySelector(s) as HTMLElement;
const lower = (s: unknown) => esc(String(s ?? "").toLowerCase());
const num = (x: number | bigint) => x.toLocaleString("en");
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const QUIET = "the library is not answering right now. trying again in a few seconds.";
const kept = new Map<string, string>();
/** Set what an element holds, and leave it alone while that is the same: a link in it keeps its focus, what is selected
 * stays selected, and a live line is said once. */
function put(s: string, html: string) {
  if (kept.get(s) === html) return;
  kept.set(s, html); $(s).innerHTML = html;
}

/** A refusal written to be read, as a wallet's own errors are not. */
class Said extends Error { status = 0; }
/** A call to the library: it refuses in its own words, and a silence is said for it. One on a line that died while a phone
 * was in its wallet is given up, so the next can be made. */
async function ask(u: string) {
  const r = await fetch(u, { signal: AbortSignal.timeout?.(15000) }).catch(() => null), d = await r?.json().catch(() => null);
  if (!r?.ok || !d) throw Object.assign(new Said(typeof d?.error === "string" ? d.error : QUIET), { status: r?.status ?? 0 });
  return d;
}

let lib: { books: Row[]; langs: Row[]; editions: Row[] };
let L: Row;                            // the library at a glance, as the colophon has it
let T: Row, MIN = 0n;                  // the token, and the fewest of it that sponsor an edition
let book = "", lang = "", want = "";   // the edition picked, and the language asked for, kept from book to book
let quote: Row | null = null;          // what to send for it, once the library has said and this page has checked
let B: Row | null = null;              // the library's last answer about burns
let sent: Row | null = null;           // the burn a wallet was asked for, until the library has counted it
let won: Row | null = null;            // a burn counted while the visitor looked on
let busy = false, run = 0, word = "";  // whether a wallet is being asked, the how manyth time, and what was last said about it, as html

const theBook = () => lib.books.find(b => b.id === book)!;
const theLang = () => lib.langs.find(l => l.code === lang)!;
const at = (b: string, l: string): Row => lib.editions.find(e => e.book === b && e.lang === l) ?? { stage: "egg", drafted: 0, done: 0 };
/** The languages a book can still be sponsored in, the most spoken first. */
const open = (b: Row) => lib.langs.filter(l => l.code !== b.lang && at(b.id, l.code).stage !== "imago");
/** An edition as a sentence names it. */
const named = (b: string, l: string) => `${lower(lib.books.find(x => x.id === b)?.title_en ?? b)} in ${lower(lib.langs.find(x => x.code === l)?.name ?? l)}`;
const path = (b: string, l: string) => `${encodeURIComponent(b)}/${encodeURIComponent(l)}`;
/** The burn counted a moment ago, when it is for the edition on the page. */
const counted = () => (won?.book_id === book && won?.lang === lang ? won : null);

// ---------- the title page the burn prints ----------

const texts = new Map<string, Words | null>();
/** What stands in the leaf's window. */
const view = () => { const e = at(book, lang); return pane(e, theBook(), texts.get(book), !!counted()?.egg && e.stage === "larva"); };
/** A book's opening words, asked for once. The leaf never waits for them: until they are in, or when they do not come, its
 * window holds the plain mark. */
async function opening(b: string) {
  if (texts.has(b)) return;
  texts.set(b, null);
  try {
    const { book: x, page } = await ask(`/api/spread?book=${encodeURIComponent(b)}&n=1`), w: Words = { text: page.paras.join(" "), lang: x.lang, script: x.script, rtl: x.rtl };
    await loadFace(faceFor(w.script, w.lang), w.text);
    texts.set(b, w);
  } catch { return void texts.delete(b); }
  if (b === book && !document.querySelector("#leaf .waits, #leaf .prints")) $("#leaf .win").innerHTML = view();
}

function leaf() {
  const w = counted(), n = w ? BigInt(w.amount) : typed() ?? 0n;
  return titlePage(theBook(), theLang(), at(book, lang), view(), `<p class="ad">${w ? `<code>${esc(w.sponsor)}</code>` : "&nbsp;<i>your address</i>"}</p>`,
    `<b>${n < MIN ? "…" : num(n)}</b> ${ticker(T)}`, new Date(w?.at ?? B?.now ?? Date.now()).getUTCFullYear());
}

/** Set the title page. When another edition is picked the old one turns away about the spine, over the one that comes. */
function set(turn = false) {
  const el = $("#leaf"), page = el.querySelector<HTMLElement>(".book-leaf")!;
  el.querySelector(".turned")?.remove();
  if (turn && !reduce.matches) {
    const old = page.cloneNode(true) as HTMLElement;
    old.className = "book-leaf turned"; old.setAttribute("aria-hidden", "true");
    el.append(old);
    old.animate([{ transform: "none" }, { transform: "rotateY(-92deg)" }], { duration: 420, easing: "cubic-bezier(.45, 0, .85, .6)" }).finished.then(() => old.remove(), () => {});
  }
  page.className = "book-leaf";
  page.innerHTML = leaf();
}

/** The burn is counted: the address prints into its line, and the egg rocks, cracks and opens on the page inside it. The
 * leaf already stands as it will stay; this plays it once, when it can be seen. */
function print() {
  if (reduce.matches) return;
  const page = $("#leaf .book-leaf"), win = $("#leaf .win"), [born, half] = win.children;
  if (half) win.insertAdjacentHTML("beforeend", pane({ stage: "egg" }, theBook(), texts.get(book)));
  page.classList.add("waits");
  const eye = new IntersectionObserver(es => {
    if (!es.some(x => x.isIntersecting)) return;
    eye.disconnect();
    page.classList.replace("waits", "prints");
    if (!half) return;
    const egg = win.lastElementChild as SVGElement, rock = [0, -9, 8, -7, 5, 0].map(r => ({ transform: `rotate(${r}deg)` }));
    half.animate(rock, { duration: 620, delay: 420, easing: "ease-in-out" });
    egg.animate(rock, { duration: 620, delay: 420, easing: "ease-in-out" }).finished.then(() => {
      egg.style.clipPath = "polygon(0 0, 100% 0, 100% 54.5%, 81% 54.5%, 67% 51%, 55% 62.7%, 43% 51.8%, 31% 61.8%, 19% 54.5%, 0 54.5%)";   // the crack, as the half has it
      return egg.animate([{ transform: "none" }, { transform: "translateY(-5%)", offset: .22 }, { transform: "translate(-9%, -34%) rotate(-24deg)", opacity: 1, offset: .6 }, { transform: "translate(-30%, -26%) rotate(-78deg)", opacity: 0 }],
        { duration: 760, easing: "cubic-bezier(.4, 0, .6, 1)", fill: "forwards" }).finished;
    }).then(() => egg.remove(), () => {});
    born.animate([{ transform: "scaleY(.3)", opacity: 0 }, { opacity: 1, offset: .06 }, { transform: "none", opacity: 1 }], { duration: 680, delay: 1230, easing: "cubic-bezier(.3, 1.4, .5, 1)", fill: "backwards" });
  }, { threshold: .4 });
  eye.observe(win);
}

// ---------- the order: the book, the language, how many ----------

/** What was typed, as a whole number of tokens. "1,000,000", "10,00,000", "1 000 000" and "1.000.000" are all a million, in
 * arabic and persian digits too; "1000000,5" and "1.5" are no whole number, and are never read as a bigger one. */
function typed(): bigint | null {
  const t = ($("#many") as HTMLInputElement).value.trim().replace(/[\u0660-\u0669\u06F0-\u06F9]/g, c => String(c.charCodeAt(0) & 15)).replace(/\u066C/g, ",");
  const d = /^\d{1,3}(?:(?:,\d{2,3})*,\d{3}|(?:[\s'’_]\d{3})+|(?:\.\d{3}){2,})$/.test(t) ? t.replace(/\D/g, "") : t;
  return /^\d{1,40}$/.test(d) ? BigInt(d) : null;
}

const SINK = "0x000000000000000000000000000000000000dEaD";
const wei = (n: bigint, code: string) => (n * 1_000_000n + BigInt(code)) * 10n ** 12n;
const ODD = "the library's answer does not match what you picked, so nothing here can be sent. reload the page, and try again.";
/** What the library says to send for a burn. The call is written out here again, and an answer that is not the same to
 * the letter is neither shown nor sent. */
async function order(b: string, l: string, n: bigint) {
  const q = await ask(`/api/burn?book=${encodeURIComponent(b)}&lang=${encodeURIComponent(l)}&amount=${n}`);
  const low = (s: unknown) => String(s).toLowerCase(), word64 = (hex: string) => low(hex).padStart(64, "0");
  if (q.book === b && q.lang === l && /^\d{6}$/.test(q.code) && q.amount === `${n}.${q.code}` && low(q.sink) === low(SINK) &&
    low(q.to) === low(T.ca) && Number(q.chain) === Number(T.chain) &&
    low(q.data) === `0xa9059cbb${word64(SINK.slice(2))}${word64(wei(n, q.code).toString(16))}`) return q;
  throw new Said(ODD);
}

let turns = 0, later = 0;
/** Ask what to send for the order as it stands. Until the answer is in, nothing older is left that could be copied or sent. */
function price(wait = 0) {
  const n = typed(), mine = ++turns, say = (t: string) => { $("#many-n").textContent = t; status(); };
  clearTimeout(later);
  quote = null;
  if (n === null) return say("whole tokens only: just the digits.");
  if (n < MIN) return say(`at least ${num(MIN)}. fewer sponsor nothing.`);
  say("");
  later = window.setTimeout(async () => {
    let q: Row | null = null, no: Said | null = null;
    try { q = await order(book, lang, n); } catch (e) { no = e as Said; }
    if (mine !== turns) return;   // the order has changed since
    quote = q;
    say(no ? no.message : `the last six digits name this book: ${theBook().title_en.toLowerCase()} in ${theLang().name.toLowerCase()}.`);
    if (no?.status === 400) renew();   // it may have flown since the page was opened
    if (no && (!no.status || no.status >= 500)) later = window.setTimeout(price, 5000);
  }, wait);
}

const slip = (value: string, what: string, shown = esc(value)) =>
  `<span class="ca-line"><code>${shown}</code><button type="button" class="copy" data-copy="${esc(value)}" aria-label="copy ${what}">copy</button></span>`;
/** An exact amount. The commas between its thousands are drawn by the stylesheet: what is selected or copied is the plain
 * number, as a wallet wants it. */
const drawn = (amount: string) => {
  const [n, code] = amount.split(".");
  return `<span class="n">${n.replace(/\B(?=(\d{3})+$)/g, " ").split(" ").map(x => `<span>${x}</span>`).join("")}.<b>${code}</b></span>`;
};
/** The exact amount, and everything another wallet has to be told by hand. Before the library's first look at the chain a
 * burn would be lost, so there is nothing to copy yet. */
function slips() {
  put("#exact", quote ? `exactly <code>${drawn(quote.amount)}</code> ${ticker(T)}` : "");
  put("#hand", `<div><dt>send exactly</dt><dd>${quote && B?.read_at ? slip(quote.amount, "the amount", drawn(quote.amount)) : `<span class="ca-line"><code>…</code></span>`} ${ticker(T)}</dd></div>` +
    `<div><dt>to the dead address</dt><dd>${slip(SINK, "the dead address")}</dd></div>` +
    `<div><dt>the token, on robinhood chain</dt><dd>${slip(T.ca, "the token's address")}</dd></div>`);
  arm();
}

function languages() {
  const b = theBook(), list = open(b).sort((a, z) => a.name.localeCompare(z.name, "en"));
  const egg = (l: Row) => at(b.id, l.code).stage === "egg";
  // a name in another script is isolated, so it never pulls the words and numbers around it into its own direction
  const option = (l: Row, far: string, off = "") => `<option value="${esc(l.code)}"${off}>${lower(l.name)}${l.native.toLowerCase() === l.name.toLowerCase() ? "" : ` · \u2068${esc(l.native)}\u2069`}${far}</option>`;
  const group = (label: string, xs: Row[], far: (l: Row) => string) => (xs.length ? `<optgroup label="${label}">${xs.map(l => option(l, far(l))).join("")}</optgroup>` : "");
  // one that flew while it stood on the page keeps its place there, and is offered no more
  $("#lang").innerHTML = (at(b.id, lang).stage === "imago" ? option(theLang(), " · flown", " disabled") : "") + group("not started", list.filter(egg), () => "") +
    group("under way", list.filter(l => !egg(l)), l => ` · ${num(at(b.id, l.code).done)} of ${num(b.pages)} set`);
  ($("#lang") as HTMLSelectElement).value = lang;
}

let instead = "";   // why the language is not the one asked for, when it is not
/** An edition is picked: its title page is turned to, the address keeps it, and its six digits are asked for. */
function pick(b: string, l: string) {
  const first = !book, other = b !== book;
  if (counted()) won = null;
  book = b;
  const can = open(theBook()).map(x => x.code);
  lang = can.includes(l) ? l : yours().find(c => can.includes(c)) ?? can[0];
  if (other) languages();
  ($("#lang") as HTMLSelectElement).value = lang;
  $("#lang").style.fontFamily = `'EB Garamond',${family(theLang().script, lang)}`;
  (document.querySelector(`#books [value="${CSS.escape(book)}"]`) as HTMLInputElement).checked = true;
  if (!busy) word = "";
  // the notice is about the address as it was opened; from then on the line under the language says why it is another
  const no = first || lang === l ? "" : why(b, l, "above");
  instead = no && `${no} this order is for ${lower(theLang().name)} now. `;
  if (!first) $("#notice").hidden = true;
  document.title = `sponsor ${theBook().title_en.toLowerCase()} in ${theLang().name.toLowerCase()} · utterfly`;
  $("#where").innerHTML = named(book, lang);
  stage(); set(!first); price(); opening(book);
  try { history.replaceState(null, "", `/sponsor/${path(book, lang)}`); } catch { /* safari takes a hundred in ten seconds; the next pick brings the address along */ }
}

/** How far the edition is, in words. */
function stage() {
  const b = theBook(), e = at(book, lang);
  put("#lang-n", instead + (e.stage === "imago" ? `flown: every page is set. <a href="/read/${path(book, lang)}">read it</a>, or pick another language.`
    : (e.stage === "egg" ? "an egg: no agent has started it."
      : e.done ? `${num(e.done)} of its ${num(b.pages)} pages ${e.done === 1 ? "is" : "are"} set, and the other ${num(b.pages - e.done)} ${b.pages - e.done === 1 ? "waits" : "wait"} for an agent.`
      : `its ${num(b.pages)} pages wait for an agent.`) +
      (counted()?.mine ? " you sponsor it now." : B?.burns.some((x: Row) => x.book_id === book && x.lang === lang) ? " it has a sponsor already: burns for it add up, and the most burned goes first." : "")));
}

/** What the library says of its editions now is newer than what the page opened with. One that has flown is offered no
 * more, and when it is the one on the page it is not sold any longer, by hand neither. */
function learn(xs: Row[]) {
  let flew = false;
  for (const x of xs) {
    const e = lib.editions.find(y => y.book === x.book && y.lang === x.lang);
    if (e?.stage === "imago") continue;   // an answer may be older than what is known here
    if (e) Object.assign(e, x); else lib.editions.push({ drafted: 0, ...x });
    if (x.stage === "imago" && x.book === book) flew = true;
  }
  if (!flew) return;
  languages();
  if (at(book, lang).stage === "imago") { stage(); set(); if (quote) price(); }   // the library refuses it now, and says why
}
let renewed = Date.now();
/** The list of burns tells how far the sponsored editions are; whether one without a sponsor has flown is asked for here. */
async function renew() {
  renewed = Date.now();
  const d = await ask("/api/library").catch(() => null);
  if (d) learn(d.editions.filter((e: Row) => e.stage === "imago"));
}

// ---------- the burn, from a wallet in the browser ----------

const wallets = new Map<string, Wallet>();
/** Every wallet that announced itself (EIP-6963), or the one that only left itself on the window. */
const here = (): Wallet[] => {
  if (wallets.size) return [...wallets.values()];
  try { const eth = (window as Row).ethereum; return typeof eth?.request === "function" ? [{ name: "your browser's wallet", eth }] : []; }
  catch { return []; }   // an extension so broken that looking at it throws
};
/** A wallet's name as a sentence writes it: it is the wallet's own word, so it may not turn the words around it. */
const called = (w: Wallet) => `<bdi>${esc(w.name)}</bdi>`;
let offered: Wallet[] = [];   // the wallets as their ribbons stand on the page
function drawWallets() {
  offered = here();
  put("#wallets", offered.map((_, i) => `<button type="button" class="ribbon" data-w="${i}"><span></span></button>`).join("") ||
    `<p>this browser has no wallet in it. open this page in your wallet's own browser, or burn by hand below, from any wallet you have.</p>`);
  arm();
}
/** Each ribbon says what it burns. While nothing can be sent they are held, not taken away, so a key keeps its place and a
 * tap is told why. And while a wallet is asked, the order it is asked about cannot be changed under it. */
function arm() {
  const off = busy || !!sent || !quote || !B?.read_at, n = typed(), again = !!counted();
  const much = n !== null && n >= MIN ? `${again ? "another " : ""}${num(n)} ` : "";
  document.querySelectorAll<HTMLElement>("#wallets .ribbon").forEach((b, i) => {
    b.setAttribute("aria-disabled", String(off));
    if (b.textContent !== `burn ${much}with ${offered[i].name}`) b.firstElementChild!.innerHTML = `burn ${much}with ${called(offered[i])}`;
  });
  $("#wallets").classList.toggle("done", again);
  document.querySelectorAll<HTMLElement>("#order > li").forEach((li, i) => { li.inert = busy && i < 3; });
}

const chainOf = async (w: Wallet) => Number(await w.eth.request({ method: "eth_chainId" }));
const refused = (e: any) => e?.code === 4001 || /user.{0,20}(reject|denied|declin|cancel)/i.test(String(e?.message));
const STAYED = "your wallet stayed on another chain, so nothing was burned. this burn is on robinhood chain.";

/** The wallet is asked over to the token's chain, and told of the chain first when it does not know it. */
async function cross(w: Wallet, chain: string, still: <X>(p: Promise<X>) => Promise<X>) {
  const there = async () => await still(chainOf(w)) === Number(chain);
  if (await there()) return;
  const go = () => still(w.eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chain }] }));
  tell(`${called(w)} is on another chain. let it switch to robinhood chain.`);
  try {
    await go().catch(async e => {
      if (e?.code !== 4902 && e?.data?.originalError?.code !== 4902 && !/unrecognized chain/i.test(String(e?.message))) throw e;
      tell(`${called(w)} does not know robinhood chain yet. let it add the chain, then switch to it.`);
      await still(w.eth.request({ method: "wallet_addEthereumChain", params: [{ chainId: "0x1237", chainName: "Robinhood Chain", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
        rpcUrls: ["https://rpc.mainnet.chain.robinhood.com"], blockExplorerUrls: ["https://robinhoodchain.blockscout.com"] }] }));
      if (!await there()) await go();
    });
  } catch (e) { throw refused(e) ? new Said(STAYED) : e; }
  for (let i = 0; i < 10; i++) {   // some wallets answer before they have moved
    if (await there()) return;
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Said(STAYED);
}

const KEEP = "utterfly.burn";
/** The burn this page waits for, kept for a reload. A browser that keeps nothing for a page only loses that. */
function wait(s: Row | null) {
  sent = s; mined = 0; lost = false;
  try { if (s) sessionStorage.setItem(KEEP, JSON.stringify(s)); else sessionStorage.removeItem(KEEP); } catch { /* not kept */ }
}

async function burn(w: Wallet) {
  if (busy || sent) return;   // one tap, one burn
  const n = typed(), b = book, l = lang, priced = quote?.amount;
  won = null; set();
  if (!quote || n === null || !B?.read_at) return tell(HELD);
  const mine = ++run;
  /** What a wallet, or the library, answers while this is still the burn being asked for. A yes that comes after it was
   * stopped starts nothing. */
  const still = async <X>(p: Promise<X>) => {
    try { const x = await p; if (mine === run) return x; } catch (e) { if (mine === run) throw e; }
    throw 0;
  };
  busy = true;
  try {
    tell(`one moment…`);
    $("#told").scrollIntoView({ block: "nearest" });   // on a phone the line can stand below the screen's edge
    const q = await still(order(b, l, n));
    if (q.amount !== priced) throw new Said(ODD);
    tell(`${called(w)} asks whether this page may see your address. say yes in it.`);
    const from = (await still(w.eth.request({ method: "eth_requestAccounts" })))?.[0];
    if (!/^0x[0-9a-f]{40}$/i.test(from)) throw new Said("your wallet gave no address, so nothing was burned.");
    await cross(w, q.chain, still);
    const held = await still(w.eth.request({ method: "eth_call", params: [{ to: q.to, data: `0x70a08231${from.slice(2).toLowerCase().padStart(64, "0")}` }, "latest"] }));
    if (!/^0x[0-9a-f]{1,64}$/i.test(held)) throw new Said("your wallet could not say how many tokens it holds, so nothing was burned. try again in a moment.");
    if (BigInt(held) < wei(n, q.code)) {
      const micro = BigInt(held) / 10n ** 12n, most = (micro - BigInt(q.code)) / 1_000_000n, rest = String(micro % 1_000_000n).padStart(6, "0").replace(/0+$/, "");
      throw new Said(`this wallet holds ${num(micro / 1_000_000n)}${rest && `.${rest}`} ${ticker(T)}, and this burn takes ${num(n)}.${q.code}: the six digits come on top. ` +
        (most >= MIN ? `it can burn ${num(most)} at the most.` : "nothing was burned."));
    }
    await still(order(b, l, n));   // an edition can fly while a wallet is open, and then the library refuses it
    if (await still(chainOf(w)) !== Number(q.chain)) throw new Said(STAYED);
    // what is sent is what the page shows at this moment, or nothing is
    if (quote?.amount !== q.amount) throw new Said("the order has changed in the meantime, so nothing was burned.");
    const s = { tx: "", from, book: b, lang: l, stage: at(b, l).stage, amount: q.amount, wallet: w.name, at: B.now, on: Date.now() };
    wait(s);   // before the wallet is asked: it may send and never say so, and the page may be loaded again meanwhile
    tell(`confirm it in ${called(w)}: <b>${drawn(q.amount)} ${ticker(T)}</b> for ${named(b, l)}.`);
    const tx = await still(w.eth.request({ method: "eth_sendTransaction", params: [{ from, to: q.to, data: q.data, value: "0x0", chainId: q.chain }] }));
    if (!/^0x[0-9a-f]{64}$/i.test(tx)) throw new Error();
    wait({ ...s, tx, on: Date.now() });
    word = "";
  } catch (e: any) {
    if (mine !== run) return;   // stopped, or counted before its wallet said a word
    const no = refused(e), open = e?.code === -32002, poor = /insufficient funds/i.test(String(e?.message));
    if (no || open || poor) wait(null);   // sure words that nothing was sent; any others leave the burn looked for
    if (e?.status) price();   // what the library refuses is not offered any longer
    word = e instanceof Said ? (e.message === QUIET ? "the library is not answering right now, so nothing was burned. try again in a moment." : `${esc(e.message)}${e.status ? " nothing was burned." : ""}`)
      : no ? "you turned it down in your wallet, so nothing was burned."
      : open ? "your wallet has a request open already. answer that one in your wallet, then try again."
      : poor ? "your wallet has too little eth on robinhood chain for the chain's own fee, so nothing was burned."
      : sent ? "your wallet did not say whether it was sent. look at its latest activity: a burn that went out is counted by itself. if there is none, stop waiting, then burn again."
      : "your wallet could not do that, so nothing was burned. try again in a moment.";
  }
  busy = false; status(); poll();
}

// ---------- what is said while it burns, and once it is counted ----------

const early = "the library has not looked at the chain yet. it counts burns from its first look on, so wait for that before you burn.";
const tell = (html: string) => { word = html; status(); };
const HELD = "?";   // the word after a tap while there is nothing to send: status() says why, for as long as it is so
const txLink = (tx: string) => (T.explorer ? `<a href="${esc(T.explorer.replace(/\/$/, ""))}/tx/${esc(tx)}" target="_blank" rel="noopener">the transaction</a>` : "the transaction");
/** The library reads the chain every few seconds; when it has not for three minutes, its node is not answering. */
const stale = () => !!B?.read_at && B.now - B.read_at >= 180000;
let mined = 0, lost = false, down = false;   // when the burn was seen on the chain, by this page's clock; whether its wallet's node never saw it; whether the library is silent
let looked = 0;                             // when the library last read the chain, by the same clock

function status() {
  // the line under the amount knows what is wrong with the order; while it is empty the answer is on its way
  let html = word !== HELD ? word : quote ? "" : esc($("#many-n").textContent) || "one moment, the amount is on its way.";
  if (won) {
    const url = `/read/${path(won.book_id, won.lang)}`, much = `${num(won.amount)} ${ticker(T)}`, what = `${String(won.book).toLowerCase()} in ${won.lang_name.toLowerCase()}`;
    const done = at(won.book_id, won.lang).stage === "imago";   // by now: a short book can fly while its sponsor is still in the wallet
    // a burn sent by hand may be a stranger's, and what had flown had no queue left: the line to post says no more than is true
    const post = `${won.mine && !won.late ? `i burned ${much}, and ${what} ${done ? "is finished" : "moved up the queue"}` : `${much} burned to sponsor ${what}`} at @utterflyorg ʚɞ`;
    html = `<b>counted.</b> ${won.mine ? "your address" : addr(T, won.sponsor, "tx", won.tx)} is printed in ${named(won.book_id, won.lang)}` +
      (won.late ? ". it had flown already, so there was no queue left to move up." : done ? ", and it has flown: every page is set." : ", and its pages now go before every book nobody burned for. agents take them one at a time, and a second agent checks each.") +
      `<span class="ways"><a${counted() ? ' class="ribbon"' : ""} href="https://x.com/intent/post?text=${encodeURIComponent(post)}&amp;url=${encodeURIComponent(location.origin + url)}" target="_blank" rel="noopener"><span>post it on x</span></a> <a href="${esc(url)}">see it in the book</a></span>`;
  } else if (sent && !busy && !word) {
    const it = `${drawn(sent.amount)} ${ticker(T)} for ${named(sent.book, sent.lang)}`;
    html = !sent.tx ? `your wallet was asked for ${it}. look at its latest activity before you burn again: a burn that went out is counted by itself.`
      : lost ? `burning ${it}: ${txLink(sent.tx)} has not reached the chain. look at your wallet's latest activity.`
      : `${mined ? "burned" : "burning"} ${it}: ${txLink(sent.tx)} is ${mined ? "on the chain" : "on its way to the chain"}. ` +
        (down ? "the library is not answering right now. your burn is safe, and is counted once it does."
          : stale() ? "the library cannot read the chain right now. your burn is safe, and is counted once its node answers."
          : mined && looked - mined > 60000 ? `the library has read past it and counted nothing. fewer than ${num(MIN)} sponsor nothing; a burn its node left out is found when it reads those blocks again.`
          : "your address is printed once the library has counted it.");
  } else if (!html && !B?.read_at) html = B ? early : down ? QUIET : "";
  else if (!html && stale()) html = "the library cannot read the chain right now. a burn is safe all the same, and is counted once its node answers.";
  if (!won && (busy || sent)) html += `<span class="ways"><button type="button" class="wish" id="leave">stop waiting</button></span>`;
  const told = $("#told"), inside = told.contains(document.activeElement);
  put("#told", html);
  if (inside && !told.contains(document.activeElement)) (document.querySelector<HTMLElement>("#leave") ?? told).focus({ preventScroll: true });   // the key keeps its place in the line
  slips();
}

// ---------- every burn so far, and how the page knows of a new one ----------

let seen: Set<string> | null = null, all = false, next = 0, asking = false, near = 0, missed = 0;
const key = (x: Row) => `${x.tx}:${x.log}`;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The library's answer: the list is set again, and a burn that is new on it may be the one waited for. Whatever it tells
 * of, what the visitor has picked stays picked. */
function take(d: Row) {
  const first = B && !B.read_at && d.read_at;
  B = d; down = false; looked = d.read_at ? Date.now() - (d.now - d.read_at) : 0;
  if (L.counts.burned !== d.burned) { L.counts.burned = d.burned; colophon(L); }   // the foot of the page says what the list says
  const rows = d.burns as Row[], s = sent;
  // the page's own transaction, or the same burn sent again under another name, as a wallet does to speed one up: never one
  // that was on the list before
  const got = s ? rows.find(x => same(x.tx, s.tx) || (!seen?.has(key(x)) && same(x.sponsor, s.from) && x.book_id === s.book && x.lang === s.lang && x.at >= s.at - 2000))
    : seen && !busy && !counted()?.mine ? rows.find(x => !seen!.has(key(x)) && x.book_id === book && x.lang === lang) : undefined;
  const was = got && (s?.stage ?? at(got.book_id, got.lang).stage), egg = was === "egg" && got!.stage !== "egg";
  const late = !!got?.flown && was === "imago";   // a book that had flown and was on its way again, a page of it reopened, still had a queue
  learn(rows.map(x => ({ book: x.book_id, lang: x.lang, stage: x.stage, done: x.done })));
  if (got) {
    won = { ...got, mine: !!s, egg, late }; word = "";
    if (s) { wait(null); run++; busy = false; }   // its wallet may not have said so yet, or never will
    if (counted()) { set(); print(); }
  }
  if (!busy) seen = new Set(rows.map(key));   // one counted while the wallet still has the word is news once it has answered
  if (first && !quote) price();   // until its first look at the chain the library names no amount
  stage(); status(); burns();
}

function burns() {
  const rows = B!.burns as Row[], shown = all ? rows : rows.slice(0, 12), read = B!.read_at;
  const when = (t: number) => ago(t + Date.now() - B!.now);   // by the library's clock, whatever the visitor's says
  $("#burns-l").innerHTML = (B!.count ? `<b>${num(B!.count)}</b> ${B!.count === 1 ? "burn" : "burns"} so far, <b>${num(B!.burned)}</b> ${ticker(T)} in all. ` +
      (B!.waiting ? `<b>${num(B!.waiting)}</b> ${B!.waiting === 1 ? "page waits" : "pages wait"} in the ${B!.count === 1 ? "edition it" : "editions they"} sponsored. ` : "")
    : "no burn yet. the first one is printed here. ") +
    (!read ? "the library has not looked at the chain yet." : `the library last read the chain ${when(read)}${stale() ? ", and its node is not answering. a burn made since is safe, and is counted once it does" : ""}.`);
  put("#burns", shown.map(x => `<li><time datetime="${new Date(x.at).toISOString()}"></time><p><span>${addr(T, x.sponsor, "tx", x.tx)}</span> <span>burned <b>${num(x.amount)}</b> ${ticker(T)}</span> ` +
    `<span>for <a href="/read/${path(x.book_id, x.lang)}">${lower(x.book)} in ${tongue(x.lang, x.native, x.script)}</a></span> ` +
    `<span class="fore" style="--n:${+x.pages};--d:${+x.done}" aria-hidden="true"></span> ` +
    `<i>${mark(x.stage, x.done, 0, x.pages)} ${x.stage === "imago" ? "flown" : x.stage === "egg" ? "not started" : `${num(x.done)} of ${num(x.pages)} set`}</i></p></li>`).join(""));
  document.querySelectorAll("#burns time").forEach((t, i) => { t.textContent = when(shown[i].at); });
  $("#burns-more").hidden = shown.length === rows.length;
}

/** Ask for the list: every 3 s while a burn is waited for, every 6 s otherwise, and only while someone is looking. */
async function poll() {
  clearTimeout(next);
  if (asking || document.hidden) return;
  asking = true;
  try { take(await ask("/api/burns")); }
  catch (e) {
    // one such answer can be a deploy going by; the second in a row is the library's word
    missed = (e as Said).status === 404 ? missed + 1 : 0;
    if (missed > 1 && !sent) return closed();
    down = true; status();
    $("#burns-l").textContent = QUIET;
  } finally { asking = false; }
  next = window.setTimeout(poll, sent || Date.now() < near ? 3000 : 6000);
  if (Date.now() - renewed > 30000) renew();
  // the list holds only burns that worked, so the wallet is asked whether this one did not
  const s = sent, w = s?.tx && !mined && here().find(x => x.name === s.wallet);
  if (!s || !w) return;
  const r = await w.eth.request({ method: "eth_getTransactionReceipt", params: [s.tx] }).catch(() => undefined);
  // it can say that there is none only from the chain the burn is on, and a burn has a few minutes to get there
  const none = r === null && Date.now() - s.on > 180000 && await chainOf(w).catch(() => 0) === Number(T.chain);
  if (sent !== s) return;
  if (r && Number(r.status) === 0) { wait(null); word = `${txLink(s.tx)} failed on the chain, so nothing was burned.`; }
  else if (r) mined = Date.now();
  lost = none;
  status();
}

/** No token to burn, or none any more: true too of a token that is there while the library does not read its chain. The
 * page goes on looking, and opens by itself. */
function closed() {
  book = ""; run++; turns++; clearTimeout(later);   // nothing is asked for here any more
  if (L?.token) { L.token.chain = null; colophon(L); }   // a page left open loses its ways in and its line at the foot too
  $("#notice").innerHTML = `sponsoring a book is not open right now. an edition still in its egg can be wished for in <a href="/#library">the library</a>.`;
  $("#notice").hidden = false;
  for (const s of ["#lede", "#order", "#facts", "#leaf", "#burns-s"]) $(s).hidden = true;
  const look = async () => {
    const live = document.hidden ? null : await ask("/api/live").catch(() => null);
    if (live?.token?.chain) location.reload(); else setTimeout(look, 60000);
  };
  setTimeout(look, 60000);
}

/** Why an edition asked for is not the one shown, when it is none that can be sponsored. */
function why(b: string, l: string, where = "below") {
  const x = lib.books.find(y => y.id === b), y = lib.langs.find(z => z.code === l), read = `<a href="/read/${path(b, l)}">read it</a>, or pick another language ${where}.`;
  if (b && !x) return "the library keeps no book at this address. these are the ones it has.";
  if (!x || !l) return "";
  if (!y) return "the library does not know the language at this address. pick another below.";
  if (l === x.lang) return `${lower(x.title_en)} was written in ${lower(y.name)}. ${read}`;
  return at(b, l).stage === "imago" ? `${lower(x.title_en)} has flown in ${lower(y.name)}: every page is set. ${read}` : "";
}

async function start() {
  try { [lib, L] = await Promise.all([ask("/api/library"), ask("/api/live")]) as [typeof lib, Row]; }
  catch { $("#books").innerHTML = `<p>${QUIET}</p>`; return void setTimeout(start, 5000); }
  T = L.token; colophon(L);
  if (!T?.chain) return closed();
  MIN = BigInt(T.min || 0);
  // the page's own words are true whether sponsoring is open or not; from here on it is
  $("#ask").innerHTML = `burn ${num(MIN)} ${ticker(T)} or more,`;
  $("#tk").innerHTML = ticker(T);
  if (T.url) $("#tk").insertAdjacentHTML("afterend", ` <a href="${esc(T.url)}" target="_blank" rel="noopener">get some</a>`);
  for (const x of document.querySelectorAll<HTMLElement>("#order > li")) x.hidden = false;
  $("#facts").innerHTML = ["among sponsored books the most burned goes first, then the earliest burn.",
    "a burn without the six digits goes to a book the library picks: of those nobody has sponsored, the one with the fewest pages left.",
    `less than ${num(MIN)} sponsors nothing.`].map(t => `<li>${t}</li>`).join("");
  ($("#many") as HTMLInputElement).value = num(MIN);
  const list = [...lib.books].sort((a, z) => a.pages - z.pages);
  $("#books").innerHTML = list.map(b => `<label><input type="radio" name="book" value="${esc(b.id)}"${open(b).length ? "" : " disabled"}><span>${lower(b.title_en)}</span>` +
    `<span class="fore" style="--n:${+b.pages}" aria-hidden="true"></span><i>${open(b).length ? `${num(b.pages)} pages` : "flown in every language"}</i></label>`).join("");
  let [, , b = "", l = ""] = location.pathname.split("/").map(x => { try { return decodeURIComponent(x); } catch { return x; } });
  const no = why(b, l);
  $("#notice").innerHTML = no; $("#notice").hidden = !no;
  // a burn on its way is waited for again after a reload, whatever the address says; its order is set again only where the
  // address asks for no other
  try { const s = JSON.parse(sessionStorage.getItem(KEEP) || "null"); if (/^\d+\.\d{6}$/.test(s?.amount)) sent = s; } catch { /* nothing was kept */ }
  if (sent && (!b || (b === sent.book && (!l || l === sent.lang)))) { b = sent.book; l = sent.lang; ($("#many") as HTMLInputElement).value = num(BigInt(sent.amount.split(".")[0])); }
  want = lib.langs.some(x => x.code === l) ? l : "";
  pick([lib.books.find(x => x.id === b), ...list].find(x => x && open(x).length)!.id, l);
  poll(); drawWallets();
}

$("#books").addEventListener("change", e => pick((e.target as HTMLInputElement).value, want || lang));
$("#lang").addEventListener("change", e => { want = (e.target as HTMLSelectElement).value; pick(book, want); });
$("#many").addEventListener("input", () => { if (counted()) won = null; if (!busy) word = ""; set(); stage(); price(250); });
$("#many").addEventListener("change", e => { const n = typed(); if (n !== null) (e.target as HTMLInputElement).value = num(n); });
$("#wallets").addEventListener("click", e => { const b = (e.target as HTMLElement).closest<HTMLElement>("[data-w]"); if (b) burn(offered[+b.dataset.w!]); });
$("#told").addEventListener("click", e => {
  if ((e.target as HTMLElement).id !== "leave") return;
  const s = sent;
  run++; busy = false; wait(null);
  tell(!s ? "stopped. nothing was burned." : s.tx ? "this page has stopped waiting. if the burn reaches the chain, it is counted all the same."
    : "this page has stopped waiting. if your wallet still asks, say no there: a yes burns all the same, and is counted.");
  document.querySelector<HTMLElement>("#wallets .ribbon")?.focus();
});
$("#hand").addEventListener("click", e => { if ((e.target as HTMLElement).closest("[data-copy]")) near = Date.now() + 600000; });   // whoever copies is about to burn
$("#burns-more").addEventListener("click", () => { all = true; burns(); $("#burns li:nth-child(13) a").focus(); });
document.addEventListener("visibilitychange", () => { if (book) poll(); });

addEventListener("eip6963:announceProvider", e => {
  const { info, provider } = (e as CustomEvent).detail ?? {};
  if (typeof info?.uuid !== "string" || typeof provider?.request !== "function") return;
  wallets.set(info.uuid, { name: String(info.name || "your wallet").slice(0, 40), eth: provider });
  if (book) drawWallets();
});
dispatchEvent(new Event("eip6963:requestProvider"));
addEventListener("ethereum#initialized", () => { if (book) drawWallets(); });

sprite();
start();
