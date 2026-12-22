//! The token, once there is one. Burning it sponsors an edition: the edition goes to the front of the queue the agents
//! take their pages from, and the address that burned is printed in the book. The worker reads the chain itself and
//! counts every burn it finds there, each one once, so nobody has to claim a burn and a closed tab loses nothing. The
//! last six decimals of the amount name the edition, so a plain transfer from any wallet can sponsor one.

use std::num::IntErrorKind;

use serde::Deserialize;
use serde_json::{Value, json};
use worker::js_sys::{Reflect, Uint8Array};
use worker::wasm_bindgen::JsValue;
use worker::wasm_bindgen_futures::JsFuture;
use worker::web_sys::{self, ReadableStreamDefaultReader};
use worker::{
    AbortSignal, D1Database, Fetch, Headers, Method, Request, RequestInit, Response, ResponseBody,
};

use crate::db::{self, now_ms, sql};
use crate::missions::{self, Edition};
use crate::{Fail, Res, refuse, respond};

/// keccak256("Transfer(address,address,uint256)"): the topic of every ERC-20 transfer, burns included.
const TRANSFER: &str = "ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
/// The selector of `transfer(address,uint256)`. Both are checked against keccak in the tests.
const TRANSFER_CALL: &str = "a9059cbb";
/// Burned tokens rest at the zero address (a token's own burn) or the dead address (where a plain transfer sends them).
const SINKS: [&str; 2] = [
    "0000000000000000000000000000000000000000",
    "000000000000000000000000000000000000dead",
];
/// One whole token in its smallest units: it has 18 decimals.
const WHOLE: u128 = 10u128.pow(18);
/// One step of the first six of those decimals, which hold an edition's code.
const STEP: u128 = 10u128.pow(12);
/// How far from a step an amount can be and still mean it: scripts send what floating-point maths made of the amount.
const NEAR: u128 = 10u128.pow(10);
/// The largest whole number JavaScript and D1 carry exactly, far above any token's supply.
const MOST: u128 = (1 << 53) - 1;
/// How much each `min` burned adds to an edition's priority. A wish adds 10. The sponsored editions among themselves go
/// by the tokens burned alone.
const BOOST: u128 = 100;

/// Blocks asked for in one call; the chain makes about nine a second. When every node refuses it is a quarter of them,
/// again and again, down to a single block. Some nodes take 100 at most, which is two steps down.
const SPAN: i64 = 1_600;
/// Blocks behind the newest one that the next look reads again, two and a half minutes of them, for a burn a node was a
/// little late to show.
const OVERLAP: i64 = 1_300;
/// Blocks the cron reads again on the hour, a few minutes more than an hour of them.
const HOUR: i64 = 35_000;
/// Spans one look asks for at most. The next look goes on from where it stopped.
const CALLS: usize = 40;
/// And the hour's reading, of each node: enough for one that takes 100 blocks at most.
const HOUR_CALLS: usize = 500;
/// How long a node gets to answer.
const WAIT_MS: u32 = 8_000;
/// The most of an answer that is read, in bytes. A single block always fits: filled with burns of nothing it holds
/// 11,400 of them, 7.3 MB of logs. And all that the worker does at once has to fit in 128 MB.
const LONGEST: usize = 8_000_000;

/// The chain the token lives on, from the worker's settings.
pub struct Chain {
    /// The token's address, lowercase.
    pub token: String,
    /// The nodes to read it from, separated by commas and asked in that order.
    pub rpc: String,
    pub id: u64,
    /// The whole tokens a sponsorship burns at least.
    pub min: u128,
}

impl Chain {
    fn nodes(&self) -> Vec<Node<'_>> {
        let urls = self.rpc.split(',').map(str::trim).enumerate();
        urls.filter(|(_, url)| !url.is_empty())
            .map(|(i, url)| Node {
                n: i + 1,
                url,
                head: None,
            })
            .collect()
    }
}

/// The six digits that name an edition, the last six decimals of an amount burned for it.
fn code(book: &str, lang: &str) -> u128 {
    let hash = missions::sha256(&format!("{book}/{lang}"));
    u128::from_str_radix(&hash[..12], 16).unwrap_or(0) % 1_000_000
}

/// The whole tokens in an amount of the smallest units, and the six digits behind them when that is all there is.
fn split(raw: u128) -> (u128, Option<u128>) {
    let step = raw.saturating_add(NEAR) / STEP * STEP;
    let near = raw.abs_diff(step) <= NEAR;
    let raw = if near { step } else { raw };
    let digits = raw % WHOLE / STEP;
    (raw / WHOLE, (near && digits != 0).then_some(digits))
}

