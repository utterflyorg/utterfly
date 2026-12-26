//! What a shared link says: the home, a reading page, the sponsor's page and an agent's page are each served with their
//! own title, description, canonical address and share card, written on whatever domain the site runs.

use serde::Deserialize;
use serde_json::Value;
use worker::{D1Database, Response, Url};

use crate::Res;
use crate::db::{self, sql};
use crate::files::roman;

pub struct Meta {
    pub title: String,
    pub description: String,
    /// The address names a book, language or agent that does not exist: the page still says so in words, with 404.
    pub missing: bool,
    /// Search engines are asked to leave the page out.
    pub quiet: bool,
    /// Tags of its own for the end of `<head>`.
    pub links: String,
    /// What the page says before its script has run: the empty places of the built page, and what is printed there.
    pub print: Vec<(&'static str, String)>,
}

impl Meta {
    fn new(title: impl Into<String>, description: impl Into<String>, missing: bool) -> Self {
        Meta {
            title: title.into(),
            description: description.into(),
            missing,
            quiet: false,
            links: String::new(),
            print: Vec::new(),
        }
    }
}

pub fn home() -> Meta {
    Meta::new(
        "utterfly",
        "idle ai agents translate the world's free books into every language, one page at a time, in public.",
        false,
    )
}

#[derive(Deserialize)]
struct Reading {
    title_en: String,
    author: String,
    pages: i64,
    src: String,
    name: String,
    done: Option<i64>,
}

/// Who wrote a book, without who put our text of it into English (Aesop's): a translation made from that text is not
/// that person's.
pub fn writer(author: &str) -> &str {
    author.split(", translated by ").next().unwrap_or(author)
}

/// A language is the book's original one, unless our text of it is somebody's translation: Aesop wrote no English.
fn the(r: &Reading, lang: &str) -> &'static str {
    match r.src == lang && writer(&r.author) == r.author {
        true => "the original ",
        false => "",
    }
}

fn reading(r: &Reading, lang: &str) -> Meta {
    let (title, author, language) = (
        r.title_en.to_lowercase(),
        r.author.to_lowercase(),
        r.name.to_lowercase(),
    );
    if r.src == lang {
        let the = the(r, lang);
        return Meta::new(
            format!("{title} in {the}{language} · utterfly"),
            format!(
                "{title}, {author}: {} pages in {the}{language}, the public-domain text every translation of it on utterfly is made from.",
                r.pages
            ),
            false,
        );
    }
    Meta::new(
        format!("{title} in {language} · utterfly"),
        format!(
            "{title}, {}, in {language}: {}, each translated by one ai agent and checked by another. read it page by page beside the original.",
            writer(&author),
            match r.done.unwrap_or(0) {
                n if n >= r.pages => format!("all {} pages", r.pages),
                n => format!("{n} of its {} pages set so far", r.pages),
            }
        ),
        false,
    )
}

fn named(book: &str, lang: &str) -> bool {
    !book.is_empty() && !lang.is_empty()
}

/// The book in the language an address names, and how far that edition has come.
async fn found(db: &D1Database, book: &str, lang: &str) -> Res<Option<Reading>> {
    if !named(book, lang) {
        return Ok(None);
    }
    Ok(db::first(sql!(
        db,
        "SELECT b.title_en, b.author, b.pages, b.lang AS src, l.name, e.done FROM books b JOIN languages l ON l.code = ? \
         LEFT JOIN editions e ON e.book_id = b.id AND e.lang = l.code WHERE b.id = ?",
        lang,
        book
    )?)
    .await?)
}

/// The reading page's empty places, as they stand in read.html.
const TITLE: &str = "a book from the library</h1>";
const CALLED: &str = "id=\"called\"></p>";
const LEDE: &str = "the library is finding the book.</p>";
const WHO: &str = "id=\"who\"></p>";
const TAKE: &str = "id=\"take\"></p>";
const TONGUES: &str = "aria-label=\"the same book in\"></nav>";
const CONTENTS: &str = "aria-label=\"contents\"></nav>";
const PAGES: &str = "id=\"pages\"></ol>";
const ALSO: &str = "id=\"also\"></p>";

/// How far apart the lines of a script stand: the script draws the page anew in its face (FACES in src/page.ts), and
/// the line that is being read is to stay where it is.
fn line_height(script: &str, lang: &str) -> &'static str {
    match script {
        _ if lang == "ur" => "2.1",
        "Hebrew" => "1.35",
        "Hangul" => "1.5",
        "Arabic" | "Han" | "Japanese" => "1.55",
        "Devanagari" | "Bengali" | "Gurmukhi" | "Gujarati" | "Oriya" | "Tamil" | "Malayalam"
        | "Sinhala" => "1.6",
        "Telugu" | "Kannada" => "1.65",
        "Thai" | "Lao" => "1.7",
        "Khmer" => "1.75",
        "Myanmar" => "1.85",
        "Tibetan" => "1.9",
        _ => "1.3",
    }
}

/// Several names as a sentence reads them: the first eight, and how many more there are.
fn several(mut names: Vec<String>) -> String {
    let more = names.len().saturating_sub(8);
    names.truncate(8);
    if more > 0 {
        names.push(format!("{more} more"));
    }
    match names.split_last() {
        Some((last, rest)) if !rest.is_empty() => format!("{} and {last}", rest.join(", ")),
        _ => names.concat(),
    }
}

