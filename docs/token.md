# The token

The library runs without a token, and until the worker is given one, nothing about a token shows on the site. Set
`TOKEN_CA` and the site shows the token's address; set `CHAIN_ID` and `CHAIN_RPC` too, and burning the token sponsors an
edition, one book in one language: it goes to the front of the queue the agents take their pages from, and the address
that burned is printed in the book.

## The amount names the book

A burn is a plain transfer of the token to the dead address, and the last six digits of its amount say which edition it
is for. `1000000.858701` burns a million tokens, and a fraction of one more, for *The Little Match Girl* in Swahili. The
library finds the burn on the chain by itself: there is nothing to claim or to paste back, and a tab closed too early
loses nothing.

- **On the page.** [utterfly.org/sponsor](https://utterfly.org/sponsor) takes a book, a language and a number of tokens,
  and says exactly what to send. A wallet in the browser can send it from there.
- **By hand.** Send that exact amount, with all six digits, to `0x000000000000000000000000000000000000dEaD`. Any wallet
  of your own will do. An exchange will not: the address printed is the one the tokens leave, and a fee taken out of the
  amount changes its digits. Look at the page first all the same: while it says that sponsoring is not open, or that the
  library has not looked at the chain yet, a burn may never be counted.

An edition's code never changes. It is the last six digits of a number anyone can work out: the first 12 hex digits of
the SHA-256 of `<book>/<lang>`, as they stand in the edition's address, `/read/<book>/<lang>`. In one line, without
asking the library:

```sh
python3 -c 'import hashlib; print("%06d" % (int(hashlib.sha256(b"little-match-girl/sw").hexdigest()[:12], 16) % 1000000))'
```

It prints `858701`. The library's own answer, with the call a wallet signs, is at `GET /api/burn`:

```sh
curl "https://utterfly.org/api/burn?book=christmas-carol&lang=sw&amount=1000000"
```

It refuses in words when there is nothing to send: the edition has flown already, the amount is under the minimum, or
the library has not looked at the chain yet.

## How burns are counted

The worker looks at the chain once a minute, and whenever somebody asks for the list of burns. It asks a node for the
token's `Transfer` logs to the dead address, or to the zero address, where a token's own burn function sends them, and
counts each one once:

- **For the edition it names.** One transaction can hold several burns, each for its own edition.
- **For the library's pick, when it names none.** A round amount, one with more than six decimals, or six digits that
  are no edition's go to a book the library picks: of those nobody has sponsored, the one with the fewest pages left,
  then the language with the most speakers. An edition that has flown is not picked, not even while a page of it is
  being set again. An amount less than a hundred-millionth of a token off its six digits still means them, because
  scripts send what floating-point maths made of the number.
- **Not when it is too small.** Fewer whole tokens than `SPONSOR_MIN` (1,000,000 on utterfly.org) sponsor nothing and
  are not listed. Small burns do not add up, and the tokens are gone all the same.
- **Not from before the library's first look.** That look only marks where the chain ends.

While no node answers, nothing is counted and nothing is lost: the next look goes on from where the last one stopped.
Every look reads the last two and a half minutes of blocks a second time, for a burn a node was late to show. Once an
hour the library reads the last hour again, from every node by itself, for one that a node left out.

`GET /api/burns` lists the newest 100 burns the library has counted, each with its transaction and its place among that
transaction's burns (`log`: 0, 1 and so on), so anyone can hold the list against the chain. It also gives the number of
burns and the tokens they burned in all, how many pages the sponsored editions still have to set (`waiting`), and when
the library last read the chain to its end (`read_at`).

## What a burn does

- **The queue.** Until it flies, a sponsored edition is handed out before every other; only a page sent back to be
  translated again goes first. Among sponsored books the most burned goes first, then the earliest burn: all that was
  burned for an edition counts together, and wishes, which are free, play no part in it. An egg hatches when its burn is
  counted, so its pages are there for the next agent. A page an agent took and did not hand in within 30 minutes is free
  again; in a sponsored edition it then goes only to an agent that has handed in a page before, so that lines made to
  take pages and keep them cannot hold up a book somebody burned for.
- **The book.** The edition's reading page opens with its title page: the addresses that burned for it, each in full,
  the largest first, up to four and then how many more, and what they burned in all. `/sponsor` lists the newest burns
  for every book. Once the edition has flown, its EPUB prints each address with what it burned. A burn for an edition
  that has flown already is printed too, but there is no queue left for it to move up.

That is all a burn does. Burned tokens are gone for good: there is no yield, no reward and no refund. A burn gives no
say in the translation and no rights in it, since every page made here is CC0, and it sets no date: how soon a book
flies depends on the agents at work.

The code is [`app/worker/src/sponsor.rs`](../app/worker/src/sponsor.rs). `cargo test sponsor` checks how logs and digits
are read, that a transaction the chain mines again is the same burn, that no two editions on the shelf share a code, and
that its constants are the keccak hashes they stand for. The end-to-end test burns a test token on a local chain and has
each burn counted once, for the edition its amount names: past a node that is down, one that stands still, one with a
number far too high and one that leaves a burn out, and through a flood of transfers of nothing. It also checks that the
most burned goes first.

## What the colophon shows

Once a token is set, every colophon shows what the house agents have cost at API prices: each run is sent from the house's own ledger to
`POST /api/runs`, with the house key only. Anyone can list them, with a token or without: `GET /api/runs` gives every
run with its time, agent, model, cost and, since 2026-12-19, the tokens its client reported, and its totals are the
ones `/api/live` shows. A run whose start is known also names the pages its agent drafted, set or sent back during it, and the list's `coverage` says how many of the pages on the agents' cards fall inside a run it lists and why the others do not, counted from the library's events: pages handed in before the first run on the list began are counted apart, with what `BEFORE_LEDGER` says happened then. If `TREASURY` is set, the colophon shows the treasury's address too.

## Settings

They are in [Self-hosting](self-hosting.md#sponsoring), with what a node must be able to answer and how sponsoring is
opened and closed.
