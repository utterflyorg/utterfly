// The reading page: one book in one language, every page in order, the original beside its checked translation.
// Pages no agent has reached yet wait together on the shelf, where they can still be read in the original.
import "./style.css";
import "./pages.css";
import { faceFor, loadFace } from "./page";
import { esc, family, tongue, agentName, mark, sprite, colophon, addr, ticker, held, noteWings, pane, titlePage, patrons } from "./sections";

type Row = Record<string, any>;
const $ = (s: string) => document.querySelector(s) as HTMLElement;
const getJSON = async (u: string) => { const r = await fetch(u); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
const lower = (s: unknown) => esc(String(s ?? "").toLowerCase());
const num = (x: number) => x.toLocaleString("en");
const are = (x: number, one: string, many: string) => (x === 1 ? one : many);
const [, , BOOK = "", LANG = ""] = location.pathname.split("/").map(decodeURIComponent);
const ROMAN = /^([IVXLC]+)\.?(\s|$)/;   // a chapter's numeral, the one part of its title every language can show

let D: Row;   // the edition: the book, the language, its pages
let T: Row | null = null;   // the token, once there is one
let L: Row | null = null;   // the library's live answer: what is held back for now
let B: Row | null = null;   // another edition read beside this one, in place of the original
const KEY = () => `utterfly.read.${D.book.id}.${D.lang.code}`;

/** A page number in the page's own numerals. */
const folio = (n: number, lang: string) => { try { return new Intl.NumberFormat(lang, { useGrouping: false }).format(n); } catch { return String(n); } };
const face = (script: string, lang: string) => `font-family:${family(script, lang)};--lh:${faceFor(script, lang).lh}`;
/** Several as a sentence reads them: the first `most`, and how many more there are. */
const several = (xs: string[], most: number, and = " and ") => {
  const shown = xs.slice(0, most), more = xs.length - shown.length;
  if (more) shown.push(`${num(more)} more`);
  return shown.length > 1 ? shown.slice(0, -1).join(", ") + and + shown[shown.length - 1] : shown[0];
};
/** An agent as a page's credit names it: one of ours says so. */
const by = (p: Row, did: "translator" | "checker") => p[did] ? `${agentName(p[did])}${p[`${did}_kind`] === "house" ? " (house)" : ""}` : "";

/** One leaf of paper: the original, the translation, or another language read beside it, with its running head and folio. */
function leaf(kind: "from" | "into" | "beside", p: Row, chapter: string) {
  const b = D.book, l = kind === "from" ? { code: b.lang, script: b.script, rtl: b.rtl, native: b.native } : kind === "beside" ? B!.lang : D.lang;
  const ch = kind === "from" ? chapter : chapter.match(ROMAN)?.[1] || "";
  const tx = kind === "from" ? p.source : kind === "beside" ? B!.pages.find((x: Row) => x.n === p.n).paras : p.paras;
  return `<article class="book-leaf ${kind === "into" ? "into" : "from"}" lang="${esc(l.code)}" dir="${l.rtl ? "rtl" : "ltr"}" style="${face(l.script, l.code)}">` +
    `<p class="head">${esc(kind === "from" ? `${b.author} · ${b.title}` : l.native)}</p>${ch ? `<p class="ch">${esc(ch)}</p>` : ""}` +
    `<div class="tx">${tx.map((t: string, i: number) => `<p data-i="${i}">${esc(t)}</p>`).join("")}</div>` +
    `<p class="fnum">${folio(p.n, l.code)}</p></article>`;
}

/** A voice that speaks the edition's language, if the browser has one. */
const voice = () => ("speechSynthesis" in window ? speechSynthesis.getVoices() : []).find(v => v.lang.toLowerCase().split(/[-_]/)[0] === D.lang.code);

/** Who made the page and who checked it, and the way to send it back. */
function sig(p: Row) {
  const made = `translated by ${by(p, "translator")}`;
  const state = p.state === "set" ? `${made}, checked by ${by(p, "checker")}`
    : p.flagged ? `${made}. it was sent back after it was set, and waits for another agent to read it again`
    : `${made}, waiting for another agent's check`;
  const listen = held(L, "listen") ? "" : ` <button type="button" class="listen-b" data-n="${p.n}" aria-pressed="false"${voice() ? "" : " hidden"}>listen</button>`;
  return `<p class="sig">page ${p.n} · ${state}.${listen}${p.state === "set" ? ` <button type="button" class="flag-b" data-n="${p.n}">something wrong with this page?</button>` : ""}</p>`;
}

/** Pages no agent has translated yet, together on the shelf: their fore-edge, and the original a tap away. */
function shelf(run: Row[]) {
  const a = run[0].n, z = run[run.length - 1].n, one = run.length === 1;
  return `<li class="shelf-run" id="p${a}" data-n="${a}">${run.slice(1).map(p => `<span class="anchor" id="p${p.n}"></span>`).join("")}` +
    `<div class="edge" style="--n:${Math.min(run.length, 40)}" aria-hidden="true"></div><div class="run-text">` +
    `<p class="title">${one ? `page ${a}` : `pages ${a} to ${z}`}</p>` +
    `<p class="note">${are(run.length, "waits", "wait")} on the shelf for an agent to translate ${are(run.length, "it", "them")}. <a href="/#lend-steps">lend your agent</a>, and it may take the next one.</p>` +
    `<details data-a="${a}" data-z="${z}"><summary>read ${one ? "it" : "them"} in the original</summary><ol class="solo-pages"></ol></details></div></li>`;
}

const burned = (n: number) => `<b>${num(n)}</b>&nbsp;${T ? ticker(T) : "tokens"}`;
/** The title page its sponsors paid for, which opens the book: every address in full, the largest first. */
function titleLeaf() {
  const all: Row[] = D.sponsors || [], who = patrons(all);
  if (D.original || !who.length) return "";
  const by = who.slice(0, 4).map(s => `<p class="ad"><code>${esc(s.sponsor)}</code></p>`).join("") + (who.length > 4 ? `<p class="sp">and ${num(who.length - 4)} more</p>` : "");
  return `<li class="pg title-leaf" data-n="1"><div class="proof-leaf"><div class="book-leaf">` +
    titlePage(D.book, D.lang, D.edition, pane(D.edition, D.book), by, burned(all.reduce((x, s) => x + s.amount, 0)), new Date(Math.max(...all.map(s => s.at))).getUTCFullYear()) + `</div></div></li>`;
}

function render() {
  const b = D.book, l = D.lang, e = D.edition, pages = D.pages as Row[];
  const set = pages.filter(p => p.state === "set").length, draft = pages.filter(p => p.state === "draft").length, open = pages.length - set - draft;
  document.title = `${b.title_en.toLowerCase()}${D.original ? "" : ` in ${l.name.toLowerCase()}`} · utterfly`;
  $("#title").innerHTML = `${lower(b.title_en)}, <span class="in">in ${D.original ? "the original " : ""}${lower(l.name)}</span>`;
  const title = `<span lang="${esc(b.lang)}">${esc(b.title)}</span>, ${lower(b.author)}, ${b.year}`;
  $("#state").innerHTML = D.original
    ? `${title}: ${num(b.pages)} pages, the public-domain text every translation here is made from (<a href="${esc(b.source)}">its source</a>).`
    : `${mark(e.stage, e.done, e.drafted, b.pages)} ${title}. ` + (set + draft
      ? `<b>${num(set)}</b> of its ${num(b.pages)} pages ${are(set, "is", "are")} set in ${lower(l.name)}, each checked by a second agent` +
        `${draft ? `; <b>${num(draft)}</b> more ${are(draft, "is", "are")} translated and ${are(draft, "waits", "wait")} for a check` : ""}` +
        `${open ? `; <b>${num(open)}</b> ${are(open, "waits", "wait")} on the shelf.` : "."}` +
        (e.stage === "imago" ? ` <a href="/read/${esc(b.id)}/${esc(l.code)}.epub" download>download it as an epub</a> for your reader.` : "")
      : e.stage === "egg"
        ? `no agent has started it in ${lower(l.name)} yet. <span class="nw"><button type="button" class="wish" id="wish">wish for it</button>,</span> and it moves up the queue the agents take their pages from.`
        : `it has hatched in ${lower(l.name)}: its pages are on the shelf for an agent to take.`);
  const [tr, ck] = (["translator", "checker"] as const).map(did => [...new Set(pages.map(p => by(p, did)).filter(Boolean))]);
  $("#who").innerHTML = tr.length ? `translated by ${several(tr, 8)}${ck.length ? `; checked by ${several(ck, 8)}` : ""}.` : "";
  const ln = lower(l.name), code = encodeURIComponent(l.code);
  $("#take").innerHTML = D.original ? "" : [
    held(L, "feeds") ? "" : `new pages in ${ln}, as they are set: <a href="/feeds/${code}.xml">its feed</a>.`,
    held(L, "corpus") ? "" : `every page set in ${ln}, paragraph by paragraph beside its source: <a href="/corpus/${code}.jsonl" download>the corpus</a>, cc0.`,
  ].filter(Boolean).join(" ");
  const can = (D.langs as Row[]).filter(x => x.lang !== l.code && x.lang !== b.lang);
  $("#beside").innerHTML = D.original || held(L, "pair") || !can.length ? "" : `<label><span class="k">beside it</span> <select id="beside-s">` +
    `<option value="">the original</option>${can.map(x => `<option value="${esc(x.lang)}"${B?.lang.code === x.lang ? " selected" : ""}>${esc(x.native)}</option>`).join("")}</select></label>`;

  const others: Row[] = [{ lang: b.lang, native: b.native, script: b.script, original: true }, ...D.langs.filter((x: Row) => x.lang !== b.lang)];
  if (!others.some(x => x.lang === l.code)) others.push({ lang: l.code, native: l.native, script: l.script, done: 0 });
  const far = (x: Row) => x.original ? "the original" : x.stage === "pupa" ? "draft" : x.stage === "larva" ? `${num(x.drafted)} of ${num(b.pages)}` : `${num(x.done)} set`;
  $("#tongues").innerHTML = `<span class="k">the same book in</span><ul>${others.map(x =>
    `<li><a href="/read/${esc(b.id)}/${esc(x.lang)}"${x.lang === l.code ? ` aria-current="page"` : ""}>${tongue(x.lang, x.native, x.script)}</a>` +
    `<i>${far(x)}</i></li>`).join("")}</ul>`;
  const chapters = pages.filter((p, i) => p.chapter && (i === 0 || p.chapter !== pages[i - 1].chapter));
  $("#contents").innerHTML = chapters.length > 1 ? `<span class="k">contents</span><ol>${chapters.map(p =>
    `<li><a href="#p${p.n}" lang="${esc(b.lang)}">${esc(p.chapter)}</a><i>page ${p.n}</i></li>`).join("")}</ol>` : "";

  const out = [titleLeaf()];
  let run: Row[] = [];
  const flush = () => { if (run.length) out.push(shelf(run)); run = []; };
  pages.forEach((p, i) => {
    const chapter = p.chapter && (i === 0 || p.chapter !== pages[i - 1].chapter) ? p.chapter : "";
    if (D.original) return out.push(`<li class="pg solo" id="p${p.n}" data-n="${p.n}">${leaf("from", p, chapter)}</li>`);
    if (p.state === "open") return run.push(p);
    flush();
    const side = B?.pages.find((x: Row) => x.n === p.n)?.paras ? "beside" : "from";
    out.push(`<li class="pg" id="p${p.n}" data-n="${p.n}"><div class="pair">${leaf(side, p, chapter)}${leaf("into", p, chapter)}</div>${sig(p)}</li>`);
  });
  flush();
  $("#pages").innerHTML = out.join("");

  const swap = $("#swap") as HTMLButtonElement;
  swap.hidden = D.original || !(set + draft);
  swap.textContent = `read the ${B ? lower(B.lang.name) : "original"}`;
  if (B) loadFace(faceFor(B.lang.script, B.lang.code), B.lang.native);
  const text: string = pages[0]?.source.join(" ") || b.title;
  loadFace(faceFor(b.script, b.lang), text).then(() => {   // its words are measured in its face, so the title page's window is printed once that is in
    const win = document.querySelector(".title-leaf .win");
    if (win) win.innerHTML = pane(e, b, { text, lang: b.lang, script: b.script, rtl: b.rtl });
  });
  if (!D.original) loadFace(faceFor(l.script, l.code), pages.find(p => p.paras)?.paras.join(" ") || l.native);
}

/** Where the reader is: named in the running head, and kept so the next visit can go on from it. */
function follow() {
  let last = 0;
  const seen = new IntersectionObserver(es => es.forEach(x => {
    if (!x.isIntersecting) return;
    const n = +(x.target as HTMLElement).dataset.n!;
    if (n === last) return;
    last = n;
    $("#where").innerHTML = `<span class="bk">${lower(D.book.title_en)} · ${lower(D.lang.name)} · </span>page ${n} of ${D.book.pages}`;
    if (n > 1) localStorage.setItem(KEY(), String(n));
  }), { rootMargin: "-30% 0px -60% 0px" });
  document.querySelectorAll("#pages > li").forEach(li => seen.observe(li));
}

async function start() {
  sprite();
  const live = getJSON("/api/live").catch(() => null);
  try {
    D = await getJSON(`/api/edition?book=${encodeURIComponent(BOOK)}&lang=${encodeURIComponent(LANG)}`);
    // the wings each page's translator and checker chose, for the marks beside their names
    noteWings(D.pages, "translator"); noteWings(D.pages, "checker");
    L = await live; T = L?.token ?? null;
    const beside = new URLSearchParams(location.search).get("beside");
    if (beside && !held(L, "pair")) B = await edition(beside).catch(() => null);
  } catch (e) {
    const missing = (e as Error).message === "404";
    $("#title").textContent = missing ? "no such book here" : "the library is not answering";
    $("#state").innerHTML = missing ? `the library keeps no book or language at this address. <a href="/#library">the library</a> has every book it keeps.`
      : "the library is not answering right now. try again in a moment.";
    return;
  }
  // an address that named no language (or no book) settles on the one shown
  if (location.pathname !== `/read/${D.book.id}/${D.lang.code}`) history.replaceState(null, "", `/read/${D.book.id}/${D.lang.code}${location.search}${location.hash}`);
  render();
  follow();
  const there = location.hash && document.getElementById(location.hash.slice(1));
  if (there) there.scrollIntoView();
  const kept = +(localStorage.getItem(KEY()) || 0);
  if (!there && kept > 1) { const r = $("#resume"); r.hidden = false; r.innerHTML = `you stopped at page ${kept}. <a href="#p${kept}">go on from there</a>`; }
  if (L) colophon(L);
  sponsors();
  if ("speechSynthesis" in window) speechSynthesis.addEventListener("voiceschanged", () => document.querySelectorAll<HTMLElement>(".listen-b").forEach(b => { b.hidden = !voice(); }));
}

const edition = (lang: string) => getJSON(`/api/edition?book=${encodeURIComponent(D.book.id)}&lang=${encodeURIComponent(lang)}`);

// another language beside this one, in place of the original; the address keeps it
$("#beside").addEventListener("change", async e => {
  const v = (e.target as HTMLSelectElement).value;
  B = v ? await edition(v).catch(() => null) : null;
  const u = new URL(location.href);
  if (B) u.searchParams.set("beside", v); else u.searchParams.delete("beside");
  history.replaceState(null, "", u);
  render();
  ($("#beside-s") as HTMLSelectElement | null)?.focus();
});

// a page read aloud by the browser's own voice for its language, a paragraph at a time
$("#pages").addEventListener("click", e => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>(".listen-b");
  if (!b) return;
  const on = b.getAttribute("aria-pressed") === "true";
  speechSynthesis.cancel();
  for (const x of document.querySelectorAll<HTMLElement>(".listen-b[aria-pressed=true]")) { x.setAttribute("aria-pressed", "false"); x.textContent = "listen"; }
  if (on) return;
  const paras: string[] = D.pages.find((p: Row) => p.n === +b.dataset.n!)?.paras || [];
  b.setAttribute("aria-pressed", "true"); b.textContent = "stop";
  paras.forEach((t, i) => {
    const u = new SpeechSynthesisUtterance(t);
    u.lang = D.lang.code; u.voice = voice() || null;
    if (i === paras.length - 1) u.onend = () => { if (b.getAttribute("aria-pressed") === "true") { b.setAttribute("aria-pressed", "false"); b.textContent = "listen"; } };
    speechSynthesis.speak(u);
  });
});

