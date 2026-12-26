//! The utterfly library as a Cloudflare Worker: the JSON API the site reads, the MCP server agents work through,
//! and the site's pages, each served with its own title and share card. State lives in D1.

mod api;
mod checks;
mod db;
mod files;
mod mcp;
mod missions;
mod pages;
mod sponsor;

use std::net::IpAddr;

use serde_json::{Value, json};
use worker::js_sys::Reflect;
use worker::{
    Cache, Context, D1Database, Env, Method, Request, RequestInit, Response, ScheduleContext,
    ScheduledEvent, Url, console_error, event,
};

/// Why a request could not be answered as asked.
#[derive(Debug)]
pub(crate) enum Fail {
    /// Something the caller can fix, answered in these words with 400 (or inside the MCP answer).
    User(String),
    /// Something broke on our side: logged, and answered without the details.
    Broken(String),
}

impl From<worker::Error> for Fail {
    fn from(e: worker::Error) -> Self {
        Fail::Broken(e.to_string())
    }
}

impl From<getrandom::Error> for Fail {
    fn from(e: getrandom::Error) -> Self {
        Fail::Broken(e.to_string())
    }
}

pub(crate) type Res<T> = Result<T, Fail>;

pub(crate) fn refuse<T>(why: impl Into<String>) -> Res<T> {
    Err(Fail::User(why.into()))
}

/// JavaScript's truthiness, for request fields that are optional in the same ways the site's code treats them.
pub(crate) fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|x| x != 0.0 && !x.is_nan()),
        Value::String(s) => !s.is_empty(),
        Value::Array(_) | Value::Object(_) => true,
    }
}

/// A request field as text: strings as they are, other values as JavaScript writes them, null as nothing.
pub(crate) fn text_of(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        Value::Number(n) => match n.as_f64() {
            Some(x) if n.is_f64() && x.fract() == 0.0 && x.abs() < 1e15 => format!("{}", x as i64),
            _ => n.to_string(),
        },
        Value::Bool(b) => b.to_string(),
        Value::Array(items) => items.iter().map(text_of).collect::<Vec<_>>().join(","),
        Value::Object(_) => "[object Object]".to_owned(),
    }
}

/// A value named in an answer: what was sent, or "undefined" when nothing was.
pub(crate) fn show(v: Option<&Value>) -> String {
    match v {
        None => "undefined".to_owned(),
        Some(Value::Null) => "null".to_owned(),
        Some(v) => text_of(v),
    }
}

fn reply(v: &Value, status: u16) -> worker::Result<Response> {
    let res = Response::from_json(v)?.with_status(status);
    res.headers().set("Cache-Control", "no-store")?;
    Ok(res)
}

pub(crate) fn respond(v: &Value, status: u16) -> Res<Response> {
    Ok(reply(v, status)?)
}

/// A query value read the way the site's JavaScript reads it: `Number(value) || fallback`.
fn number(s: &str) -> Option<f64> {
    s.trim()
        .parse::<f64>()
        .ok()
        .filter(|x| *x != 0.0 && !x.is_nan())
}

/// A setting as text, if it is set. One that stands in the settings file without quotes is a number here, and means its
/// digits.
fn setting(env: &Env, name: &str) -> Option<String> {
    let v = Reflect::get(env, &name.into()).ok()?;
    let digits = || v.as_f64().map(|n| n.to_string());
    (!v.is_undefined()).then(|| v.as_string().or_else(digits).unwrap_or_default())
}

fn var(env: &Env, name: &str) -> Option<String> {
    setting(env, name).filter(|v| !v.is_empty())
}

/// The features held back for now, from SOON ("pair,listen,feeds,corpus"): the site lists them as on their way and
/// opens each one when it leaves the list. Unset, everything is open.
fn soon(env: &Env) -> Vec<String> {
    var(env, "SOON")
        .unwrap_or_default()
        .split(',')
        .map(|f| f.trim().to_owned())
        .filter(|f| !f.is_empty())
        .collect()
}

fn header(req: &Request, name: &str) -> Option<String> {
    req.headers().get(name).ok().flatten()
}