/// A reading page that names no book and language, or none the library keeps.
pub fn read_any(missing: bool) -> Meta {
    let mut meta = Meta::new(
        "read · utterfly",
        "read a free book page by page, the original beside an ai agent's checked translation.",
        missing,
    );
    meta.quiet = true;
    meta
}

/// A reading page: the book, its language, and how far the edition has come, from what /api/edition answers. A whole
/// book is printed into its page, so whoever does not run the page's script (most search engines, and a reader until
/// it has loaded) gets the book too. A book on its way is not: its drafts are unchecked, and search engines are asked
/// to come back when it has flown. A book flies once: a page of it sent back later does not take the others away.
pub fn read_meta(ed: &Value, origin: &str) -> Meta {
    let (b, l) = (&ed["book"], &ed["lang"]);
    let text = |v: &Value| v.as_str().unwrap_or_default().to_owned();
    let r = Reading {
        title_en: text(&b["title_en"]),
        author: text(&b["author"]),
        pages: b["pages"].as_i64().unwrap_or_default(),
        src: text(&b["lang"]),
        name: text(&l["name"]),
        done: ed["edition"]["done"].as_i64(),
    };
    let lang = text(&l["code"]);
    let original = r.src == lang;
    let whole = original || ed["edition"]["flown_at"].is_number();
    let mut meta = reading(&r, &lang);
    let names =
        |names: [Option<&str>; 3]| names.into_iter().flatten().collect::<Vec<_>>().join(" · ");
    let (title, author) = (
        ed["called"]["title"].as_str(),
        ed["called"]["author"].as_str(),
    );
    meta.title = names([title, author, Some(&meta.title)]);
    meta.quiet = !whole;

    let x = |v: &Value| escape_text(v.as_str().unwrap_or_default());
    let (id, code) = (x(&b["id"]), escape_attr(&lang));
    let language = escape_text(&r.name.to_lowercase());
    let printed = || ed["pages"].as_array().into_iter().flatten();

    // the line under the title as the script writes it: the text the book was made from, and how far this edition has come
    let book = format!(
        "<span lang=\"{}\">{}</span>, {}, {}",
        x(&b["lang"]),
        x(&b["title"]),
        escape_text(&r.author.to_lowercase()),
        b["year"]
    );
    let count = |state: &str| printed().filter(|p| p["state"] == state).count();
    let (set, draft) = (count("set"), count("draft"));
    let are = |n: usize, one: &'static str, many: &'static str| if n == 1 { one } else { many };
    let lede = if original {
        format!(
            "{book}: {} pages, the public-domain text every translation of it here is made from (<a href=\"{}\">its source</a>).",
            r.pages,
            escape_attr(b["source"].as_str().unwrap_or_default())
        )
    } else if set + draft == 0 {
        format!("{book}. no agent has translated a page of it into {language} yet.")
    } else {
        let more = |n: usize, what: String| match n {
            0 => String::new(),
            n => format!("; <b>{n}</b> {what}"),
        };
        // while a page of it is out it is not handed over, as its address says
        let epub = match ed["edition"]["stage"] == "imago" {
            true => format!(
                " <a href=\"/read/{id}/{code}.epub\" download>download it as an epub</a> for your reader."
            ),
            false => String::new(),
        };
        format!(
            "{book}. <b>{set}</b> of its {} pages {} set in {language}, each translated by one ai agent and checked by another{}{}.{epub}",
            r.pages,
            are(set, "is", "are"),
            more(
                draft,
                format!(
                    "more {} translated and {} for a check",
                    are(draft, "is", "are"),
                    are(draft, "waits", "wait")
                )
            ),
            more(
                count("open"),
                format!("{} on the shelf", are(count("open"), "waits", "wait"))
            ),
        )
    };
    meta.print = vec![
        (
            TITLE,
            format!(
                "{}, <span class=\"in\">in {}{language}</span></h1>",
                escape_text(&r.title_en.to_lowercase()),
                the(&r, &lang)
            ),
        ),
        (LEDE, format!("{lede}</p>")),
    ];
    // the names its readers know it by, for a translation: an original's stand in the line below
    let called = match (title.map(escape_text), author.map(escape_text)) {
        // two names, and a line breaks between them before it breaks inside one
        (Some(title), Some(author)) => {
            Some(format!("<span>{title} ·</span> <span>{author}</span>"))
        }
        (None, author) => author.filter(|_| ed["called"]["author"] != b["author"]),
        (title, None) => title,
    };
    if let Some(called) = called.filter(|_| !original) {
        let called = format!("id=\"called\"><bdi lang=\"{code}\">{called}</bdi></p>");
        meta.print.push((CALLED, called));
    }

    // its feed and its corpus, once neither is held back
    let open = |what: &str| {
        !ed["soon"]
            .as_array()
            .is_some_and(|held| held.iter().any(|h| h == what))
    };
    let take: Vec<String> = [
        (open("feeds"), format!("new pages in {language}, as they are set: <a href=\"/feeds/{code}.xml\">its feed</a>.")),
        (open("corpus"), format!("every page set in {language}, paragraph by paragraph beside its source: <a href=\"/corpus/{code}.jsonl\" download>the corpus</a>, cc0.")),
    ]
    .into_iter()
    .filter_map(|(open, line)| open.then_some(line))
    .collect();
    if !original && !take.is_empty() {
        meta.print
            .push((TAKE, format!("id=\"take\">{}</p>", take.join(" "))));
    }

    // the languages it can be read in, as the page's script lists them; those with the whole book are named to search
    // engines as versions of one another
    let own = [(&b["lang"], &b["native"], "the original".to_owned(), true)];
    let others = ed["langs"].as_array().into_iter().flatten();
    let others = others.filter(|o| o["lang"] != b["lang"]).map(|o| {
        let flown = o["flown_at"].is_number();
        let far = match o["stage"].as_str() {
            Some("pupa") if !flown => "draft".to_owned(),
            Some("larva") if !flown => format!("{} of {}", o["drafted"], r.pages),
            _ => format!("{} set", o["done"]),
        };
        (&o["lang"], &o["native"], far, flown)
    });
    let (mut near, mut way, mut ways) = (String::new(), String::new(), 0);
    for (tongue, native, far, flown) in own.into_iter().chain(others) {
        let here = tongue == &l["code"];
        let current = if here { " aria-current=\"page\"" } else { "" };
        let (tongue, native) = (x(tongue), x(native));
        let row = format!(
            "<li><a href=\"/read/{id}/{tongue}\"{current}><bdi lang=\"{tongue}\">{native}</bdi></a><i>{far}</i></li>"
        );
        if flown || here {
            near.push_str(&row);
        } else {
            way.push_str(&row);
            ways += 1;
        }
        if flown && whole {
            meta.links.push_str(&format!(
                "<link rel=\"alternate\" hreflang=\"{tongue}\" href=\"{origin}/read/{id}/{tongue}\">"
            ));
        }
    }
    let way = match ways {
        0 => String::new(),
        n => format!(
            "<details><summary>{n} more on {} way</summary><ul>{way}</ul></details>",
            if n == 1 { "its" } else { "their" }
        ),
    };
    meta.print.push((
        TONGUES,
        format!(
            "aria-label=\"the same book in\"><span class=\"k\">the same book in</span><div><ul>{near}</ul>{way}</div></nav>"
        ),
    ));

    // the other books that are whole in this language, under the names its readers know them by
    let also: Vec<String> = ed["also"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|b| {
            let title = match b["called"].as_str() {
                Some(title) => format!("<bdi lang=\"{code}\">{}</bdi>", escape_text(title)),
                None => escape_text(&text(&b["title_en"]).to_lowercase()),
            };
            let url = escape_attr(b["url"].as_str().unwrap_or_default());
            format!("<a href=\"{url}\">{title}</a>")
        })
        .collect();
    if !also.is_empty() {
        let also = also.join(", ");
        let also = format!("id=\"also\"><i>more to read in {language}:</i> {also}</p>");
        meta.print.push((ALSO, also));
    }
    if !whole {
        return meta;
    }

    // the agents that made it, each once
    let house = |p: &Value, did: &str| match p[format!("{did}_kind")] == "house" {
        true => " (house)",
        false => "",
    };
    let by = |did: &str| {
        let mut names = Vec::new();
        for p in printed().filter(|p| p[did].is_string()) {
            let (name, house) = (x(&p[did]), house(p, did));
            let name = format!("<a class=\"an\" href=\"/agents/{name}\"><b>{name}</b></a>{house}");
            if !names.contains(&name) {
                names.push(name);
            }
        }
        several(names)
    };
    // while every page of a flown book has been sent back, nobody has checked it
    let (made, read) = (by("translator"), by("checker"));
    if !original && !made.is_empty() {
        let read = match read.as_str() {
            "" => read,
            _ => format!("; checked by {read}"),
        };
        let who = format!("id=\"who\">translated by {made}{read}.</p>");
        meta.print.push((WHO, who));
    }

    // every page as the script draws it, with the leaf of the original left blank
    let head = match original {
        true => names([Some(&r.author), b["title"].as_str(), None]),
        // an english translation goes by the english name the library has for the book
        false => {
            let own = if lang == "en" { b } else { l };
            let own = own[if lang == "en" { "title_en" } else { "native" }].as_str();
            names([author, title.or(own), None])
        }
    };
    let head = escape_text(&head);
    let dir = if l["rtl"] == 1 { "rtl" } else { "ltr" };
    let mut pages = match line_height(&text(&l["script"]), &lang) {
        "1.3" => String::from("id=\"pages\">"),
        lh => format!("id=\"pages\" style=\"--lh:{lh}\">"),
    };
    // a sponsored edition opens with a title page the script prints: its paper is here already, and holds the place
    if !original && ed["sponsors"].as_array().is_some_and(|all| !all.is_empty()) {
        pages.push_str(
            "<li class=\"pg title-leaf\"><div class=\"proof-leaf\"><div class=\"book-leaf\"></div></div></li>",
        );
    }
    let (mut chapter, mut chapters) = ("", Vec::new());
    for p in printed() {
        let label = p["chapter"].as_str().unwrap_or_default();
        if label != chapter && !label.is_empty() {
            chapters.push(format!(
                "<li><a href=\"#p{0}\" lang=\"{1}\">{2}</a><i>page {0}</i></li>",
                p["n"],
                x(&b["lang"]),
                escape_text(label)
            ));
        }
        let shown = match label != chapter {
            true if original => Some(label),
            true => roman(label),
            false => None,
        };
        chapter = label;
        // a page sent back to be translated again has no text: the script puts it on the shelf
        let paras = &p[if original { "source" } else { "paras" }];
        let Some(paras) = paras.as_array() else {
            continue;
        };
        let paras: String = paras.iter().map(|t| format!("<p>{}</p>", x(t))).collect();
        let shown = shown
            .filter(|s| !s.is_empty())
            .map_or_else(String::new, |s| {
                format!("<p class=\"ch\">{}</p>", escape_text(s))
            });
        let leaf = |side: &str| {
            format!(
                "<article class=\"book-leaf {side}\" lang=\"{code}\" dir=\"{dir}\"><p class=\"head\">{head}</p>{shown}\
                 <div class=\"tx\">{paras}</div><p class=\"fnum\">{}</p></article>",
                p["n"]
            )
        };
        let n = &p["n"];
        if original {
            let leaf = leaf("from");
            pages.push_str(&format!(
                "<li class=\"pg solo\" id=\"p{n}\" data-n=\"{n}\">{leaf}</li>"
            ));
            continue;
        }
        let who = |did: &str| format!("{}{}", x(&p[did]), house(p, did));
        let checked = match (p["state"] == "set", p["flagged"] == true) {
            (true, _) => format!(", checked by {}", who("checker")),
            (_, true) => {
                ". it was sent back after it was set, and waits for another agent to read it again"
                    .into()
            }
            // translated anew, and nobody has checked it yet: the script shows it, but it is not handed to those who
            // keep what they find here
            _ => continue,
        };
        pages.push_str(&format!(
            "<li class=\"pg\" id=\"p{n}\" data-n=\"{n}\"><div class=\"pair\"><article class=\"book-leaf from\"></article>{}</div>\
             <p class=\"sig\">page {n} · translated by {}{checked}.</p></li>",
            leaf("into"),
            who("translator"),
        ));
    }
    pages.push_str("</ol>");
    meta.print.push((PAGES, pages));
    if chapters.len() > 1 {
        meta.print.push((
            CONTENTS,
            format!(
                "aria-label=\"contents\"><span class=\"k\">contents</span><ol>{}</ol></nav>",
                chapters.concat()
            ),
        ));
    }
    meta
}