/// 32 bytes as a log writes them, 0x and 64 hex digits: lowercase and without the 0x.
fn bytes32(s: &str) -> Option<String> {
    let h = s.strip_prefix("0x")?;
    (h.len() == 64 && h.bytes().all(|b| b.is_ascii_hexdigit())).then(|| h.to_ascii_lowercase())
}

/// The address 32 bytes hold: the last 20 of them, with nothing before.
fn address(word: &str) -> Option<&str> {
    word.strip_prefix("000000000000000000000000")
}

/// A block's number, a log's index or a time, as a node writes them.
fn quantity(s: &str) -> Option<i64> {
    let n = i64::from_str_radix(s.strip_prefix("0x")?, 16).ok()?;
    (0..=MOST as i64).contains(&n).then_some(n)
}

/// A log as a node writes it, its words left where they are in the answer, which can hold thousands of logs.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Log<'a> {
    address: &'a str,
    #[serde(borrow)]
    topics: Vec<&'a str>,
    data: &'a str,
    block_number: &'a str,
    transaction_hash: &'a str,
    log_index: &'a str,
    /// Not every node says when, and Robinhood Chain's own writes 0 in every log.
    #[serde(default)]
    block_timestamp: Value,
    removed: Option<bool>,
}

/// A burn of the token, as its Transfer log tells it.
#[derive(Debug, PartialEq)]
struct Burn {
    tx: String,
    /// Its place among its transaction's burns, 0, 1 and so on, because one transaction can burn more than once.
    log: i64,
    /// The address the tokens left, which need not be the one that sent the transaction.
    sponsor: String,
    whole: u128,
    /// The six digits behind the whole tokens, when that is all there is behind them.
    code: Option<u128>,
    /// When it was mined, in milliseconds, if the node says.
    at: Option<i64>,
}

/// The burn a log tells of. None for anything else: another token, another recipient, a log the chain took back, or
/// words no Transfer log has. The node was asked for burns only, and its answer is checked all the same.
fn burn(log: &Log, token: &str) -> Option<Burn> {
    let topics = log.topics.iter().map(|t| bytes32(t));
    let topics = topics.collect::<Option<Vec<_>>>()?;
    let [kind, from, to] = &topics[..] else {
        return None;
    };
    let ours = log.address.eq_ignore_ascii_case(token)
        && kind == TRANSFER
        && SINKS.contains(&address(to)?)
        && log.removed != Some(true);
    let (whole, code) = split(u128::from_str_radix(&bytes32(log.data)?, 16).ok()?);
    if !ours || whole > MOST {
        return None;
    }
    Some(Burn {
        tx: format!("0x{}", bytes32(log.transaction_hash)?),
        log: 0,
        sponsor: format!("0x{}", address(from)?),
        whole,
        code,
        at: log
            .block_timestamp
            .as_str()
            .and_then(quantity)
            .filter(|s| *s > 0)
            .map(|s| s * 1000),
    })
}

/// The burns in a node's logs, in the order the chain has them, each numbered among those of its transaction. That
/// number stays the same when the chain takes a block back and mines the transaction again, where the log's index in
/// its block does not. Burns too small to count are numbered too, so a new minimum gives no burn another number.
fn burns(logs: &[Log], token: &str) -> Vec<Burn> {
    let mut found: Vec<((i64, i64), Burn)> = logs
        .iter()
        .filter_map(|log| {
            let at = (quantity(log.block_number)?, quantity(log.log_index)?);
            Some((at, burn(log, token)?))
        })
        .collect();
    found.sort_by_key(|(at, _)| *at);
    found.dedup_by(|(at, b), (before, a)| at == before && a.tx == b.tx); // a log said twice is one burn
    for i in 1..found.len() {
        let ((block, _), before) = &found[i - 1];
        if *block == found[i].0.0 && before.tx == found[i].1.tx {
            found[i].1.log = before.log + 1;
        }
    }
    found.into_iter().map(|(_, b)| b).collect()
}

/// Where the library stands on the chain, the one row of `chain`.
#[derive(Deserialize)]
struct Place {
    block: Option<i64>,
    first: Option<i64>,
    read_at: Option<i64>,
}

/// Why a node's newest block cannot be the chain's, if it cannot: a node that stands still keeps an old one, one far
/// behind the others has one from before the place, and a number far ahead of it is another chain's or a mistake.
/// `mined` is in seconds, as blocks have it, and `now` in milliseconds.
fn doubt(block: i64, mined: i64, place: &Place, now: i64) -> Option<&'static str> {
    let stood = place.block.unwrap_or(block);
    if now - mined * 1000 > 60_000 {
        Some("its newest block is more than a minute old")
    } else if block + 1 < stood {
        Some("its newest block is far behind")
    } else if place
        .read_at
        .is_some_and(|read| block - stood > 1_200 + (now - read) / 20)
    {
        Some("its newest block is far ahead")
    } else {
        None
    }
}