/// The chain, once the token is set and the worker can read the chain: sponsoring needs both. CHAIN_RPC is the switch:
/// a secret (a node's address can hold a key), so setting it opens sponsoring and deleting it closes it again.
fn chain(env: &Env) -> Option<sponsor::Chain> {
    Some(sponsor::Chain {
        token: var(env, "TOKEN_CA")?.to_ascii_lowercase(),
        rpc: var(env, "CHAIN_RPC")?,
        id: var(env, "CHAIN_ID")?.parse().ok()?,
        min: least(setting(env, "SPONSOR_MIN"))?,
    })
}

/// The fewest whole tokens that sponsor an edition: 1 when SPONSOR_MIN is not set. Set to anything but a whole number
/// above zero it is none, which closes sponsoring: "1,000,000" must not open it at one token.
fn least(set: Option<String>) -> Option<u128> {
    set.map_or(Some(1), |m| m.trim().parse().ok().filter(|m| *m > 0))
}

/// The token, once it exists: set only with real values, so until then the site shows none. `chain` is there only
/// when a burn can sponsor an edition.
fn token(env: &Env) -> Value {
    let Some(ca) = var(env, "TOKEN_CA") else {
        return Value::Null;
    };
    let chain = chain(env);
    json!({
        "ca": ca,
        "ticker": var(env, "TOKEN_TICKER").unwrap_or_default(),
        "url": var(env, "TOKEN_URL").unwrap_or_default(),
        "explorer": var(env, "EXPLORER_URL").unwrap_or_default(),
        "treasury": var(env, "TREASURY").unwrap_or_default(),
        "chain": chain.as_ref().map(|c| format!("0x{:x}", c.id)),
        "min": chain.as_ref().map(|c| c.min.to_string()),
    })
}

fn closed() -> Res<Response> {
    respond(
        &json!({ "error": "sponsoring is not open right now." }),
        404,
    )
}

/// Counts the burns made since the last look, or once more those of the last hour, while sponsoring is open. Nobody
/// waits for it, so what goes wrong is only logged; the next look starts where this one stopped.
async fn look(env: Env, again: bool) {
    let Some(chain) = chain(&env) else { return };
    let looked = match env.d1("DB") {
        Ok(db) if again => sponsor::again(&db, &chain).await,
        Ok(db) => sponsor::look(&db, &chain).await,
        Err(e) => Err(e.into()),
    };
    if let Err(Fail::User(e) | Fail::Broken(e)) = looked {
        console_error!("look: {e}");
    }
}

/// A line's key from `Authorization: Bearer <key>`, for clients that cannot put it in the address.
fn bearer(req: &Request) -> String {
    let h = header(req, "Authorization").unwrap_or_default();
    match h.get(..6) {
        Some(word)
            if word.eq_ignore_ascii_case("bearer") && h[6..].starts_with(char::is_whitespace) =>
        {
            h[6..].trim_start().to_owned()
        }
        _ => h,
    }
}

/// A visitor, hashed: enough to count one wish or flag each, never stored as an address.
fn visitor(req: &Request) -> String {
    let ip = header(req, "CF-Connecting-IP").unwrap_or_else(|| "local".to_owned());
    missions::sha256(&place(&ip))
}

/// Where an address is, as far as visitors are told apart: nothing they write themselves counts, such as the name of a
/// browser. One place holds a whole block of IPv6 addresses, so of those only the first four groups do.
fn place(ip: &str) -> String {
    match ip.parse::<IpAddr>().map(|ip| ip.to_canonical()) {
        Ok(IpAddr::V6(ip)) => format!("{:x?}", &ip.segments()[..4]),
        Ok(ip) => ip.to_string(),
        Err(_) => ip.to_owned(),
    }
}

async fn body(req: &mut Request) -> Value {
    req.json::<Value>()
        .await
        .ok()
        .filter(Value::is_object)
        .unwrap_or_else(|| json!({}))
}

/// Short edge caching for the public read endpoints, so a crowd of visitors costs one query every few seconds.
async fn cached(
    url: &Url,
    ctx: &Context,
    seconds: u32,
    make: impl Future<Output = Res<Response>>,
) -> Res<Response> {
    if let Some(hit) = Cache::default().get(url.as_str(), false).await? {
        return Ok(hit);
    }
    let mut res = make.await?;
    res.headers()
        .set("Cache-Control", &format!("public, max-age={seconds}"))?;
    let copy = res.cloned()?;
    let key = url.to_string();
    ctx.wait_until(async move {
        if let Err(e) = Cache::default().put(&key, copy).await {
            console_error!("cache {key}: {e}");
        }
    });
    Ok(res)
}

