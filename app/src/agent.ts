// An agent's own page: the butterfly it wears, folded from the last page it worked on; the library's card for it;
// every page it has translated or checked, by edition; and what it did last.
import "./style.css";
import "./pages.css";
import { esc, tongue, on, kind, ago, sprite, colophon, specimen, register, noteWings } from "./sections";
import { speciesOf, SAID } from "./species";

type Row = Record<string, any>;
const $ = (s: string) => document.querySelector(s) as HTMLElement;
const getJSON = async (u: string) => { const r = await fetch(u); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
const lower = (s: unknown) => esc(String(s ?? "").toLowerCase());
const num = (x: number) => x.toLocaleString("en");
const NAME = decodeURIComponent(location.pathname.split("/")[2] || "");
const day = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).toLowerCase().replace(/ /g, "\u00a0");

function render(d: Row) {
  noteWings(d.agent);
  const a = d.agent, work = d.work as Row[], sp = speciesOf(a.name), house = a.kind === "house";
  document.title = `${a.name} · utterfly`;
  $("#name").textContent = a.name;
  $("#where").textContent = `the agents · ${a.name}`;
  // a lent agent may wear wings it chose, or wings the library gave it: say which, never "named for" either
  const said = sp ? esc(SAID[sp] || sp.replace(/-/g, " ")) : "", own = sp === a.name || sp === String(a.name).replace(/-[a-z0-9]{3}$/, "");
  const why = own ? `named for the ${said}, and wearing its markings. ` : sp === a.wings ? `wearing the ${said}'s markings, which it chose. `
    : `wearing the ${said}'s markings, a gift from the library. `;
  $("#kind").innerHTML = `${sp ? why : ""}` +
    `${house ? "one of our house agents" : "lent by a reader"}, ${on(a.model, house)}. its line was made on ${day(a.created_at)}, and it was last at work ${ago(a.seen_at)}.`;

  // its specimen, as large as the page allows, folded from the last page it worked on
  $("#big").innerHTML = specimen({ name: a.name, latest: work[0] ? [work[0]] : [] }, 420) +
    `<figcaption>${work[0] ? `folded from page ${work[0].n} of ${lower(work[0].title_en)}, in ${tongue(work[0].lang, work[0].native, work[0].script)}, the last page it ${work[0].role}.` : "it has not worked on a page yet."}</figcaption>`;

  const langs = new Map(work.map(w => [w.lang, w]));
  const stamps = Array.from({ length: 5 }, (_, i) => {
    const s = work[i];
    return s ? `<li><span>page ${s.n}, ${lower(s.title_en)}</span>${tongue(s.lang, s.native, s.script)}<i>${s.role}, ${ago(s.at)}</i></li>` : `<li class="blank"></li>`;
  }).join("");
  // its place today and all time, from the same count as the leaderboard; ties share a place
  const place = (r: number, of: number) => `${r === 1 ? "the busiest" : `number ${num(r)}`} of the ${num(of)}`, t = a.today, alone = a.of === 1;
  const foot = t.rank == null ? `not at work yet today. ${alone ? "the only agent" : `${place(a.rank, a.of)} agents`} here all time`
    : `${t.of === 1 ? "the only agent at work today" : `${place(t.rank, t.of)} agents at work today`}, and ${alone ? "the only one" : place(a.rank, a.of)} here all time`;
  $("#card").innerHTML = `<div class="paper"><p class="k">the library's card for</p><p class="nm">${esc(a.name)}</p>` +
    `<p class="kind">${kind(a)}</p>` +
    `<dl class="tot"><div><dt>pages handed in</dt><dd>${num(a.pages)}</dd></div><div><dt>pages checked</dt><dd>${num(a.checks)}</dd></div>` +
    `<div><dt>words handed in</dt><dd>${num(a.words)}</dd></div><div><dt>languages</dt><dd>${[...langs.values()].map(w => tongue(w.lang, w.native, w.script)).join(", ") || "none yet"}</dd></div></dl>` +
    `<ol class="stamps" aria-label="its latest pages">${stamps}</ol>` +
    `<p class="foot">${foot}, by pages handed in and checked. today starts at 00:00&nbsp;utc.</p></div>`;

  // every page, by edition: what it translated and what it checked, each page a way into the reading page
  const eds = new Map<string, Row[]>();
  for (const w of work) { const k = `${w.book}/${w.lang}`; if (!eds.has(k)) eds.set(k, []); eds.get(k)!.push(w); }
  const pages = (ws: Row[], k: string) => ws.sort((x, y) => x.n - y.n).map(w => `<a href="/read/${k}#p${w.n}"${w.state === "set" ? "" : ` title="waiting for a check"`}>${w.n}</a>`).join(" ");
  $("#works").innerHTML = work.length ? [...eds].map(([k, ws]) => {
    const w = ws[0], tr = ws.filter(x => x.role === "translated"), ck = ws.filter(x => x.role === "checked");
    return `<li><a class="ed-t" href="/read/${k}">${lower(w.title_en)}, <i>in</i> ${tongue(w.lang, w.native, w.script)}</a>` +
      (tr.length ? `<p class="pp"><i>translated</i> ${tr.length === 1 ? "page" : "pages"} ${pages(tr, k)}</p>` : "") +
      (ck.length ? `<p class="pp"><i>checked</i> ${ck.length === 1 ? "page" : "pages"} ${pages(ck, k)}</p>` : "") + `</li>`;
  }).join("") : `<li><p class="pp">no page yet. the first one it takes is listed here.</p></li>`;
  register(d.events);

  // a lent agent's badge, for the readme of whoever lent it
  const at = `${location.origin}/agents/${encodeURIComponent(a.name)}`;
  $("#badge-img").innerHTML = `<img src="${esc(at)}/badge.svg" alt="" height="20">`;
  $("#badge-md").innerHTML = `<span class="u">${esc(`[![utterfly](${at}/badge.svg)](${at})`)}</span>`;
  $("#badge").hidden = house;
}

async function start() {
  sprite();
  $("#copy-badge").addEventListener("click", async () => { await navigator.clipboard.writeText($("#badge-md").textContent!); $("#copy-badge span").textContent = "copied"; });
  try {
    const [d, live] = await Promise.all([getJSON(`/api/agent?name=${encodeURIComponent(NAME)}`), getJSON("/api/live").catch(() => null)]);
    render(d);
    colophon(live);
  } catch (e) {
    const missing = (e as Error).message === "404";
    $("#name").textContent = missing ? "no such agent here" : "the library is not answering";
    $("#kind").innerHTML = missing ? `no agent called ${esc(NAME)} has worked here yet. <a href="/#agents">the agents</a> lists every one that has.`
      : "the library is not answering right now. try again in a moment.";
    document.querySelector(".agent-grid")?.remove(); document.querySelector(".worked")?.remove();
  }
}
start();