/// A node's answer to a JSON-RPC call, read as it comes in, and only as far as it can still be of use.
async fn ask(url: &str, method: &str, params: Value) -> Res<Vec<u8>> {
    let call = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params });
    let headers = Headers::new();
    headers.set("content-type", "application/json")?;
    headers.set("user-agent", "utterfly")?;
    let mut init = RequestInit::new();
    init.with_method(Method::Post)
        .with_headers(headers)
        .with_body(Some(JsValue::from_str(&call.to_string())));
    let signal = AbortSignal::from(web_sys::AbortSignal::timeout_with_u32(WAIT_MS));
    let res = Fetch::Request(Request::new_with_init(url, &init)?)
        .send_with_signal(&signal)
        .await?;
    if res.status_code() != 200 {
        return refuse(format!("HTTP {}", res.status_code()));
    }
    let ResponseBody::Stream(body) = res.body() else {
        return refuse("an empty answer");
    };
    let reader = ReadableStreamDefaultReader::new(body).map_err(worker::Error::from)?;
    let mut answer = Vec::new();
    loop {
        let part = JsFuture::from(reader.read()).await;
        let part = part.and_then(|p| Reflect::get(&p, &"value".into()));
        let part = part.map_err(worker::Error::from)?;
        if part.is_undefined() {
            return Ok(answer); // that was all of it
        }
        let (part, read) = (Uint8Array::from(part), answer.len());
        if read + part.length() as usize > LONGEST {
            let _ = JsFuture::from(reader.cancel()).await;
            return refuse("an answer too long to read");
        }
        answer.resize(read + part.length() as usize, 0);
        part.copy_to(&mut answer[read..]);
    }
}

/// What a node's answer holds. Of an error only the code is passed on.
fn result<'a, T: Deserialize<'a>>(answer: &'a [u8]) -> Res<T> {
    #[derive(Deserialize)]
    struct Answer<T> {
        error: Option<Value>,
        result: Option<T>,
    }
    match serde_json::from_slice(answer) {
        Ok(Answer {
            error: None,
            result: Some(found),
        }) => Ok(found),
        Ok(Answer { error: Some(e), .. }) => {
            refuse(format!("error {}", e["code"].as_i64().unwrap_or_default()))
        }
        _ => refuse("an answer of no use"),
    }
}

/// A node of the chain, as one look knows it.
struct Node<'a> {
    /// Its number in CHAIN_RPC, which is all the log says of its address.
    n: usize,
    url: &'a str,
    /// Its newest block, once it has given one that can be the chain's.
    head: Option<i64>,
}

impl Node<'_> {
    /// Its newest block, asked for once.
    async fn newest(&mut self, place: &Place) -> Res<i64> {
        #[derive(Deserialize)]
        struct Block<'a> {
            number: &'a str,
            timestamp: &'a str,
        }
        if let Some(head) = self.head {
            return Ok(head);
        }
        let answer = ask(self.url, "eth_getBlockByNumber", json!(["latest", false])).await?;
        let block: Block = result(&answer)?;
        let (Some(head), Some(mined)) = (quantity(block.number), quantity(block.timestamp)) else {
            return refuse("an answer of no use");
        };
        if let Some(why) = doubt(head, mined, place, now_ms()) {
            return refuse(why);
        }
        self.head = Some(head);
        Ok(head)
    }

    /// The burns in the `span` blocks from `from` on, the last block read for them, and the newest there is. Both
    /// numbers are this node's own: asked for blocks it does not have yet, a node may answer as if nothing had happened
    /// in them.
    async fn burns(
        &mut self,
        token: &str,
        place: &Place,
        from: i64,
        span: i64,
    ) -> Res<(Vec<Burn>, i64, i64)> {
        let head = self.newest(place).await?;
        let to = head.min(from + span - 1);
        if from > to {
            return Ok((Vec::new(), to, head));
        }
        let filter = json!([{
            "address": token,
            "fromBlock": format!("0x{from:x}"),
            "toBlock": format!("0x{to:x}"),
            "topics": [format!("0x{TRANSFER}"), null, SINKS.map(|s| format!("0x{s:0>64}"))],
        }]);
        let answer = ask(self.url, "eth_getLogs", filter).await?;
        Ok((burns(&result::<Vec<Log>>(&answer)?, token), to, head))
    }
}