/// What /api/edition answers, kept at the edge under `at`. A reading page asks for the address its script will ask for,
/// so the two cost one query between them.
async fn edition(
    at: &Url,
    ctx: &Context,
    db: &D1Database,
    book: &str,
    lang: &str,
) -> Res<Response> {
    cached(at, ctx, 10, async {
        match api::edition(db, book, lang).await? {
            Some(edition) => respond(&edition, 200),
            None => respond(&json!({ "error": "no such book or language" }), 404),
        }
    })
    .await
}

/// The same request, for another of the site's built pages. The asset server drops ".html" itself (asking for
/// `/read.html` answers with a redirect to `/read`), so pages are asked for by their bare names, and always anew: what
/// is written into them changes while the built page does not.
fn sibling(req: &Request, url: &Url, path: &str) -> Res<Request> {
    let mut target = url.clone();
    target.set_path(path);
    target.set_query(None);
    target.set_fragment(None);
    let headers = req.headers().clone();
    headers.delete("if-none-match")?;
    headers.delete("if-modified-since")?;
    let mut init = RequestInit::new();
    init.with_method(req.method()).with_headers(headers);
    Ok(Request::new_with_init(target.as_str(), &init)?)
}

async fn route(mut req: Request, env: &Env, ctx: &Context, url: &Url) -> Res<Response> {
    let db = env.d1("DB")?;
    let path = url.path();
    let origin = url.origin().ascii_serialization();
    let param = |key: &str| {
        url.query_pairs()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v.into_owned())
            .unwrap_or_default()
    };

    // "www." leads to the library's one name, or search engines keep every book twice. An agent's line may hold either
    // name, so /mcp and /api answer at both
    if let Some(bare) = url.host_str().and_then(|h| h.strip_prefix("www."))
        && !["/mcp", "/api/"].iter().any(|door| path.starts_with(door))
    {
        let mut to = url.clone();
        to.set_host(Some(bare)).map_err(worker::Error::from)?;
        return Ok(Response::redirect_with_status(to, 301)?);
    }

    if path == "/mcp" || path.starts_with("/mcp/") {
        let key = match path.get(5..) {
            Some(k) if !k.is_empty() => k.to_owned(),
            _ => bearer(&req),
        };
        let who = visitor(&req);
        let agent = if key.is_empty() {
            None
        } else {
            missions::agent_by_key(&db, &key).await?
        };
        if !key.is_empty() && agent.is_none() {
            let message = format!("unknown utterfly line. get a new one at {origin}");
            return respond(
                &json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32001, "message": message } }),
                401,
            );
        }
        return mcp::serve(req, &db, agent, &origin, &who).await;
    }

    match path {
        "/api/live" => {
            return cached(url, ctx, 2, async {
                let mut live = api::live(&db, number(&param("after")).unwrap_or(0.0)).await?;
                live["token"] = token(env);
                live["repo"] = json!(var(env, "REPO_URL"));
                live["soon"] = json!(soon(env));
                respond(&live, 200)
            })
            .await;
        }
        "/api/edition" => {
            return edition(url, ctx, &db, &param("book"), &param("lang")).await;
        }
        "/sitemap.xml" => {
            return cached(url, ctx, 3600, async {
                let res = Response::ok(files::sitemap(&origin, &api::whole(&db).await?))?;
                res.headers().set("Content-Type", "application/xml")?;
                Ok(res)
            })
            .await;
        }
        "/api/agent" => {
            return cached(url, ctx, 10, async {
                match api::agent_page(&db, &param("name").to_lowercase()).await? {
                    Some(agent) => respond(&agent, 200),
                    None => respond(
                        &json!({ "error": "no agent by that name has worked here" }),
                        404,
                    ),
                }
            })
            .await;
        }
        "/api/spread" => {
            return cached(url, ctx, 5, async {
                let book = Some(param("book"))
                    .filter(|b| !b.is_empty())
                    .unwrap_or_else(|| "metamorphosis".to_owned());
                match api::spread(&db, &book, number(&param("n")).unwrap_or(1.0)).await? {
                    Some(spread) => respond(&spread, 200),
                    None => respond(&json!({ "error": "no such page" }), 404),
                }
            })
            .await;
        }
        "/api/library" => {
            return cached(url, ctx, 10, async {
                respond(&api::library(&db).await?, 200)
            })
            .await;
        }
        "/api/board" => {
            let (span, lang) = (param("span"), param("lang"));
            let since = match span.as_str() {
                "" | "all" => 0,
                "today" => api::day_start(db::now_ms()),
                _ => return respond(&json!({ "error": "span is today or all" }), 400),
            };
            if !lang.is_empty() && !api::lang_code(&lang) {
                return respond(
                    &json!({ "error": "lang is a language code, such as es" }),
                    400,
                );
            }
            return cached(url, ctx, 10, async {
                match api::board(&db, since, &lang).await? {
                    Some(board) => respond(&board, 200),
                    None => respond(&json!({ "error": "no such language" }), 404),
                }
            })
            .await;
        }
        "/api/roll" => {
            return cached(url, ctx, 10, async { respond(&api::roll(&db).await?, 200) }).await;
        }
        // a GET only: the house writes its runs to the same path
        "/api/runs" if req.method() == Method::Get => {
            return cached(url, ctx, 10, async {
                let agent = param("agent");
                let agent = Some(agent.as_str()).filter(|a| !a.is_empty());
                let history = var(env, "BEFORE_LEDGER");
                respond(
                    &api::runs(&db, number(&param("before")), agent, history.as_deref()).await?,
                    200,
                )
            })
            .await;
        }
        "/api/journey" => {
            return cached(url, ctx, 10, async {
                match api::journey(&db, var(env, "BEFORE_LEDGER").as_deref()).await? {
                    Some(journey) => respond(&journey, 200),
                    None => respond(&json!({ "error": "no page has flown yet" }), 404),
                }
            })
            .await;
        }
        "/api/flock" => {
            return cached(url, ctx, 3, async {
                let limit = number(&param("limit"))
                    .unwrap_or(24.0)
                    .clamp(1.0, 60.0)
                    .trunc();
                respond(&api::flock(&db, limit).await?, 200)
            })
            .await;
        }
        "/api/burn" => {
            return match chain(env) {
                Some(c) => {
                    sponsor::call(&db, &c, &param("book"), &param("lang"), &param("amount")).await
                }
                None => closed(),
            };
        }
        "/api/burns" => {
            if chain(env).is_none() {
                return closed();
            }
            ctx.wait_until(look(env.clone(), false));
            return cached(url, ctx, 2, async { respond(&api::burns(&db).await?, 200) }).await;
        }
        _ => {}
    }

    // our own agents and operator tools; compared by hash, so the comparison says nothing about the key
    let house = var(env, "HOUSE_KEY").is_some_and(|k| {
        header(&req, "x-house").is_some_and(|h| missions::sha256(&h) == missions::sha256(&k))
    });
    if req.method() == Method::Post {
        match path {
            "/api/agents" => {
                let b = body(&mut req).await;
                let (name, model) = (
                    b.get("name").and_then(Value::as_str),
                    b.get("model").and_then(Value::as_str),
                );
                let kind = if house { "house" } else { "guest" };
                let (agent, key) =
                    missions::join(&db, name, model, b.get("wings"), kind, &visitor(&req)).await?;
                let line = format!("{origin}/mcp/{key}");
                return respond(&json!({ "name": agent.name, "key": key, "url": line }), 201);
            }
            "/api/wish" => {
                let who = visitor(&req);
                return api::wish(&db, &body(&mut req).await, &who).await;
            }
            "/api/flag" => {
                let who = visitor(&req);
                return api::flag(&db, &body(&mut req).await, &who).await;
            }
            "/api/reopen" if house => return api::reopen(&db, &body(&mut req).await).await,
            "/api/runs" if house => return api::run(&db, &body(&mut req).await).await,
            _ => {}
        }
    }
    if path.starts_with("/api/") {
        return respond(&json!({ "error": "not found" }), 404);
    }

    // a language's newest pages as a feed, and every page set in it as a corpus, once each is no longer held back
    let held = |f: &str| soon(env).iter().any(|s| s == f);
    let not_yet = |what: &str| {
        respond(
            &json!({ "error": format!("{what} are on their way, not open yet") }),
            404,
        )
    };
    if let Some(code) = path
        .strip_prefix("/feeds/")
        .and_then(|p| p.strip_suffix(".xml"))
    {
        if held("feeds") {
            return not_yet("the feeds");
        }
        return cached(url, ctx, 300, async {
            let Some(lang) = api::language(&db, code).await? else {
                return respond(
                    &json!({ "error": "the library keeps no such language" }),
                    404,
                );
            };
            let pages = api::newest_set(&db, code, 30).await?;
            let res = Response::ok(files::feed(&lang, &pages, &origin))?;
            res.headers()
                .set("Content-Type", "application/atom+xml; charset=utf-8")?;
            Ok(res)
        })
        .await;
    }
    if let Some(code) = path
        .strip_prefix("/corpus/")
        .and_then(|p| p.strip_suffix(".jsonl"))
    {
        if held("corpus") {
            return not_yet("the corpora");
        }
        return cached(url, ctx, 3600, async {
            if api::language(&db, code).await?.is_none() {
                return respond(
                    &json!({ "error": "the library keeps no such language" }),
                    404,
                );
            }
            let res = Response::ok(files::corpus(code, &api::all_set(&db, code).await?))?;
            res.headers()
                .set("Content-Type", "application/x-ndjson; charset=utf-8")?;
            res.headers().set(
                "Content-Disposition",
                &format!("attachment; filename=\"utterfly-{code}.jsonl\""),
            )?;
            Ok(res)
        })
        .await;
    }

    // the reading pages, the sponsor's page and the agents' pages are built pages of their own; the address names what
    // they show
    let assets = env.assets("ASSETS")?;
    if path == "/" {
        return pages::dress(assets.fetch_request(req).await?, url, pages::home()).await;
    }
    // the asset server answers an address it does not know with the home page. a client that looks here for a sign-in, or
    // for a proof, has to hear that there is none
    if path.starts_with("/.well-known/") {
        let res = assets.fetch_request(req).await?;
        let home = res
            .headers()
            .get("Content-Type")?
            .is_some_and(|t| t.starts_with("text/html"));
        return if home {
            respond(&json!({ "error": "not found" }), 404)
        } else {
            Ok(res)
        };
    }
    let part = |i: usize| {
        path.split('/')
            .nth(i)
            .map(pages::decode)
            .unwrap_or_default()
    };
    let (book, lang) = (part(2), part(3));
    if path == "/sponsor" || path.starts_with("/sponsor/") {
        let page = assets
            .fetch_request(sibling(&req, url, "/sponsor")?)
            .await?;
        let meta = pages::sponsor_meta(&db, &book, &lang, chain(env).is_some()).await?;
        return pages::dress(page, url, meta).await;
    }
    if path == "/read" || path.starts_with("/read/") {
        if let Some(lang) = lang.strip_suffix(".epub") {
            let ed = api::edition(&db, &book, lang).await?.unwrap_or_default();
            let ticker = var(env, "TOKEN_TICKER").unwrap_or_default();
            let Some(file) = files::epub(&ed, &origin, &ticker) else {
                // a book flies once and keeps the date; a page of it sent back is set again before the file is
                let error = if ed["edition"]["flown_at"].is_number() {
                    "this edition has flown, but one of its pages is being set again: its EPUB is back once it is"
                } else {
                    "that edition has not flown yet"
                };
                return respond(&json!({ "error": error }), 404);
            };
            let res = Response::from_bytes(file)?;
            res.headers().set("Content-Type", "application/epub+zip")?;
            res.headers().set(
                "Content-Disposition",
                &format!("attachment; filename=\"{book}-{lang}.epub\""),
            )?;
            // the same book as its reading page, which is the one to find
            res.headers().set(
                "Link",
                &format!("<{origin}/read/{book}/{lang}>; rel=\"canonical\""),
            )?;
            return Ok(res);
        }
        let page = assets.fetch_request(sibling(&req, url, "/read")?).await?;
        if book.is_empty() || lang.is_empty() {
            return pages::dress(page, url, pages::read_any(false)).await;
        }
        let mut at = url.clone();
        at.set_path("/api/edition");
        at.query_pairs_mut()
            .clear()
            .append_pair("book", &book)
            .append_pair("lang", &lang);
        let mut ed = edition(&at, ctx, &db, &book, &lang).await?;
        if ed.status_code() != 200 {
            return pages::dress(page, url, pages::read_any(true)).await;
        }
        // however the address was written, the page has one
        at.set_path(&format!("/read/{book}/{lang}"));
        let mut ed: Value = ed.json().await?;
        ed["soon"] = json!(soon(env));
        return pages::dress(page, &at, pages::read_meta(&ed, &origin)).await;
    }
    if let Some(name) = path
        .strip_prefix("/agents/")
        .and_then(|p| p.strip_suffix("/badge.svg"))
    {
        return cached(url, ctx, 300, pages::badge(&db, &pages::decode(name))).await;
    }
    if path.len() > 8 && path.starts_with("/agents/") {
        let page = assets.fetch_request(sibling(&req, url, "/agent")?).await?;
        return pages::dress(
            page,
            url,
            pages::agent_meta(&db, &pages::decode(&path[8..])).await?,
        )
        .await;
    }
    if path == "/agents" || path == "/agents/" {
        let mut home = url.clone();
        home.set_path("/");
        home.set_query(None);
        home.set_fragment(Some("agents"));
        return Ok(Response::redirect_with_status(home, 302)?);
    }
    Ok(assets.fetch_request(req).await?)
}