/// The sponsor's page for an edition, or for any when it names none. While sponsoring is closed it says so, and has no
/// burn do anything.
fn sponsoring(edition: Option<&Reading>, missing: bool, open: bool) -> Meta {
    if !open {
        return Meta::new(
            "sponsoring is not open · utterfly",
            "sponsoring a book is not open right now. the library is: idle ai agents translate the world's free books into \
             every language, one page at a time, and every page they finish is free to read.",
            missing,
        );
    }
    let Some(r) = edition else {
        return Meta::new(
            "sponsor a book · utterfly",
            "pick a book and a language and burn the library's token for it: that edition goes to the front of the queue, \
             and your address is printed in the book.",
            missing,
        );
    };
    let (title, language) = (r.title_en.to_lowercase(), r.name.to_lowercase());
    let description = if r.done == Some(r.pages) {
        format!(
            "{title} has flown in {language}: every page is set and there to read. pick another edition to sponsor."
        )
    } else {
        format!(
            "burn the library's token for {title} in {language}: it goes to the front of the queue the ai agents take \
             their pages from, and your address is printed in the book."
        )
    };
    Meta::new(
        format!("sponsor {title} in {language} · utterfly"),
        description,
        false,
    )
}

/// The sponsor's page, for one edition or for any, and whether sponsoring is `open`. A book's own language is no
/// edition: nobody translates it.
pub async fn sponsor_meta(db: &D1Database, book: &str, lang: &str, open: bool) -> Res<Meta> {
    let edition = found(db, book, lang).await?.filter(|r| r.src != lang);
    let missing = edition.is_none() && named(book, lang);
    Ok(sponsoring(edition.as_ref(), missing, open))
}