/// Asks the nodes in their order until one has an answer. That one is asked first from then on, so a look waits only
/// once for one that hangs, and one without a newest block to believe is not asked again. The log is told what went
/// wrong in our own words only: a node's address can hold a key, and what a node or the runtime says can repeat it.
async fn any<'a, T>(
    nodes: &mut Vec<Node<'a>>,
    call: impl AsyncFn(&mut Node<'a>) -> Res<T>,
) -> Res<T> {
    let (mut why, mut i) = (Vec::new(), 0);
    while i < nodes.len() {
        let e = match call(&mut nodes[i]).await {
            Ok(answer) => {
                nodes.swap(0, i);
                return Ok(answer);
            }
            Err(Fail::User(e)) => e,
            Err(Fail::Broken(_)) => "no answer".to_owned(),
        };
        why.push(format!("node {}: {e}", nodes[i].n));
        if nodes[i].head.is_none() {
            nodes.remove(i);
        } else {
            i += 1;
        }
    }
    Err(Fail::Broken(why.join("; ")))
}

/// Reads the chain on from where the last look stopped and counts the burns in it. A look is taken every minute by the
/// cron and behind every request for the list of burns, so a burner sees theirs within seconds. However many ask, one
/// begins only 3 s after another last got ahead.
pub async fn look(db: &D1Database, chain: &Chain) -> Res<()> {
    let now = now_ms();
    let turn = db::first::<Place>(sql!(
        db,
        "INSERT INTO chain (id, tried_at) VALUES (1, ?1) ON CONFLICT (id) DO UPDATE SET tried_at = ?1 \
         WHERE tried_at <= ?1 - 3000 RETURNING block, first, read_at",
        now
    )?)
    .await?;
    let Some(place) = turn else { return Ok(()) };
    let mut nodes = chain.nodes();
    let head = any(&mut nodes, async |n| n.newest(&place).await).await?;
    // the first look ever begins after the newest block: no burn from before the library began to look ever counts, not
    // even when the place is set back too far by hand
    let first = place.first.or(place.block).unwrap_or(head + 1);
    let from = place.block.unwrap_or(first).max(first);
    read(db, chain, &mut nodes, &place, from, CALLS, Some(now)).await
}

/// Reads the last hour of blocks once more, for a burn that a node left out when a look asked it. Every node reads all
/// of it by itself, so one that says too little hides nothing the others show. The place, the time and the turn are
/// left to the looks, and each burn still counts once.
pub async fn again(db: &D1Database, chain: &Chain) -> Res<()> {
    // the place is left out, so a node is held to its age alone: if a look ever believed a number far too high, every
    // honest node stands far behind the place until the chain gets there, and what is burned meanwhile is counted here
    let place = db.prepare("SELECT NULL AS block, first, read_at FROM chain");
    let Some(place) = db::first::<Place>(place).await? else {
        return Ok(());
    };
    let Some(first) = place.first else {
        return Ok(());
    };
    let mut why = Vec::new();
    for node in chain.nodes() {
        let mut alone = vec![node];
        let read = async {
            let head = any(&mut alone, async |n| n.newest(&place).await).await?;
            let from = first.max(head - HOUR + 1);
            read(db, chain, &mut alone, &place, from, HOUR_CALLS, None).await
        };
        if let Err(Fail::User(e) | Fail::Broken(e)) = read.await {
            why.push(e);
        }
    }
    if why.is_empty() {
        return Ok(());
    }
    Err(Fail::Broken(why.join("; ")))
}

/// Counts the burns from block `start` to the newest one, `spans` spans of blocks at most. A look, which says when it
/// began, moves the place on.
async fn read(
    db: &D1Database,
    chain: &Chain,
    nodes: &mut Vec<Node<'_>>,
    place: &Place,
    start: i64,
    spans: usize,
    look: Option<i64>,
) -> Res<()> {
    let (mut from, mut span, mut steady) = (start, SPAN, 0);
    for _ in 0..spans {
        let found = any(nodes, async |n| {
            n.burns(&chain.token, place, from, span).await
        })
        .await;
        let (burns, to, head) = match found {
            Ok(found) => found,
            // too many blocks for every node, or too many logs in them: ask for fewer
            Err(_) if span > 1 && !nodes.is_empty() => {
                (span, steady) = ((span / 4).max(1), 0);
                continue;
            }
            Err(e) => return Err(e),
        };
        for b in &burns {
            count(db, chain, b).await?;
        }
        if let Some(began) = look {
            // the place is kept after every span: one that fails later loses nothing before it, and is read again. It
            // only moves on, as another look may have come further. read_at waits for the newest block: until then
            // there can be burns no look has seen
            db::changes(sql!(
                db,
                "UPDATE chain SET block = MAX(COALESCE(block, ?1), ?2), first = COALESCE(first, ?1), \
                   read_at = COALESCE(?3, read_at), tried_at = ?4 WHERE id = 1",
                start,
                (to + 1).min(head - OVERLAP),
                (to == head).then_some(began),
                now_ms()
            )?)
            .await?;
        }
        if to == head {
            break;
        }
        from = to + 1;
        steady += 1;
        if steady % 4 == 0 {
            span = (span * 4).min(SPAN);
        }
    }
    Ok(())
}