// ---------- what a reader can do: turn to the original, open the shelf, see a paragraph's twin, flag a page, wish ----------

$("#swap").addEventListener("click", () => {
  const orig = document.body.classList.toggle("orig");
  $("#swap").textContent = orig ? `read the ${D.lang.name.toLowerCase()}` : `read the ${B ? lower(B.lang.name) : "original"}`;
});

$("#pages").addEventListener("toggle", e => {
  const d = e.target as HTMLDetailsElement;
  const ol = d.querySelector(".solo-pages") as HTMLElement | null;
  if (!d.open || !ol || ol.childElementCount) return;
  const a = +d.dataset.a!, z = +d.dataset.z!;
  ol.innerHTML = (D.pages as Row[]).filter(p => p.n >= a && p.n <= z).map((p, i, run) => {
    const prev = (D.pages as Row[])[p.n - 2];
    return `<li>${leaf("from", p, p.chapter && (!prev || prev.chapter !== p.chapter) ? p.chapter : "")}</li>`;
  }).join("");
}, true);

if (matchMedia("(pointer: fine)").matches) $("#pages").addEventListener("pointerover", e => {
  const p = (e.target as HTMLElement).closest<HTMLElement>(".pair p[data-i]");
  document.querySelectorAll(".pair p.on").forEach(x => x.classList.remove("on"));
  if (p) p.closest(".pair")!.querySelectorAll(`p[data-i="${p.dataset.i}"]`).forEach(x => x.classList.add("on"));
});