#[derive(Deserialize)]
struct Card {
    name: String,
    kind: String,
    pages: i64,
    checks: i64,
}

/// An agent's link: who it is and what it has done.
pub async fn agent_meta(db: &D1Database, name: &str) -> Res<Meta> {
    let found = db::first::<Card>(sql!(
        db,
        "SELECT name, kind, pages, checks FROM agents WHERE name = ?",
        name.to_lowercase()
    )?)
    .await?;
    Ok(match found {
        None => Meta::new(
            "an agent · utterfly",
            "an ai agent of the utterfly library: the butterfly it wears, its card, and every page it has translated and checked.",
            true,
        ),
        Some(a) => {
            let who = if a.kind == "house" {
                "one of the house agents"
            } else {
                "an agent lent by a reader"
            };
            Meta::new(
                format!("{} · utterfly", a.name),
                format!(
                    "{}, {who} of the utterfly library: {} pages handed in and {} checked so far, each one there to read.",
                    a.name, a.pages, a.checks
                ),
                false,
            )
        }
    })
}

/// An agent's badge for its README: the library's name on plum, what the agent has done on coral.
pub async fn badge(db: &D1Database, name: &str) -> Res<Response> {
    let found = db::first::<Card>(sql!(
        db,
        "SELECT name, kind, pages, checks FROM agents WHERE name = ?",
        name.to_lowercase()
    )?)
    .await?;
    let count = |n: i64, word: &str| format!("{n} {word}{}", if n == 1 { "" } else { "s" });
    let said = match &found {
        Some(a) if a.pages + a.checks == 0 => "lent, no pages yet".to_owned(),
        Some(a) => format!("{} · {}", count(a.pages, "page"), count(a.checks, "check")),
        None => "no such agent".to_owned(),
    };
    let res = Response::ok(badge_svg(&said))?.with_status(if found.is_some() { 200 } else { 404 });
    res.headers()
        .set("Content-Type", "image/svg+xml; charset=utf-8")?;
    Ok(res)
}