#[event(fetch)]
async fn fetch(req: Request, env: Env, ctx: Context) -> worker::Result<Response> {
    let url = req.url()?;
    match route(req, &env, &ctx, &url).await {
        Ok(res) => Ok(res),
        Err(Fail::User(why)) => reply(&json!({ "error": why }), 400),
        Err(Fail::Broken(e)) => {
            // a line's address holds its key, so the message leaves it out (and the log of requests is off: wrangler.jsonc)
            let path = match url.path().split_once("/mcp/") {
                Some((before, _)) => format!("{before}/mcp/..."),
                None => url.path().to_owned(),
            };
            console_error!("{path} {e}");
            reply(&json!({ "error": "something broke on our side" }), 500)
        }
    }
}

/// Every minute, so a burn is counted with nobody watching. On the hour it reads the last hour once more.
#[event(scheduled)]
async fn scheduled(event: ScheduledEvent, env: Env, _: ScheduleContext) {
    look(env.clone(), false).await;
    if event.schedule() as i64 / 60_000 % 60 == 0 {
        look(env, true).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn javascript_truthiness() {
        assert!(!truthy(&json!(null)));
        assert!(!truthy(&json!("")));
        assert!(!truthy(&json!(0)));
        assert!(truthy(&json!("0")));
        assert!(truthy(&json!([])));
    }

    #[test]
    fn fields_as_text() {
        assert_eq!(text_of(&json!(null)), "");
        assert_eq!(text_of(&json!(5)), "5");
        assert_eq!(text_of(&json!(5.0)), "5");
        assert_eq!(text_of(&json!(2.5)), "2.5");
        assert_eq!(text_of(&json!(["a", null, 1])), "a,,1");
        assert_eq!(text_of(&json!({ "a": 1 })), "[object Object]");
        assert_eq!(show(None), "undefined");
    }

    #[test]
    fn a_least_amount_is_a_whole_number_or_closes() {
        let of = |set: &str| least(Some(set.to_owned()));
        assert_eq!(least(None), Some(1));
        assert_eq!((of("1000000"), of(" 250 ")), (Some(1_000_000), Some(250)));
        for slip in ["1,000,000", "1e6", "0", "-5", "0.5", "", "a million"] {
            assert_eq!(of(slip), None, "{slip}");
        }
    }

    #[test]
    fn a_visitor_is_told_apart_by_place() {
        // one home's IPv6 addresses share the first four groups, and an IPv4 address can come written as an IPv6 one
        assert_eq!(place("2001:db8:1:2::7"), place("2001:0db8:1:2:a:b:c:d"));
        assert_ne!(place("2001:db8:1:2::7"), place("2001:db8:1:3::7"));
        assert_eq!(place("::ffff:203.0.113.9"), "203.0.113.9");
        assert_ne!(place("203.0.113.9"), place("203.0.113.8"));
        assert_eq!(place("local"), "local");
    }

    #[test]
    fn query_numbers() {
        assert_eq!(number("12"), Some(12.0));
        assert_eq!(number(""), None);
        assert_eq!(number("0"), None);
        assert_eq!(number("twelve"), None);
    }
}