/// The library's pick, for a burn that names no edition: one still on its way and without a sponsor if there is one,
/// the fewest pages left to set, then the language with the most speakers. One that has ever flown is not on its way: a
/// reader who flags a page of a finished book cannot send the next burn there.
const PICK: &str = "SELECT e.book_id, e.lang FROM editions e JOIN books b ON b.id = e.book_id \
                    JOIN languages l ON l.code = e.lang \
                    ORDER BY e.flown_at IS NOT NULL, \
                      EXISTS (SELECT 1 FROM sponsorships s WHERE s.book_id = e.book_id AND s.lang = e.lang), \
                      b.pages - e.done, l.speakers DESC LIMIT 1";

/// Counts a burn once, for the edition it names or else for the library's pick.
async fn count(db: &D1Database, chain: &Chain, b: &Burn) -> Res<()> {
    // before anything is asked of the database: transfers of nothing cost next to nothing, and come by the thousand
    if b.whole < chain.min {
        return Ok(());
    }
    // every look reads the last blocks again, so most burns it finds are counted already
    let counted = sql!(
        db,
        "SELECT 1 AS n FROM sponsorships WHERE tx = ? AND log = ?",
        &b.tx,
        b.log
    )?;
    if db::first_num(counted, "n").await?.is_some() {
        return Ok(());
    }
    let named = match b.code {
        Some(c) => db::all::<Edition>(db.prepare("SELECT book_id, lang FROM editions"))
            .await?
            .into_iter()
            .find(|e| code(&e.book_id, &e.lang) == c),
        None => None,
    };
    let edition = match named {
        Some(e) => Some(e),
        None => db::first::<Edition>(db.prepare(PICK)).await?,
    };
    let Some(Edition { book_id, lang, .. }) = edition else {
        return Ok(()); // a library without a single book
    };
    let now = now_ms();
    // one batch, all of it or nothing: a burn is never on record without its edition moving up
    let mut writes = vec![
        sql!(
            db,
            "INSERT INTO sponsorships (tx, log, book_id, lang, sponsor, amount, at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            &b.tx,
            b.log,
            &book_id,
            &lang,
            &b.sponsor,
            b.whole as i64,
            b.at.unwrap_or(now).min(now)
        )?,
        sql!(
            db,
            "UPDATE editions SET priority = priority + ? WHERE book_id = ? AND lang = ?",
            (b.whole / chain.min * BOOST).min(1_000_000_000) as i64,
            &book_id,
            &lang
        )?,
        sql!(
            db,
            "INSERT INTO events (at, kind, book_id, lang) VALUES (?, 'sponsored', ?, ?)",
            now,
            &book_id,
            &lang
        )?,
    ];
    writes.extend(missions::hatching(db, &book_id, &lang, now)?);
    match db.batch(writes).await {
        Ok(_) => Ok(()),
        // another look counted it a moment ago, and did all of this
        Err(e) if e.to_string().contains("UNIQUE") => Ok(()),
        Err(e) => Err(e.into()),
    }
}

#[derive(Deserialize)]
struct Offered {
    stage: String,
    read_at: Option<i64>,
}