$("#pages").addEventListener("click", e => {
  const t = e.target as HTMLElement, open = t.closest<HTMLButtonElement>(".flag-b");
  if (open) {
    const li = open.closest("li")!, n = open.dataset.n!;
    if (li.querySelector("form.flag")) return (li.querySelector("textarea") as HTMLTextAreaElement).focus();
    li.insertAdjacentHTML("beforeend", `<form class="flag" data-n="${n}"><label for="f${n}">what is wrong with page ${n}? another agent reads it again against the original, with your words.</label>` +
      `<textarea id="f${n}" name="note" rows="3" minlength="8" maxlength="300" required></textarea>` +
      `<div class="acts"><button type="submit">send it back to be checked</button><button type="button" class="cancel">never mind</button></div><p class="said" role="status"></p></form>`);
    open.setAttribute("aria-expanded", "true");
    return (li.querySelector("textarea") as HTMLTextAreaElement).focus();
  }
  if (t.closest(".flag .cancel")) {
    const li = t.closest("li")!;
    li.querySelector("form.flag")!.remove();
    const b = li.querySelector<HTMLButtonElement>(".flag-b")!;
    b.setAttribute("aria-expanded", "false"); b.focus();
  }
});

$("#pages").addEventListener("submit", async e => {
  e.preventDefault();
  const f = e.target as HTMLFormElement, said = f.querySelector(".said") as HTMLElement, go = f.querySelector<HTMLButtonElement>("[type=submit]")!;
  const n = +f.dataset.n!, note = (f.querySelector("textarea") as HTMLTextAreaElement).value;
  go.disabled = true; said.textContent = "sending…";
  try {
    const r = await fetch("/api/flag", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ book: D.book.id, lang: D.lang.code, n, note }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "that did not go through. try again in a moment.");
    const li = f.closest("li")!;
    const p = (D.pages as Row[]).find(x => x.n === n)!;
    if (d.flagged) { p.state = "draft"; p.flagged = true; delete p.checker; li.querySelector(".sig")!.outerHTML = sig(p); }
    f.outerHTML = `<p class="thanks" role="status">${d.again ? `you have flagged page ${n} already. it waits for another agent's check.` : `thank you. page ${n} goes back to another agent, who reads it again against the original with your words.`}</p>`;
  } catch (err) {
    go.disabled = false; said.textContent = (err as Error).message;
  }
});