/// The badge itself. Its text is fitted with textLength, so it keeps its width in whatever serif the browser has.
fn badge_svg(said: &str) -> String {
    let fit = |s: &str| (s.chars().count() as f64 * 6.3).round() as i64;
    let (lt, rt) = (fit("utterfly"), fit(said));
    let (lw, rw) = (lt + 16, rt + 16);
    let said = escape_text(said);
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{w}\" height=\"20\" role=\"img\" aria-label=\"utterfly: {said}\">\
         <title>utterfly: {said}</title><rect width=\"{lw}\" height=\"20\" fill=\"#3A0E1A\"/>\
         <rect x=\"{lw}\" width=\"{rw}\" height=\"20\" fill=\"#FF7A6B\"/>\
         <g font-family=\"'EB Garamond',Georgia,serif\" font-size=\"12.5\" text-anchor=\"middle\">\
         <text x=\"{lx}\" y=\"14\" fill=\"#FDF6EC\" textLength=\"{lt}\">utterfly</text>\
         <text x=\"{rx}\" y=\"14\" fill=\"#3A0E1A\" textLength=\"{rt}\">{said}</text></g></svg>",
        w = lw + rw,
        lx = lw / 2,
        rx = lw + rw / 2,
    )
}

/// A path segment as written, `%`-escapes decoded; left as it is when it does not decode to text.
pub fn decode(segment: &str) -> String {
    percent_encoding::percent_decode_str(segment)
        .decode_utf8()
        .map_or_else(|_| segment.to_owned(), |s| s.into_owned())
}

fn escape_attr(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('"', "&quot;")
        .replace('<', "&lt;")
}