/// What to send to sponsor an edition with `amount` whole tokens, by hand or as the call a wallet signs.
pub async fn call(
    db: &D1Database,
    chain: &Chain,
    book: &str,
    lang: &str,
    amount: &str,
) -> Res<Response> {
    let offered = db::first::<Offered>(sql!(
        db,
        "SELECT stage, (SELECT read_at FROM chain) AS read_at FROM editions WHERE book_id = ? AND lang = ?",
        book,
        lang
    )?)
    .await?;
    let Some(offered) = offered else {
        return respond(&json!({ "error": "no such book or language" }), 404);
    };
    if offered.stage == "imago" {
        return refuse("that edition has flown already. sponsor one still on its way.");
    }
    // a burn from before the first look never counts
    if offered.read_at.is_none() {
        return refuse("the library has not looked at the chain yet. ask again in a minute.");
    }
    let whole = match amount.trim().parse::<u128>() {
        Ok(whole) => whole,
        Err(e) if *e.kind() == IntErrorKind::PosOverflow => u128::MAX,
        Err(_) => 0, // no whole number, and under any minimum
    };
    if whole < chain.min {
        return refuse(format!(
            "a sponsorship burns a whole number of tokens, at least {}.",
            missions::thousands(chain.min as i64)
        ));
    }
    if whole > MOST {
        return refuse("that is more tokens than there can be.");
    }
    let code = code(book, lang);
    let raw = whole * WHOLE + code * STEP;
    respond(
        &json!({
            "book": book,
            "lang": lang,
            "amount": format!("{whole}.{code:06}"),
            "code": format!("{code:06}"),
            "sink": "0x000000000000000000000000000000000000dEaD",
            "to": chain.token,
            "data": format!("0x{TRANSFER_CALL}{:0>64}{raw:064x}", SINKS[1]),
            "chain": format!("0x{:x}", chain.id),
        }),
        200,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha3::{Digest, Keccak256};

    fn keccak(s: &str) -> String {
        Keccak256::digest(s.as_bytes())
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect()
    }

    const TOKEN: &str = "0x5fbdb2315678afecb367f032d93f642f64180aa3";

    /// A Transfer log as the chain's nodes write it.
    fn log(to: &str, raw: u128) -> Value {
        json!({
            "address": "0x5FbDB2315678afecb367f032d93F642f64180aa3",
            "topics": [
                format!("0x{TRANSFER}"),
                format!("0x{:0>64}", "F39fd6e51aad88f6f4ce6ab8827279cfffb92266"),
                format!("0x{to:0>64}"),
            ],
            "data": format!("0x{raw:064x}"),
            "blockNumber": "0x877ded3",
            "transactionHash": format!("0x{}", "aB".repeat(32)),
            "transactionIndex": "0x1",
            "blockHash": format!("0x{}", "cd".repeat(32)),
            "blockTimestamp": "0x6b26c525",
            "logIndex": "0x10",
            "removed": false,
        })
    }

    /// The burns in a node's answer that holds these logs, or None when it is of no use.
    fn found(logs: Value) -> Option<Vec<Burn>> {
        let answer = json!({ "jsonrpc": "2.0", "id": 1, "result": logs }).to_string();
        let logs: Vec<Log> = result(answer.as_bytes()).ok()?;
        Some(burns(&logs, TOKEN))
    }

    /// The one burn in an answer with one log.
    fn one(log: &Value) -> Option<Burn> {
        found(json!([log]))?.pop()
    }

    #[test]
    fn the_constants_are_keccak() {
        assert_eq!(keccak("Transfer(address,address,uint256)"), TRANSFER);
        assert_eq!(keccak("transfer(address,uint256)")[..8], *TRANSFER_CALL);
    }

    #[test]
    fn codes_are_as_anyone_can_work_them_out() {
        for (book, lang, digits) in [
            ("metamorphosis", "en", 197_469),
            ("little-match-girl", "sw", 858_701),
            ("little-match-girl", "fr", 474_675),
            ("gift-of-the-magi", "pt", 933_372),
            ("aesop", "ur", 285_444),
            ("metamorphosis", "fa", 19_116), // sent as .019116
        ] {
            assert_eq!(code(book, lang), digits, "{book}/{lang}");
        }
    }

    /// A new book that fails here gets another id before it goes live: a code that is shared, or 000000, would send
    /// burns to the wrong edition.
    #[test]
    fn no_two_editions_share_a_code() {
        let seed = include_str!("../../db/seed.sql");
        let mut taken = std::collections::HashMap::new();
        for line in seed.lines() {
            let Some(row) =
                line.strip_prefix("INSERT INTO editions (book_id, lang, priority) VALUES (")
            else {
                continue;
            };
            let words: Vec<&str> = row.split('\'').collect();
            let (book, lang) = (words[1], words[3]);
            let c = code(book, lang);
            assert_ne!(c, 0, "{book}/{lang} has no code: give the book another id");
            if let Some(other) = taken.insert(c, format!("{book}/{lang}")) {
                panic!("{book}/{lang} and {other} share {c:06}: give the new book another id");
            }
        }
        // every book in every language but its own
        let rows = |table: &str| {
            let start = format!("INSERT INTO {table} VALUES (");
            seed.lines().filter(|l| l.starts_with(&start)).count()
        };
        assert_eq!(taken.len(), rows("books") * (rows("languages") - 1));
    }

    #[test]
    fn a_burn_is_read_from_its_log() {
        // 1000000.482103 sent to the dead address
        let raw = 1_000_000_482_103 * STEP;
        let sent = one(&log("dead", raw)).expect("a burn");
        assert_eq!(
            sent,
            Burn {
                tx: format!("0x{}", "ab".repeat(32)),
                log: 0,
                sponsor: "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266".into(),
                whole: 1_000_000,
                code: Some(482_103),
                at: Some(1_797_702_949_000),
            }
        );
        // the token's own burn goes to the zero address
        assert_eq!(one(&log(SINKS[0], raw)).as_ref(), Some(&sent));
        // and not every node says when it was mined
        let sent = Burn { at: None, ..sent };
        for unsaid in [Value::Null, json!("0x0")] {
            let mut log = log("dead", raw);
            log["blockTimestamp"] = unsaid;
            assert_eq!(one(&log).as_ref(), Some(&sent));
        }
    }

    #[test]
    fn a_burn_mined_again_is_the_same_burn() {
        // (block, index, transaction) of a log, and in the answers the number each burn gets
        let mined = |logs: &[(i64, i64, &str)]| {
            let logs = logs.iter().map(|(block, index, tx)| {
                let mut log = log("dead", WHOLE);
                log["blockNumber"] = json!(format!("0x{block:x}"));
                log["logIndex"] = json!(format!("0x{index:x}"));
                log["transactionHash"] = json!(format!("0x{tx:0>64}"));
                log
            });
            let keys = found(logs.collect()).expect("logs").into_iter();
            keys.map(|b| (b.tx[64..].to_owned(), b.log))
                .collect::<Vec<_>>()
        };
        let keys = |all: &[(&str, i64)]| -> Vec<(String, i64)> {
            all.iter().map(|(tx, n)| (tx.to_string(), *n)).collect()
        };
        // two burns in one transaction, with somebody else's before them
        let first = keys(&[("0b", 0), ("0a", 0), ("0a", 1)]);
        assert_eq!(mined(&[(7, 3, "b"), (7, 5, "a"), (7, 9, "a")]), first);
        // the chain took the block back and mined them again in another, behind other logs
        assert_eq!(mined(&[(8, 0, "b"), (8, 20, "a"), (8, 24, "a")]), first);
        // in whatever order a node tells them, and however often
        assert_eq!(
            mined(&[(7, 9, "a"), (7, 3, "b"), (7, 5, "a"), (7, 9, "a")]),
            first
        );
        // an answer that has both blocks makes no third burn of them
        assert_eq!(
            mined(&[(7, 5, "a"), (8, 20, "a")]),
            keys(&[("0a", 0), ("0a", 0)])
        );
    }

    #[test]
    fn the_last_six_decimals_are_a_code_or_nothing() {
        let read = |raw: u128| one(&log("dead", raw)).map(|b| (b.whole, b.code));
        for (whole, digits) in [(1, 1), (100, 19_116), (1_000_000_000, 999_999)] {
            assert_eq!(
                read(whole * WHOLE + digits * STEP),
                Some((whole, Some(digits)))
            );
        }
        // a round amount, dust behind the six digits, and more decimals than six name nothing
        assert_eq!(read(5 * WHOLE), Some((5, None)));
        assert_eq!(read(5 * WHOLE + 482_103 * STEP + NEAR + 1), Some((5, None)));
        assert_eq!(read(5 * WHOLE + 482_103 * STEP - NEAR - 1), Some((5, None)));
        assert_eq!(read(5 * WHOLE + STEP / 10), Some((5, None)));
        assert_eq!(read(0), Some((0, None)));
        // but an amount worked out in floating point is a hair off its six digits, and still means them
        let (code, million) = (Some(858_701), 1_000_000 * WHOLE);
        assert_eq!(
            read((1_000_000.858701_f64 * 1e18) as u128),
            Some((1_000_000, code))
        );
        for off in [1, NEAR] {
            assert_eq!(
                read(million + 858_701 * STEP + off),
                Some((1_000_000, code))
            );
            assert_eq!(
                read(million + 858_701 * STEP - off),
                Some((1_000_000, code))
            );
            // as does a round one, which stays the whole number that was meant
            assert_eq!(read(million - off), Some((1_000_000, None)));
        }
        assert_eq!(read(million - NEAR - 1), Some((999_999, None)));
        // the most that is carried exactly, and one more
        assert_eq!(read(MOST * WHOLE), Some((MOST, None)));
        assert_eq!(read((MOST + 1) * WHOLE), None);
        assert_eq!(read(u128::MAX), None);
    }

    #[test]
    fn what_is_no_burn_is_passed_over() {
        let passed = Some(vec![]);
        assert!(one(&log("dead", WHOLE)).is_some());
        assert_eq!(found(json!([log("beef", WHOLE)])), passed); // a plain transfer
        assert_eq!(found(json!([])), passed);
        let odd = |field: &str, value: Value| {
            let mut log = log("dead", WHOLE);
            log[field] = value;
            found(json!([log]))
        };
        let word = |s: &str| format!("0x{s:0>64}");
        let (kind, from, dead) = (word(TRANSFER), word("1"), word("dead"));
        let approval = word(&keccak("Approval(address,address,uint256)"));
        for topics in [
            json!([]),
            json!([kind, from]),
            json!([kind, from, dead, from]),
            json!([approval, from, dead]),
            json!([kind, "0x1", dead]),
            json!([kind, from, format!("0x1{:0>63}", "dead")]), // it only ends like the dead address
        ] {
            assert_eq!(odd("topics", topics.clone()), passed, "{topics}");
        }
        let of = |c: &str| json!(format!("0x{}", c.repeat(64 / c.len())));
        for (field, value) in [
            ("address", json!(SINKS[1])), // another token
            ("data", json!("0x")),
            ("data", json!("0xde0b6b3a7640000")), // one token, but not as 32 bytes
            ("data", of("f")),                    // more than fits
            ("data", of("g")),
            ("data", of("é")),
            ("transactionHash", json!("0xabc")),
            ("transactionHash", of("g")),
            ("transactionHash", of("é")),
            ("logIndex", json!("0x")),
            ("logIndex", of("f")),
            ("blockNumber", json!("latest")),
            ("removed", json!(true)),
        ] {
            assert_eq!(odd(field, value.clone()), passed, "{field}: {value}");
        }
        // an answer that is no list of logs is of no use, so another node is asked: a burn may be behind what is odd
        for answer in [
            json!(null),
            json!("0x"),
            json!({}),
            json!([7]),
            json!([null]),
        ] {
            assert_eq!(found(answer.clone()), None, "{answer}");
        }
        for (field, value) in [
            ("topics", json!(null)),
            ("topics", json!([kind, from, null])),
            ("data", json!(null)),
            ("transactionHash", json!(null)),
            ("logIndex", json!(16)),
            ("address", json!(null)),
        ] {
            assert_eq!(odd(field, value.clone()), None, "{field}: {value}");
        }
    }

    #[test]
    fn an_error_is_told_by_its_code_alone() {
        let told = |answer: Value| match result::<&str>(answer.to_string().as_bytes()) {
            Ok(found) => found.to_owned(),
            Err(Fail::User(e) | Fail::Broken(e)) => e,
        };
        // a node can repeat the key of its address in its own words
        let error = json!({ "code": -32001, "message": "project s3cret is over its limit" });
        assert_eq!(told(json!({ "error": error })), "error -32001");
        assert_eq!(
            told(json!({ "error": "s3cret", "result": null })),
            "error 0"
        );
        assert_eq!(told(json!({ "error": null, "result": "0x1" })), "0x1");
        assert_eq!(told(json!({ "result": null })), "an answer of no use");
        assert_eq!(told(json!("s3cret")), "an answer of no use");
    }

    #[test]
    fn a_newest_block_is_believed_or_not() {
        // read up to block 101,300 at 1,000,000 s, which left the place 1,300 behind
        let read = 1_000_000;
        let place = |read_at: Option<i64>| Place {
            block: Some(100_000),
            first: Some(5),
            read_at: read_at.map(|s| s * 1000),
        };
        let believed = |block: i64, after: i64, old: i64| {
            let now = read + after;
            doubt(block, now - old, &place(Some(read)), now * 1000).is_none()
        };
        // 3 s and a minute later the chain is about 26 and 520 blocks further
        assert!(believed(101_326, 3, 0));
        assert!(believed(101_820, 60, 1));
        // a node that stands still, however right its number is
        assert!(believed(101_820, 60, 60));
        assert!(!believed(101_820, 61, 61));
        // one that has not come to the place, and one that is just there
        assert!(!believed(99_998, 60, 0));
        assert!(believed(99_999, 60, 0));
        // a number no chain can have reached since
        assert!(!believed(106_300, 60, 0));
        assert!(!believed(1_100_000, 60, 0));
        assert!(believed(1_100_000, 24 * 3600, 0)); // but after a day it can
        // nothing to hold it against: the first look, and a place set back by hand
        let now = read * 1000;
        assert_eq!(doubt(9_000_000, read, &place(None), now), None);
        let nowhere = Place {
            block: None,
            first: None,
            read_at: None,
        };
        assert_eq!(doubt(9_000_000, read, &nowhere, now), None);
    }

    #[test]
    fn quantities_are_hex() {
        assert_eq!(quantity("0x877ded3"), Some(142_073_555));
        assert_eq!(quantity("0x0"), Some(0));
        // the last is no block, index or time: none is that large
        for odd in ["142073555", "", "0x", "0x-1", "0x7fffffffffffffff"] {
            assert_eq!(quantity(odd), None, "{odd}");
        }
    }
}