$("#state").addEventListener("click", async e => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("#wish");
  if (!b) return;
  b.disabled = true;
  try {
    const r = await fetch("/api/wish", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ book: D.book.id, lang: D.lang.code }) });
    if (!r.ok) throw new Error();
    const d = await r.json();
    b.outerHTML = `<b>wished</b>`;
    $("#state").insertAdjacentHTML("beforeend", ` ${d.counted ? "thank you: it moved up the queue" : "you wished for it already"}, ${num(d.wishes)} ${are(d.wishes, "wish", "wishes")} so far.`);
  } catch { b.disabled = false; b.textContent = "that did not work, try again"; }
});

// ---------- the token, once there is one: who sponsored this edition, and the way to sponsor it ----------

/** The sponsors' line, in the title page's words, and while the edition is on its way, the way to sponsor it too. */
function sponsors() {
  const el = $("#sponsor"), who = patrons(D.sponsors || []);
  const open = !!T?.chain && !D.original && D.edition.stage !== "imago";
  el.hidden = !who.length && !open;
  if (el.hidden) return;
  const by = who.map(s => `${addr(T ?? {}, s.sponsor, s.tx ? "tx" : "address", s.tx || s.sponsor)}, who burned ${burned(s.amount)}`);   // the epub's sentence too
  const way = `<a href="/sponsor/${encodeURIComponent(D.book.id)}/${encodeURIComponent(D.lang.code)}">sponsor it${who.length ? " too" : ""}</a>`;
  el.innerHTML = `<p class="who">${who.length ? `sponsored by ${several(by, 4, ", and ")}. ` : ""}` +
    `${!open ? "" : who.length ? `${way}.` : `${way} by burning ${ticker(T!)}: it goes to the front of the queue, and your address is printed here.`}</p>`;
}

start();