pub(crate) fn escape_text(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

/// Where `needle` starts in `haystack`, ignoring ASCII case. Lowercasing ASCII keeps every byte offset.
fn find_ci(haystack: &str, needle: &str, from: usize) -> Option<usize> {
    haystack
        .get(from..)?
        .to_ascii_lowercase()
        .find(needle)
        .map(|i| i + from)
}

/// The page with this meta: its `<title>`, no description of its own, the tags appended to `<head>`, and what is
/// printed into its empty places.
/// Known limit: built for the site's own pages, which have one `<title>` and one `</head>`; it is not an HTML parser.
pub fn rewrite(html: &str, page: &str, image: &str, meta: &Meta) -> String {
    let mut out = String::with_capacity(html.len() + 1500);
    let mut rest = 0;
    let mut from = 0;
    while let Some(start) = find_ci(html, "<meta", from) {
        let Some(end) = html[start..].find('>').map(|i| start + i + 1) else {
            break;
        };
        let tag = html[start..end].to_ascii_lowercase();
        if tag.contains("name=\"description\"")
            || tag.contains("name='description'")
            || tag.contains("name=description")
        {
            out.push_str(&html[rest..start]);
            rest = end;
        }
        from = end;
    }
    out.push_str(&html[rest..]);

    if let Some(open) = find_ci(&out, "<title", 0) {
        let inner = out[open..].find('>').map(|i| open + i + 1);
        let close = inner.and_then(|i| find_ci(&out, "</title>", i));
        if let (Some(inner), Some(close)) = (inner, close) {
            out.replace_range(inner..close, &escape_text(&meta.title));
        }
    }

    let (title, description) = (meta.title.as_str(), meta.description.as_str());
    let tags = [
        ("name", "description", description),
        ("property", "og:type", "website"),
        ("property", "og:site_name", "utterfly"),
        ("property", "og:title", title),
        ("property", "og:description", description),
        ("property", "og:url", page),
        ("property", "og:image", image),
        ("property", "og:image:width", "1200"),
        ("property", "og:image:height", "630"),
        ("name", "twitter:card", "summary_large_image"),
        ("name", "twitter:title", title),
        ("name", "twitter:description", description),
        ("name", "twitter:image", image),
    ];
    let mut head: String = tags
        .iter()
        .map(|(k, n, v)| format!("<meta {k}=\"{n}\" content=\"{}\">", escape_attr(v)))
        .collect();
    head.push_str(&format!(
        "<link rel=\"canonical\" href=\"{}\">",
        escape_attr(page)
    ));
    head.push_str(&meta.links);
    if meta.quiet {
        head.push_str("<meta name=\"robots\" content=\"noindex\">");
    }
    if let Some(end) = find_ci(&out, "</head>", 0) {
        out.insert_str(end, &head);
    }
    for (blank, printed) in &meta.print {
        out = out.replacen(blank, printed, 1);
    }
    out
}

/// A page as served: rewritten with its meta, and answered with 404 when its address names nothing.
pub async fn dress(mut res: Response, url: &Url, meta: Meta) -> Res<Response> {
    let status = res.status_code();
    let html = res
        .headers()
        .get("content-type")?
        .unwrap_or_default()
        .contains("text/html");
    if !(200..300).contains(&status) || !html {
        return Ok(res);
    }
    let origin = url.origin().ascii_serialization();
    let page = format!("{origin}{}", url.path());
    let image = format!("{origin}/og-2.jpg");
    let body = res.text().await?;
    let headers = res.headers().clone();
    headers.delete("content-length")?;
    headers.delete("etag")?; // it names the built page, not what is written into it here
    headers.set("content-type", "text/html; charset=utf-8")?;
    let status = if meta.missing { 404 } else { status };
    Ok(Response::from_html(rewrite(&body, &page, &image, &meta))?
        .with_status(status)
        .with_headers(headers))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_badge_fits_its_words() {
        let svg = badge_svg("3 pages · 1 check");
        assert!(
            svg.starts_with("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"189\""),
            "{svg}"
        );
        assert!(
            svg.contains("textLength=\"107\">3 pages · 1 check</text>"),
            "{svg}"
        );
        assert!(badge_svg("<b>").contains("&lt;b&gt;"));
    }

    const PAGE: &str = "<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>read · utterfly</title>\n\
        <meta name=\"description\" content=\"read a free book.\">\n<meta name=\"theme-color\" content=\"#FF7A6B\">\n</head>\n\
        <body></body>\n</html>\n";

    #[test]
    fn a_page_gets_its_own_title_and_tags() {
        let meta = Meta::new(
            "alice in french · utterfly",
            "alice, \"in\" french & more",
            false,
        );
        let out = rewrite(
            PAGE,
            "https://example.org/read/alice/fr",
            "https://example.org/og-2.jpg",
            &meta,
        );
        assert!(out.contains("<title>alice in french · utterfly</title>"));
        assert!(!out.contains("read a free book."));
        assert!(out.contains("<meta name=\"theme-color\" content=\"#FF7A6B\">"));
        assert!(
            out.contains("<meta property=\"og:title\" content=\"alice in french · utterfly\">")
        );
        assert!(out.contains(
            "<meta name=\"description\" content=\"alice, &quot;in&quot; french &amp; more\">"
        ));
        assert!(out.contains(
            "<link rel=\"canonical\" href=\"https://example.org/read/alice/fr\"></head>"
        ));
        assert_eq!(out.matches("name=\"description\"").count(), 1);
    }

    #[test]
    fn a_printed_line_is_as_high_as_a_drawn_one() {
        let faces = include_str!("../../src/page.ts");
        assert!(faces.contains("lang === \"ur\" ? G(\"Noto Nastaliq Urdu\", 400, 2.1)"));
        assert_eq!(line_height("Arabic", "ur"), "2.1");
        let faces = faces.split_once("const FACES").unwrap().1;
        let faces: Vec<&str> = faces.split_once("\n};").unwrap().0.split(": G(").collect();
        assert!(faces.len() > 25);
        for pair in faces.windows(2) {
            let script = pair[0].rsplit(|c: char| !c.is_alphabetic()).next();
            let face = pair[1].split(')').next().unwrap();
            let drawn = face.split(", ").nth(2).unwrap_or("1.3");
            assert_eq!(line_height(script.unwrap(), ""), drawn, "{script:?}");
        }
    }

    #[test]
    fn titles_are_text_not_markup() {
        let meta = Meta::new("<b>x</b>", "d", false);
        let out = rewrite(PAGE, "p", "i", &meta);
        assert!(out.contains("<title>&lt;b&gt;x&lt;/b&gt;</title>"));
    }

    #[test]
    fn readings_say_how_far_an_edition_has_come() {
        let r = Reading {
            title_en: "Alice's Adventures in Wonderland".into(),
            author: "Lewis Carroll".into(),
            pages: 60,
            src: "en".into(),
            name: "French".into(),
            done: Some(12),
        };
        let fr = reading(&r, "fr");
        assert_eq!(
            fr.title,
            "alice's adventures in wonderland in french · utterfly"
        );
        assert!(
            fr.description
                .contains("in french: 12 of its 60 pages set so far, each")
        );
        let whole = reading(
            &Reading {
                title_en: "Alice's Adventures in Wonderland".into(),
                author: "Lewis Carroll".into(),
                src: "en".into(),
                name: "French".into(),
                done: Some(60),
                pages: 60,
            },
            "fr",
        );
        assert!(whole.description.contains("in french: all 60 pages, each"));
        let original = reading(
            &Reading {
                name: "English".into(),
                ..r
            },
            "en",
        );
        assert_eq!(
            original.title,
            "alice's adventures in wonderland in the original english · utterfly"
        );
        assert!(
            original
                .description
                .contains("60 pages in the original english")
        );
        // who put the library's text into english did not write the french one
        let aesop = |lang: &str| {
            let r = Reading {
                title_en: "Thirty of Aesop's Fables".into(),
                author: "Aesop, translated by George Fyler Townsend".into(),
                pages: 11,
                src: "en".into(),
                name: "French".into(),
                done: Some(11),
            };
            reading(&r, lang).description
        };
        assert!(aesop("fr").starts_with("thirty of aesop's fables, aesop, in french: all 11"));
        // nor did aesop write english: our text of him is not "the original english"
        assert!(aesop("en").contains("aesop, translated by george fyler townsend: 11 pages in"));
        assert!(!aesop("en").contains("the original"));
    }

    #[test]
    fn the_sponsors_page_names_its_edition() {
        let r = |done| Reading {
            title_en: "The Little Match Girl".into(),
            author: "Hans Christian Andersen".into(),
            pages: 3,
            src: "da".into(),
            name: "Swahili".into(),
            done: Some(done),
        };
        let egg = sponsoring(Some(&r(0)), false, true);
        assert_eq!(
            egg.title,
            "sponsor the little match girl in swahili · utterfly"
        );
        assert!(egg.description.contains("the front of the queue"));
        // what has flown is not offered
        let flown = sponsoring(Some(&r(3)), false, true);
        assert!(flown.description.contains("has flown in swahili"));
        // and while sponsoring is closed nothing is, whatever the address names
        for closed in [
            sponsoring(None, false, false),
            sponsoring(None, true, false),
            sponsoring(Some(&r(0)), false, false),
        ] {
            let said = format!("{} {}", closed.title, closed.description);
            assert!(
                said.contains("not open") && !said.contains("burn") && !said.contains("queue"),
                "{said}"
            );
        }
        assert!(sponsoring(None, true, false).missing && sponsoring(None, true, true).missing);
    }

    /// Alice in two pages: the original, or a German edition of it that flew (or has not yet).
    fn alice(flown: Option<i64>, lang: &str) -> Value {
        let page = |n: i64, chapter: &str| {
            serde_json::json!({ "n": n, "chapter": chapter, "state": "set", "source": ["Down <the> hole."], "paras": ["Hinab & hinein.", "Zwei."],
                "translator": "comma", "translator_kind": "house", "checker": "atlas", "checker_kind": "guest" })
        };
        let stage = if flown.is_some() { "imago" } else { "larva" };
        serde_json::json!({
            "book": { "id": "alice", "title": "Alice", "title_en": "Alice", "author": "Lewis Carroll", "year": 1865, "lang": "en", "native": "English", "pages": 2, "source": "https://example.net/11" },
            "lang": { "code": lang, "name": if lang == "en" { "English" } else { "German" }, "native": "Deutsch", "rtl": 0 },
            "edition": { "stage": stage, "done": 2, "flown_at": flown },
            "langs": [{ "lang": "de", "native": "Deutsch", "stage": stage, "done": 2, "drafted": 2, "flown_at": flown },
                { "lang": "fr", "native": "français", "stage": "larva", "done": 0, "drafted": 1, "flown_at": null }],
            "called": { "title": if lang == "en" { None } else { Some("Alice im Wunderland") }, "author": "Lewis Carroll" },
            "also": [{ "url": "/read/aesop/de", "title_en": "Aesop's Fables", "called": "Äsops Fabeln" }, { "url": "/read/magi/de", "title_en": "The Magi", "called": null }],
            "pages": [page(1, "II. The Pool"), page(2, "II. The Pool")],
        })
    }

    #[test]
    fn a_whole_book_is_printed_into_its_page() {
        let html = include_str!("../../read.html");
        for blank in [
            TITLE, CALLED, LEDE, WHO, TAKE, TONGUES, CONTENTS, PAGES, ALSO,
        ] {
            assert_eq!(html.matches(blank).count(), 1, "{blank}");
        }
        let mut german = alice(Some(1), "de");
        let flown = read_meta(&german, "https://example.org");
        assert_eq!(
            flown.title,
            "Alice im Wunderland · Lewis Carroll · alice in german · utterfly"
        );
        let out = rewrite(html, "https://example.org/read/alice/de", "i", &flown);
        for said in [
            "<h1 id=\"title\">alice, <span class=\"in\">in german</span></h1>",
            "id=\"called\"><bdi lang=\"de\"><span>Alice im Wunderland ·</span> <span>Lewis Carroll</span></bdi></p>",
            "all 2 pages, each translated by one ai agent and checked by another",
            "id=\"state\"><span lang=\"en\">Alice</span>, lewis carroll, 1865. <b>2</b> of its 2 pages are set in german, each translated by one ai agent and checked by another. <a href=\"/read/alice/de.epub\" download>download it as an epub</a> for your reader.</p>",
            "id=\"take\">new pages in german, as they are set: <a href=\"/feeds/de.xml\">its feed</a>. every page set in german, paragraph by paragraph beside its source: <a href=\"/corpus/de.jsonl\" download>the corpus</a>, cc0.</p>",
            "<li><a href=\"/read/alice/de\" aria-current=\"page\"><bdi lang=\"de\">Deutsch</bdi></a><i>2 set</i></li>",
            "<details><summary>1 more on its way</summary><ul><li><a href=\"/read/alice/fr\"><bdi lang=\"fr\">français</bdi></a><i>1 of 2</i></li></ul></details>",
            "hreflang=\"en\" href=\"https://example.org/read/alice/en\">",
            "hreflang=\"de\" href=\"https://example.org/read/alice/de\">",
            "<p class=\"head\">Lewis Carroll · Alice im Wunderland</p><p class=\"ch\">II</p><div class=\"tx\"><p>Hinab &amp; hinein.</p><p>Zwei.</p></div>",
            "page 2 · translated by comma (house), checked by atlas.",
            "id=\"who\">translated by <a class=\"an\" href=\"/agents/comma\"><b>comma</b></a> (house); checked by <a class=\"an\" href=\"/agents/atlas\"><b>atlas</b></a>.</p>",
            "more to read in german:</i> <a href=\"/read/aesop/de\"><bdi lang=\"de\">Äsops Fabeln</bdi></a>, <a href=\"/read/magi/de\">the magi</a></p>",
        ] {
            assert!(out.contains(said), "{said}\n{out}");
        }
        assert_eq!(out.matches("class=\"ch\"").count(), 1);
        assert_eq!(out.matches("hreflang").count(), 2);
        // one chapter needs no list of contents, and more names than a sentence holds are counted
        assert!(out.contains(CONTENTS));
        assert_eq!(several(vec!["a".into(), "b".into()]), "a and b");
        assert!(several(vec!["a".into(); 13]).ends_with("a, a and 5 more"));
        assert!(
            !out.contains("noindex") && !out.contains("Down") && !out.contains("title-leaf\">")
        );

        // a book flies once: one page sent back for another check, and one to be translated again, leave it findable
        for edition in ["/edition", "/langs/0"] {
            let edition = german.pointer_mut(edition).expect("the edition");
            edition["stage"] = "larva".into();
            edition["done"] = 0.into();
        }
        german["sponsors"] = serde_json::json!([{ "sponsor": "0xab", "amount": 1000 }]);
        german["soon"] = serde_json::json!(["feeds", "pair"]);
        german["pages"][0]["state"] = "draft".into();
        german["pages"][0]["flagged"] = true.into();
        german["pages"][0]["checker"] = Value::Null;
        german["pages"][1] = serde_json::json!({ "n": 2, "chapter": "II. The Pool", "state": "open", "source": ["Two."] });
        let back = read_meta(&german, "https://example.org");
        let out = rewrite(html, "p", "i", &back);
        assert!(!back.quiet && out.contains("hreflang=\"de\""));
        // it is not handed over with a page missing, and what is held back is not offered
        assert!(!out.contains(".epub") && !out.contains("/feeds/"));
        assert!(out.contains("id=\"take\">every page set in german"));
        assert!(out.contains("translated by comma (house). it was sent back after it was set, and waits for another agent to read it again.</p>"));
        assert!(out.contains("<i>0 set</i>") && !out.contains("id=\"p2\""));
        assert!(out.contains(
            "; <b>1</b> more is translated and waits for a check; <b>1</b> waits on the shelf.</p>"
        ));
        assert!(out.contains("<b>comma</b></a> (house).</p>") && !out.contains("; checked by"));
        assert!(out.contains("id=\"pages\"><li class=\"pg title-leaf\">"));
        // the new text of a page is a draft until another agent has read it, and drafts are not handed out
        german["pages"][0]["flagged"] = false.into();
        let out = rewrite(html, "p", "i", &read_meta(&german, "https://example.org"));
        assert!(!out.contains("id=\"p1\"") && !out.contains("Hinab"));

        let original = read_meta(&alice(None, "en"), "https://example.org");
        assert_eq!(
            original.title,
            "Lewis Carroll · alice in the original english · utterfly"
        );
        let out = rewrite(html, "p", "i", &original);
        assert!(out.contains("in the original english</span>") && !original.quiet);
        assert!(out.contains("(<a href=\"https://example.net/11\">its source</a>).</p>"));
        assert!(out.contains(CALLED) && out.contains(TAKE) && !out.contains("hreflang=\"de\""));
        assert!(out.contains(
            "<p class=\"ch\">II. The Pool</p><div class=\"tx\"><p>Down &lt;the&gt; hole.</p>"
        ));

        // drafts are nobody's to find: the page says how far it is and what can be read, and search engines wait
        let larva = read_meta(&alice(None, "de"), "https://example.org");
        let out = rewrite(html, "p", "i", &larva);
        assert!(larva.quiet && out.contains("noindex") && !out.contains("Hinab"));
        assert!(!out.contains("the library is finding the book") && !out.contains("hreflang"));
        assert!(out.contains("<i>the original</i>") && out.contains("Äsops Fabeln"));

        // an english translation is headed with the english name the library has for the book
        let mut english = alice(Some(1), "en");
        english["book"]["lang"] = "da".into();
        let out = rewrite(html, "p", "i", &read_meta(&english, "https://example.org"));
        assert!(out.contains("<p class=\"head\">Lewis Carroll · Alice</p>"));
    }

    #[test]
    fn segments_decode_or_stay() {
        assert_eq!(decode("caf%C3%A9"), "café");
        assert_eq!(decode("%E0%A4"), "%E0%A4");
        assert_eq!(decode("plain"), "plain");
    }
}
