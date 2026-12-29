// Shop & Auctions – shared cluster market for ARK: Survival Ascended (Cloudflare Worker + D1).
// One Worker per cluster. Bindings: D1 database "DB", secret "SHOP_KEY" (same key goes into the mod's admin panel).
//
// Protocol (made for Blueprint string functions, no JSON):
//   every request needs the header  X-Shop-Key: <SHOP_KEY>
//   answer: first line "OK" or "OK|value…", or "ERR|CODE|message"; further lines = records, fields separated by "|"
//   POST bodies: fields separated by "|" in a fixed order (the item blob is always the LAST field)
//
// Endpoints
//   GET  /ping                                   OK|shopauctions|<version>|<unix time>
//   GET  /listings?kind=shop|auction&after=<id>&limit=<n>
//                                                OK|<count>  then rows: id|kind|seller|seller_name|server|category|
//                                                item_name|item_info|qty|price|price_item|cur_bid|bidder_name|ends_at|per_unit|sales_n|sales_avg|sales_last (player trades of the last 30 days, price per piece)
//   Price in items: price_item = "<item class path>;<display name>", price = amount of that item (whole number).
//   The buyer's/bidder's server takes the items and names their class as last field of /buy and /bid; sellers and
//   outbid bidders get mailbox entries of type "items" (amount = count, item_name = display name, blob = class path).
//   Price per piece: list with kind "shopunit" (stored as kind "shop", per_unit 1, price = per piece, qty = available).
//   Buyers send the amount as 6th field of /buy; the mailbox entry then carries the amount (item amount > 0 = quantity).
//   GET  /mine?player=<id>                       same rows, the player's open listings
//   POST /list      kind|seller|seller_name|server|category|item_name|item_info|qty|price|price_item|hours|request_id|
//                   [classes|]item_blob          OK|<listing id>  /  ERR|BLOCKED (trade blacklist)
//                   classes (optional) = class paths of the item and of a creature inside it, separated by ","
//   GET  /blacklist                              OK|<message for the admin: count + names>
//   POST /blacklist path|name|admin              OK|<message>  (blocks the class path cluster-wide, or allows it again)
//   POST /blacklist/clear admin                  OK|<message>
//   POST /buy       listing_id|buyer|buyer_name|request_id|max_price[|amount]  OK|<listing id>|<total price>|<seller id>|<seller name>|
//                                                                    <item name>|<amount>|<currency> (for the server log)   (item -> buyer mailbox,
//                                                                    coins -> seller mailbox)  /  ERR|SOLD …
//   POST /bid       listing_id|bidder|bidder_name|amount|request_id OK|<amount>|<id>|<seller id>|<seller name>|<item>|<currency>
//                                                                    (old bid -> old bidder mailbox) / ERR|…
//   POST /withdraw  listing_id|seller|request_id                    OK (item -> seller mailbox) / ERR|…
//   GET  /settle                                 OK|<n>  finishes ended auctions (also runs every 5 min by cron)
//   GET  /mailbox?player=<id>                    OK|<count> then rows: mail_id|type|amount|item_name|note|created
//   POST /claim     mail_id|player|server[|request_id]              OK|type|amount|item_name|item_blob / ERR|CLAIMED
//                   with request_id: the same request always gets the same answer (lost answers can be fetched again)
//   GET  /stats                                  OK|open listings|open auctions|unclaimed mail
// Buy requests ("I pay X coins for N of this item"; coins only, items without stats)
//   POST /want        player|name|server|item_class|item_name|category|qty|price|request_id   OK|<id>  (the game took the coins first)
//   POST /want/fill   id|filler|filler_name|server|request_id   OK|id|price|requester|requester_name|item_name|qty
//                     (the game took the items first; items -> requester mailbox as type "items", coins -> filler mailbox)
//   POST /want/cancel id|player|request_id                       OK (coins back to the mailbox); open requests run out after 14 days
//   GET  /wants?limit=<n>  /  GET /wants/mine?player=<id>        OK|<n> then rows in the listing format (kind "want",
//                                                                seller = requester, price = total) + item_cls as field 18
//   GET  /economy                                OK|<one-line overview for admins: coins, richest, trades 24 h / 7 days>
//   GET  /notice?player=<id>                     OK|unclaimed mail|sold|outbid|auctions won|returned (login notice)
// Version 5
//   Listing rows carry item_cls (first class of the optional classes field of /list) as field 19 (icons in the game).
//   Auctions with a buy now price: /list field "hours" = "<hours>;<buy now price>"; listing rows carry buy_now as field 18;
//   POST /buy on such an auction buys it at the buy now price (the highest bidder gets the bid back + a notice).
//   In-game notices (outbid): POST /online server|ids|1  ->  extra rows 0|player|msg|0|0|0|text (the game shows the text)
//   GET  /history?player=<id>&days=30            OK|<n> then rows: created|kind|role (bought/sold)|item_name|qty|price|currency|other
//        (&fmt=market: rows in the listing format, kind "hist", for the game's market window; same for /adminlog, kind "log")
//   POST /trade/log  kind (admin/wheel/buyback)|player|name|item_name|qty|price|currency|request_id   (the game reports purchases)
//   GET  /adminlog?limit=100                     OK|<n> then rows: created|text (newest trades + Discord admin coin changes)
//   GET  /adminshop/servers                      OK|<n> then rows: server|entries   (maps with an admin shop list)
//   GET  /adminshop/export?server=<name>         OK|<n> then rows: price|name|descr  (copy the list of another map)
// Version 6: lottery (one pot for the whole cluster)
//   GET  /lotto?player=<id>                      OK|on|status|round|ends_at|pot|ticket_price|tickets|my_tickets|players|auto|hours|base|
//                                                last_winner_name|last_pot|last_tickets|last_at|now     (status open / idle)
//        (&fmt=market: rows in the listing format for the game's market window: first row kind "lotto" (id = round,
//         seller = status, category = lottery on 1/0, seller_name = last result text, item_info = info text, qty = my tickets, price = pot,
//         cur_bid = ticket price, bidder_name = auto 1/0, ends_at, per_unit = all tickets, sales_n = players,
//         sales_avg = hours, sales_last = base, buy_now = now), then one row per player kind "lottop" (qty = tickets,
//         seller_name = "N tickets", price = chance in %, price_item ";%"), most tickets first)
//   POST /lotto/buy   player|name|server|count|ticket_price|request_id   (the game took count x price coins first)
//                     OK|round|my_tickets|pot|all_tickets  /  ERR|OFF|… ERR|PRICE|… ERR|ENDED|… (the game refunds)
//   POST /lotto/admin admin|op|value|request_id   op: hours (1-720) | base (jackpot from the admin, coins) | price (ticket)
//                     | auto (1 = a new round starts after every draw, 0 = the admin starts every round) | start (= lottery ON) | stop (= lottery OFF)
//                     (cancels the round, tickets are refunded to the mailbox) | draw (draw now)   ->  OK|<message>
//   Every ticket adds its price to the running pot. When the time is up (checked every 5 minutes and on requests) one
//   ticket is drawn at random: the winner gets the whole pot in the mailbox (type coins) + an in-game notice.
//   Discord: event "lotto_win" (in the default list), "lotto_start" (optional).
// Version 7: Discord slash commands without an own bot server (Discord "Interactions Endpoint URL" = <worker>/discord)
//   Worker variables: DISCORD_PUBLIC_KEY (Text), DISCORD_APP_ID (Text), DISCORD_BOT_TOKEN (Secret, only used to register
//   the commands - the timer does that by itself). Commands: /link /unlink /balance /offers /auctions /shop /buy /buyoffer /bid
//   (answers are only visible to the player). Discord users are linked to an ARK character with a code from the game:
//   POST /link/code  player|name   OK|<code> (6 letters, valid 10 minutes; the player types /link <code> in Discord)
//   GET  /discord/links?player=<id>  OK|<n> then rows discord_id|name|created (admin check in the game)
//   Purchases use the same logic as /bot/buy (offline: paid from the database, item in the mailbox; online: the game runs it).
//   Announcements of new offers / auctions show the number (#id) and the command to buy or bid.
// Version 8: one lucky wheel for the whole cluster
//   POST /wheel/set  first line on(1/0)|price|wait_minutes, then one line per prize "Art~~Value~~Weight~~Name"
//                    (Art C = coins, Value = amount; Art I = admin shop description) -> OK|<version>
//                    A game server sends this after every admin change of its wheel.
//   GET  /wheel      OK|on|price|wait_minutes|version|<n> then the prize lines (game servers take this over when
//                    the version is newer than their own; the /online answer carries the version as 4th header field)
//   Discord: /wheel (prizes, chances, price, your wait time) and /spin (only while the player is NOT in the game:
//   coins are taken from the database, the prize goes to the mailbox; wait time key "WHEEL" in the cooldown table,
//   the game reports its spins with the same key, so the wait time counts everywhere).
//
// Coins in the database (only when a backend is linked; the game keeps a copy in the player's ARK cloud data)
//   While a player is online the game is in charge and sends every change as a booking (/coins/delta). When the player
//   logs in, the game first sends bookings it could not send yet, then calls /coins/sync and takes the database balance.
//   While a player is offline, the Discord bot can spend coins directly in the database (/bot/buy).
//   GET  /coins?player=<id>                      OK|balance|name|online 0/1|server
//   POST /coins/sync  player|name|cloud_balance|server              OK|balance|cooldowns ("key=free_at,…", same format as the game)
//                     (creates the account from the cloud balance the first time)
//   POST /coins/delta player|name|delta|reason|request_id[|cd_key|cd_free_at]   OK|balance
//   POST /online      server|id,id,…             heartbeat of a server (players online there)
//                     OK|<n>|<lottery on 1/0> (version 6)|<wheel version>|<wheel when yours is older> (version 8) then rows
//                     body version 8: server|ids|1|<your wheel version>|<your changed wheel, else empty>: order_id|player|kind|ref|amount|cost|text  (Discord orders for players on this server)
//   POST /orders/paid order_id|request_id        the game took <cost> coins: deliver -> OK|<text> or ERR|... (then the game refunds)
//   POST /orders/done order_id|0|text            the game could not run the order (e.g. not enough coins)
// Admin shop with fixed IDs (cluster-wide when a backend is linked)
//   GET  /adminshop                              OK|<n> then rows: id|name|category|price|cooldown_min|cd_key|descr
//   POST /adminshop/sync   first line: server name; then one line per entry: price|name|descr
//                          OK|<entries>|<removed>   (the server's own list; an unchanged entry keeps its ID; the bot sees
//                          an entry sold on several maps only once)
//   Mailbox type "adminshop": amount = count, item_name = name, blob = descr (the game builds the item when claimed).
// Discord bot (same key)
//   GET  /bot/shop                               OK|<n> then rows: id|name|category|price|cooldown_min
//   POST /bot/buy  player|kind|ref|amount|request_id   kind = admin (ref = admin shop id) or shop (ref = listing id)
//                  OK|DONE|<text>|<balance>  (player offline: paid from the database, item in the mailbox)
//                  OK|QUEUED|<order_id>      (player online: the game runs it within about a minute)
//   POST /bot/buy  player|bid|auction_id|amount|request_id  (or POST /bot/bid player|auction_id|amount|request_id)
//                  bid in an auction (coins only); outbid bidders get their coins back in the mailbox
//   POST /bot/coins player|give/take/set|amount|request_id   ADMIN ONLY (the bot must check its admin role!)
//                  OK|DONE|<text>|<balance> (offline, changed in the database) / OK|QUEUED|<order_id> (online, the game does it)
//   GET  /bot/order?id=<order_id>               OK|status (open, running, done, failed)|text
//   GET  /trades?player=<id>&limit=<n>           OK|<n> then rows: id|kind|ref|buyer|buyer_name|seller|seller_name|
//                                                item_name|qty|price|currency|source|created
// Version 8r (backend build, game protocol unchanged)
//   /coins/delta: a negative delta never brings accounts.coins below 0. Checked in the same batch as the booking:
//     refused -> nothing booked, no ledger row, no wait time (cd_key) written, answer ERR|NOCOINS|<database balance>
//     (balance formatted like OK|balance, e.g. 29 or 12.5). The same request_id always gets the same answer again.
//     Positive deltas are booked as before. A missing account is created with 0 (so a first negative delta is refused).
//   /online: header field index 8 (counting "OK" as index 0 when the first line is split on "|") = database balances
//     of the players in the request list: "id=balance,id=balance" (only players with an account; empty if none).
//     Only for game versions that send the 6th body field (cluster settings version, cfgIhr) - exactly like index 7
//     (online players of the cluster). Header layout for those versions:
//     0 OK | 1 rows | 2 lottery on | 3 wheel version | 4 wheel (when yours is older) | 5 settings version |
//     6 settings (when yours are older) | 7 online players "id^^name^^map@@…" | 8 balances "id=balance,…" (8r)
//   Admin shop rows: last sync per server (table adminshop_sync). /adminshop, /bot/shop, /adminshop/servers, the read
//     API (adminshop), ShopSettings maps/init and Discord purchases only use rows of servers that synced within 7 days.
//     Console: ShopAdminShop db list | db remove <id> (dry=1 only shows what would happen).
//   Minimum prices: dino rule per creature blueprint (ShopMarket minprice dino <Blueprint> <coins per level>) and
//   POST /admin/minprice/import (shop key): lines "<Blueprint> <coins>" | "dino <Blueprint> <coins per level>" |
//     "category <Category> <coins> [quality]" | "global <coins>" (coins 0 = remove the rule), optional first line "dry=1",
//     up to 5000 lines -> OK|<added/changed>|<errors>[|dry] then up to 20 error lines "line <n>: <message>".

const VERSION = "8";   // game protocol version (do not change)
const BUILD = "9c";   // backend build shown to admins   // version 8r: new table adminshop_sync (migrate() runs once per build)   // 8f: read API + numbers/maps in announcements (game protocol unchanged)
const AUCTION_HOURS = [6, 12, 24, 72, 168];
const WANT_DAYS = 14;            // buy requests run out after this (coins back to the mailbox)
const WANT_MAX = 20;             // open buy requests per player
// A buy request as a listing row (kind "want"): seller = requester, price = total coins, item_cls as last field.
// version 8u: optional requirement of a buy request: "L<n>" = creature at least level n, "Q<n>" = item at least quality n (0-5)
const WANT_Q = ["Primitive", "Ramshackle", "Apprentice", "Journeyman", "Mastercraft", "Ascendant"];
const wantReq = (r) => { r = String(r || "").trim().toUpperCase(); const m = /^([LQ])(\d{1,4})$/.exec(r); if (!m) return "";
  return m[1] === "L" ? (num(m[2]) >= 1 ? "L" + num(m[2]) : "") : (num(m[2]) <= 5 ? "Q" + num(m[2]) : ""); };
const wantReqText = (r) => !r ? "" : r[0] === "L" ? `level ${r.slice(1)} or higher` : r === "Q0" ? "any quality" : `${WANT_Q[num(r.slice(1))]} or better`;
const WANT_ROW = (w) => ({ id: w.id, kind: "want", seller: w.player, seller_name: w.player_name, server: w.server, category: w.category,
  item_name: w.item_name, item_info: `Buy request: ${clean(w.player_name)} pays ${w.price} coins for ${w.qty} x ${clean(w.item_name)}${w.req ? " (" + wantReqText(w.req) + ")" : ""}`,
  qty: w.qty, price: w.price, price_item: "", cur_bid: 0, bidder_name: "", ends_at: w.ends_at, per_unit: 0,
  sales_n: 0, sales_avg: 0, sales_last: 0, item_cls: w.item_cls, icon: w.item_cls, req: w.req || "" });   // 8v: field 19 = class for the icon, field 20 req (L<level>/Q<quality>) -> fill with the real item

const ok = (...f) => new Response(["OK", ...f].join("|"), { headers: { "content-type": "text/plain; charset=utf-8" } });
const err = (code, msg, status = 200) =>
  new Response(`ERR|${code}|${msg}`, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
const now = () => Math.floor(Date.now() / 1000);
const clean = (v) => String(v ?? "").replace(/[|\r\n]/g, " ").slice(0, 500);
const num = (v, d = 0) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? d : Number(v));

function rows(list, cols, extra = [], roh = "", nach = [], rohs = []) {   // roh: header field without the 500 character limit (version 8: wheel); nach + rohs: fields after it (8e, always present)
  const rohF = roh || nach.length ? "|" + String(roh || "").replace(/[|\r\n]/g, " ") : "";
  const roh2F = rohs.map((x) => "|" + String(x || "").replace(/[|\r\n]/g, " ")).join("");
  return new Response(["OK|" + list.length + extra.map((x) => "|" + clean(x)).join("") + rohF + nach.map((x) => "|" + clean(x)).join("") + roh2F, ...list.map((r) => cols.map((c) => clean(r[c])).join("|"))].join("\n"),
    { headers: { "content-type": "text/plain; charset=utf-8" } });
}

const LISTING_COLS = ["id", "kind", "seller", "seller_name", "server", "category", "item_name", "item_info", "qty",
  "price", "price_item", "cur_bid", "bidder_name", "ends_at", "per_unit"];
const LISTING_SEL = [...LISTING_COLS, "buy_now", "item_cls"].join(",");   // version 5: buy_now (field 18) and item_cls (field 19, for icons) after the price statistics

// Older databases have no per_unit column yet: add it once (ignored if it already exists).
let migrated = false;
let letztesSettle = 0;
async function migrate(env) {
  if (migrated) return;
  // version 8p: the table check runs once per backend build (before: ~45 queries in every new worker instance)
  try { const sv = await env.DB.prepare("SELECT v FROM kv WHERE k='schema'").first(); if (sv && sv.v === BUILD) { migrated = true; return; } } catch (e) { /* new database */ }
  // All tables are created here (a new database needs no console step); an update only needs the new worker.js.
  for (const sql of NEW_TABLES) await env.DB.prepare(sql).run();
  try { await env.DB.prepare("ALTER TABLE listings ADD COLUMN per_unit INTEGER NOT NULL DEFAULT 0").run(); } catch (e) { /* exists */ }
  try { await env.DB.prepare("ALTER TABLE adminshop ADD COLUMN server TEXT NOT NULL DEFAULT ''").run(); } catch (e) { /* exists */ }
  try { await env.DB.prepare("ALTER TABLE wants ADD COLUMN category TEXT NOT NULL DEFAULT ''").run(); } catch (e) { /* exists */ }
  try { await env.DB.prepare("ALTER TABLE wants ADD COLUMN req TEXT NOT NULL DEFAULT ''").run(); } catch (e) { /* exists (version 8u) */ }
  try { await env.DB.prepare("ALTER TABLE accounts ADD COLUMN fresh INTEGER NOT NULL DEFAULT 0").run(); } catch (e) { /* exists (version 8w) */ }
  try { await env.DB.prepare("ALTER TABLE listings ADD COLUMN buy_now REAL NOT NULL DEFAULT 0").run(); } catch (e) { /* exists */ }
  try { await env.DB.prepare("ALTER TABLE listings ADD COLUMN item_cls TEXT NOT NULL DEFAULT ''").run(); } catch (e) { /* exists */ }
  // version 8r: servers that already have active admin shop rows count as synced now (nothing disappears right after
  // the update; a server that never syncs again drops out of the lists after ADMINSHOP_FRISCH)
  await env.DB.prepare("INSERT OR IGNORE INTO adminshop_sync(server, synced) SELECT server, ? FROM adminshop WHERE active=1 GROUP BY server").bind(now()).run();
  await env.DB.prepare("INSERT INTO kv(k,v) VALUES('schema',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(BUILD).run();
  migrated = true;
}
const NEW_TABLES = [
  "CREATE TABLE IF NOT EXISTS wants (id INTEGER PRIMARY KEY AUTOINCREMENT, player TEXT NOT NULL, player_name TEXT NOT NULL DEFAULT '', server TEXT NOT NULL DEFAULT '', item_cls TEXT NOT NULL, item_name TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '', qty INTEGER NOT NULL DEFAULT 1, price REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'open', filler TEXT NOT NULL DEFAULT '', filler_name TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, ends_at INTEGER NOT NULL DEFAULT 0)",
  "CREATE INDEX IF NOT EXISTS idx_wants_open ON wants(status, id)",
  "CREATE TABLE IF NOT EXISTS listings (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, seller TEXT NOT NULL, seller_name TEXT NOT NULL DEFAULT '', server TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '', item_name TEXT NOT NULL DEFAULT '', item_info TEXT NOT NULL DEFAULT '', item_blob TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 1, price REAL NOT NULL DEFAULT 0, price_item TEXT NOT NULL DEFAULT '', cur_bid REAL NOT NULL DEFAULT 0, bidder TEXT NOT NULL DEFAULT '', bidder_name TEXT NOT NULL DEFAULT '', ends_at INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'open', buyer TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, per_unit INTEGER NOT NULL DEFAULT 0)",
  "CREATE INDEX IF NOT EXISTS idx_listings_open ON listings(status, kind, id)",
  "CREATE INDEX IF NOT EXISTS idx_listings_seller ON listings(seller, status)",
  "CREATE TABLE IF NOT EXISTS mailbox (id INTEGER PRIMARY KEY AUTOINCREMENT, player TEXT NOT NULL, type TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0, item_name TEXT NOT NULL DEFAULT '', item_blob TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, claimed INTEGER NOT NULL DEFAULT 0, claimed_at INTEGER NOT NULL DEFAULT 0, claimed_on TEXT NOT NULL DEFAULT '')",
  "CREATE INDEX IF NOT EXISTS idx_mailbox_player ON mailbox(player, claimed)",
  "CREATE TABLE IF NOT EXISTS blacklist (path TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', added_by TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS requests (request_id TEXT PRIMARY KEY, answer TEXT NOT NULL, created INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS accounts (player TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', coins REAL NOT NULL DEFAULT 0, updated INTEGER NOT NULL DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, player TEXT NOT NULL, delta REAL NOT NULL, balance REAL NOT NULL, reason TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS idx_ledger_player ON ledger(player, id)",
  "CREATE INDEX IF NOT EXISTS idx_requests_created ON requests(created)",   // version 8x: the clean-up read the whole table (~30 million rows a day)
  "CREATE TABLE IF NOT EXISTS online (player TEXT PRIMARY KEY, server TEXT NOT NULL DEFAULT '', seen INTEGER NOT NULL DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS cooldowns (player TEXT NOT NULL, cd_key TEXT NOT NULL, free_at INTEGER NOT NULL, PRIMARY KEY(player, cd_key))",
  "CREATE TABLE IF NOT EXISTS contract_claims (contract TEXT PRIMARY KEY, player TEXT NOT NULL, player_name TEXT NOT NULL DEFAULT '', server TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL DEFAULT 0)",   // version 9a
  "CREATE TABLE IF NOT EXISTS server_cfg (server TEXT PRIMARY KEY, cfg_version INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL DEFAULT 0)",   // version 8t
  "CREATE TABLE IF NOT EXISTS adminshop_cat (descr TEXT PRIMARY KEY, category TEXT NOT NULL, created INTEGER NOT NULL DEFAULT 0)",   // version 8s
  "CREATE TABLE IF NOT EXISTS adminshop (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT '', descr TEXT NOT NULL, price REAL NOT NULL DEFAULT 0, cooldown_min INTEGER NOT NULL DEFAULT 0, cd_key TEXT NOT NULL DEFAULT '', server TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, player TEXT NOT NULL, kind TEXT NOT NULL, ref INTEGER NOT NULL, amount INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'open', result TEXT NOT NULL DEFAULT '', server TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, picked_at INTEGER NOT NULL DEFAULT 0, done_at INTEGER NOT NULL DEFAULT 0)",
  "CREATE INDEX IF NOT EXISTS idx_orders_open ON orders(status, player)",
  "CREATE TABLE IF NOT EXISTS trades (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, ref INTEGER NOT NULL DEFAULT 0, buyer TEXT NOT NULL, buyer_name TEXT NOT NULL DEFAULT '', seller TEXT NOT NULL DEFAULT '', seller_name TEXT NOT NULL DEFAULT '', item_name TEXT NOT NULL DEFAULT '', qty INTEGER NOT NULL DEFAULT 1, price REAL NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'coins', source TEXT NOT NULL DEFAULT 'game', created INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS idx_trades_buyer ON trades(buyer, id)",
  "CREATE INDEX IF NOT EXISTS idx_trades_seller ON trades(seller, id)",
  "CREATE TABLE IF NOT EXISTS notices (id INTEGER PRIMARY KEY AUTOINCREMENT, player TEXT NOT NULL, text TEXT NOT NULL, created INTEGER NOT NULL, delivered INTEGER NOT NULL DEFAULT 0)",
  "CREATE INDEX IF NOT EXISTS idx_notices_open ON notices(delivered, player)",
  "CREATE TABLE IF NOT EXISTS lotto (id INTEGER PRIMARY KEY, on_ INTEGER NOT NULL DEFAULT 0, auto INTEGER NOT NULL DEFAULT 1, hours REAL NOT NULL DEFAULT 24, base REAL NOT NULL DEFAULT 0, price REAL NOT NULL DEFAULT 10, round INTEGER NOT NULL DEFAULT 0, ends_at INTEGER NOT NULL DEFAULT 0, pot REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'idle', last_winner TEXT NOT NULL DEFAULT '', last_name TEXT NOT NULL DEFAULT '', last_pot REAL NOT NULL DEFAULT 0, last_tickets INTEGER NOT NULL DEFAULT 0, last_all INTEGER NOT NULL DEFAULT 0, last_at INTEGER NOT NULL DEFAULT 0, last_round INTEGER NOT NULL DEFAULT 0)",
  "INSERT OR IGNORE INTO lotto(id) VALUES(1)",
  "CREATE TABLE IF NOT EXISTS discord_links (discord_id TEXT PRIMARY KEY, player TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', dname TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS link_codes (code TEXT PRIMARY KEY, player TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', expires INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL DEFAULT '')",
  "CREATE TABLE IF NOT EXISTS wheel (id INTEGER PRIMARY KEY, on_ INTEGER NOT NULL DEFAULT 0, price REAL NOT NULL DEFAULT 0, pause REAL NOT NULL DEFAULT 0, prizes TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 0)",
  "INSERT OR IGNORE INTO wheel(id) VALUES(1)",
  // version 8e: settings of the whole cluster (admin shop list, discounts, weekly limits, modules, currency, rewards, language)
  "CREATE TABLE IF NOT EXISTS cluster_cfg (id INTEGER PRIMARY KEY, data TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 0)",
  "INSERT OR IGNORE INTO cluster_cfg(id) VALUES(1)",
  "CREATE INDEX IF NOT EXISTS adminshop_server ON adminshop(server, active)",
  "CREATE INDEX IF NOT EXISTS online_seen ON online(seen)",
  "CREATE INDEX IF NOT EXISTS notices_created ON notices(created)",
  "CREATE TABLE IF NOT EXISTS minprice (k TEXT PRIMARY KEY, coins REAL NOT NULL DEFAULT 0, name TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS rcon_log (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL DEFAULT '', sender TEXT NOT NULL DEFAULT '', command TEXT NOT NULL DEFAULT '', answer TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS rcon_log_order ON rcon_log(order_id)",
  "CREATE TABLE IF NOT EXISTS as_sold (def TEXT NOT NULL, week INTEGER NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(def, week))",
  "CREATE TABLE IF NOT EXISTS bids (id INTEGER PRIMARY KEY AUTOINCREMENT, listing INTEGER NOT NULL, player TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', amount REAL NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'game', created INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS bids_listing ON bids(listing, id)",
  // version 8r: last /adminshop/sync per server (rows of servers that stopped syncing are hidden after 7 days)
  "CREATE TABLE IF NOT EXISTS adminshop_sync (server TEXT PRIMARY KEY, synced INTEGER NOT NULL DEFAULT 0)",
  "CREATE INDEX IF NOT EXISTS trades_kind ON trades(kind, id)",
  "CREATE TABLE IF NOT EXISTS lotto_tickets (round INTEGER NOT NULL, player TEXT NOT NULL, player_name TEXT NOT NULL DEFAULT '', server TEXT NOT NULL DEFAULT '', n INTEGER NOT NULL DEFAULT 0, paid REAL NOT NULL DEFAULT 0, PRIMARY KEY(round, player))",
];
// In-game notice for a player (shown on whatever map they are on; version 5). Only after a successful previous statement.
function notiz(env, player, text, t) {
  return env.DB.prepare("INSERT INTO notices(player,text,created) SELECT ?, ?, ? WHERE changes()=1 AND ?<>''").bind(player || "", clean(text), t, player || "");
}
const ueberbotenText = (a, neu) => `You were outbid on ${clean(a.item_name)} (auction #${a.id})${neu ? ": " + neu : ""}. Your bid of ${a.cur_bid} ${waehrung(a)} is back in your mailbox.`;
const ONLINE_SECONDS = 150;      // a player counts as online this long after the last heartbeat of a server
const ORDER_TIMEOUT = 600;       // an order the game picked up but never reported counts as failed after this

// Version 5: rows in the listing format for the game's market window (history / admin log), fields 0-19.
const MARKT_COLS = () => [...LISTING_COLS, ...STATS_COLS, "buy_now", "item_cls"];
const zeit = (u) => new Date(num(u) * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";
const alsMarktZeile = (x) => ({ id: x.id, kind: "hist", seller: "", seller_name: `${x.role === "bought" ? "Bought from" : "Sold to"} ${x.other || "?"}`, server: zeit(x.created), category: "", item_name: x.item_name,
  item_info: `${x.role === "bought" ? "Bought from" : "Sold to"} ${x.other || "?"} - ${zeit(x.created)} (${x.kind})`, qty: x.qty, price: x.price,
  price_item: x.currency && x.currency !== "coins" ? ";" + x.currency : "", cur_bid: 0, bidder_name: "", ends_at: 0, per_unit: 0,
  sales_n: 0, sales_avg: 0, sales_last: 0, buy_now: 0, item_cls: "" });
function trade(env, x, t) {
  return env.DB.prepare("INSERT INTO trades(kind,ref,buyer,buyer_name,seller,seller_name,item_name,qty,price,currency,source,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(x.kind, num(x.ref), x.buyer || "", clean(x.buyer_name), x.seller || "", clean(x.seller_name), clean(x.item_name),
      Math.max(1, num(x.qty, 1)), num(x.price), x.currency || "coins", x.source || "game", t);
}
async function balance(env, player) {
  const a = await env.DB.prepare("SELECT coins FROM accounts WHERE player=?").bind(player).first();
  return a ? round2(a.coins) : null;
}
async function istOnline(env, player, t) {
  const o = await env.DB.prepare("SELECT server, seen FROM online WHERE player=?").bind(player).first();
  return o && o.seen > t - ONLINE_SECONDS ? o.server : "";
}
// Coins abziehen (nur wenn genug da ist). Gibt true/false.
async function abziehen(env, player, cost, reason, source, t) {
  const r = await env.DB.prepare("UPDATE accounts SET coins=coins-?, updated=? WHERE player=? AND coins>=?").bind(cost, t, player, cost - 0.0001).run();
  if (r.meta.changes !== 1) return false;
  await env.DB.prepare("INSERT INTO ledger(player,delta,balance,reason,source,created) SELECT ?, ?, coins, ?, ?, ? FROM accounts WHERE player=?")
    .bind(player, -cost, clean(reason), source, t, player).run();
  return true;
}
async function erstatten(env, player, cost, reason, t) {
  await env.DB.prepare("UPDATE accounts SET coins=coins+?, updated=? WHERE player=?").bind(cost, t, player).run();
  await env.DB.prepare("INSERT INTO ledger(player,delta,balance,reason,source,created) SELECT ?, ?, coins, ?, 'refund', ? FROM accounts WHERE player=?")
    .bind(player, cost, clean(reason), t, player).run();
}
const round2 = (x) => Math.round(x * 100) / 100;
// version 8r: admin shop rows only count while their server still syncs (bind the cut-off time: t - ADMINSHOP_FRISCH)
const ADMINSHOP_FRISCH = 7 * 86400;
const AS_FRISCH_SQL = "server IN (SELECT server FROM adminshop_sync WHERE synced>?)";
const woche = (t) => Math.floor((t - 4 * 86400) / (7 * 86400));   // version 8e: same week number as the game (ShopWoche)
// version 8e: cluster settings. Lines: M|… W|… S|… L|… SP|… A|price|name|def  R|rabatt-info  X|def~~limit
async function cfgSpeichern(env, zeilen, t) {
  zeilen = zeilen.map((z) => String(z).replace(/[\r\n]/g, "")).filter(Boolean).slice(0, 3000);
  if (!zeilen.some((z) => z.startsWith("M|"))) return 0;
  const alt = await env.DB.prepare("SELECT version FROM cluster_cfg WHERE id=1").first();
  const v = Math.max(num(alt && alt.version) + 1, t);
  await env.DB.prepare("INSERT INTO cluster_cfg(id,data,version) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, version=excluded.version")
    .bind(zeilen.join("\n"), v).run();
  return v;
}
async function cfgText(env, t) {   // settings + sold amounts of this week, for the heartbeat ("|" -> "#~#", lines with "@@")
  const c = await env.DB.prepare("SELECT data FROM cluster_cfg WHERE id=1").first();
  const so = (await env.DB.prepare("SELECT def, n FROM as_sold WHERE week=?").bind(woche(t)).all()).results;
  const zeilen = [...String((c && c.data) || "").split("\n").filter(Boolean), ...so.map((x) => `Y|${x.def}~~${x.n}`)];
  return zeilen.join("@@").split("|").join("#~#");
}
async function verkaeufeBuchen(env, text, t) {   // "rid^^week^^n^^def" with "@@" - every rid only once
  let neu = 0;
  for (const e of String(text).split("@@").slice(0, 200)) {
    const [rid = "", wo = "", n = "", def = ""] = e.split("^^");
    if (!rid || !def || await remembered(env, "sale-" + rid)) continue;
    await env.DB.prepare("INSERT INTO as_sold(def,week,n) VALUES(?,?,?) ON CONFLICT(def,week) DO UPDATE SET n=n+excluded.n")
      .bind(def.split("#~#").join("|"), Math.floor(num(wo)), Math.max(1, Math.floor(num(n, 1)))).run();
    await remember(env, "sale-" + rid, ok(1)); neu++;
  }
  if (neu) {
    const alt = await env.DB.prepare("SELECT version FROM cluster_cfg WHERE id=1").first();
    await env.DB.prepare("UPDATE cluster_cfg SET version=? WHERE id=1").bind(Math.max(num(alt && alt.version) + 1, t)).run();
    await env.DB.prepare("DELETE FROM as_sold WHERE week<?").bind(woche(t) - 4).run();
  }
  return neu;
}
const preisItem = (l) => { const [cls = "", name = ""] = String(l.price_item || "").split(";"); return { cls, name: name || cls }; };
// Discord announcements (optional): Worker variables DISCORD_WEBHOOK (secret, the channel's webhook URL) and
// DISCORD_EVENTS (comma list, default "new_auction,auction_end,sale,new_want,lotto_win"; also possible: new_offer, new_bid, lotto_start).
// Collected during a request and sent afterwards in the background (the game never waits for Discord).
let ANSAGEN = [];
const DC = (v) => clean(v).replace(/@/g, "@​").replace(/[*_~`>]/g, "");
function ansage(env, art, text, server = "") {
  const map = String(server).normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g,"");
  const route = map.includes("astraeos") ? "ASTRAEOS" : map.includes("dragontopia") ? "DRAGONTOPIA" : (map.includes("ragnarok") || map.includes("ragnarock") || map.includes("primalchaos") || map.includes("nagnarok") || map.includes("nagnarock")) ? "RAGNAROK" : "DEFAULT";
  const url = route === "DEFAULT" ? env.DISCORD_WEBHOOK : env["DISCORD_WEBHOOK_"+route];
  const ev = String(env.DISCORD_EVENTS || "new_auction,auction_end,sale,new_want,lotto_win").split(",").map(x => x.trim());
  if (!ev.includes(art)) return;
  if (url) ANSAGEN.push({text,url,route,art});
  else console.log("[MARKET_WEBHOOK] no route", route, art, String(server).slice(0,100));
}
async function ansagenSenden(env) {
  const q = ANSAGEN.splice(0);
  for (const {text,url,route,art} of q) {
    try {
      const response = await fetch(url, {method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({content:text.slice(0,1900),allowed_mentions:{parse:[]}})});
      console.log("[MARKET_WEBHOOK]", route, art, response.status);
    } catch (e) { console.log("[MARKET_WEBHOOK] delivery failed", route, art); }
  }
}
const waehrung = (l) => (preisItem(l).cls ? preisItem(l).name : "coins");

// Price overview: player trades of the last 30 days per item name + currency (price per piece).
const STATS_COLS = ["sales_n", "sales_avg", "sales_last"];
async function mitStats(env, list, t) {
  const namen = [...new Set(list.map((l) => l.item_name))].slice(0, 90);   // D1: at most 100 values per query
  if (!namen.length) return list;
  const r = await env.DB.prepare(`SELECT id, item_name, currency, price, qty FROM trades WHERE kind IN ('shop','auction','want') AND created>?
      AND item_name IN (${namen.map(() => "?").join(",")}) ORDER BY id DESC LIMIT 3000`).bind(t - 30 * 86400, ...namen).all();
  const st = new Map();
  for (const x of r.results) {
    const k = x.item_name + "" + x.currency, pp = num(x.price) / Math.max(1, num(x.qty, 1));
    const e = st.get(k) || { n: 0, sum: 0, last: pp };
    e.n += 1; e.sum += pp; st.set(k, e);
  }
  return list.map((l) => {
    const pi = preisItem(l), e = st.get(l.item_name + "" + (pi.cls ? pi.name : "coins"));
    return e ? { ...l, sales_n: e.n, sales_avg: round2(e.sum / e.n), sales_last: round2(e.last) } : { ...l, sales_n: 0, sales_avg: 0, sales_last: 0 };
  });
}
// Zahlung an jemanden ins Postfach (Coins oder Items, je nach Währung des Angebots); läuft nur, wenn changes()=1.
function zahlung(env, l, player, amount, note, t) {
  const pi = preisItem(l);
  return pi.cls
    ? env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,item_blob,note,created) SELECT ?, 'items', ?, ?, ?, ?, ? WHERE changes()=1 AND ?<>''")
        .bind(player, amount, pi.name, pi.cls, note, t, player)
    : env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,note,created) SELECT ?, 'coins', ?, ?, ?, ? WHERE changes()=1 AND ?<>''")
        .bind(player, amount, l.item_name, note, t, player);
}
// Passt die gezahlte Währung zum Angebot? (pay = Klassenpfad bei Items, leer bei Coins)
function falscheWaehrung(l, pay) {
  const pi = preisItem(l);
  if (pi.cls) return pay !== pi.cls ? `This offer costs ${l.price} ${pi.name}` : "";
  return pay ? "This offer costs coins" : "";
}

// Fields from a POST body. The last field (blob) may be long; it never contains "|".
function fields(text, n) {
  const p = text.split("|");
  if (p.length < n) return null;
  return p.length === n ? p : [...p.slice(0, n - 1), p.slice(n - 1).join("|")];
}

// version 8p: short cache inside one worker instance (heartbeats of many players read the same rows)
const CACHE = new Map();
async function zwischen(k, sek, f) {
  const c = CACHE.get(k), jetzt = Date.now();
  if (c && jetzt - c.t < sek * 1000) return c.v;
  const v = await f(); CACHE.set(k, { t: jetzt, v }); return v;
}
let letztesAufraeumen = 0;
// version 8p: request_id stored in the SAME batch as the booking (exactly once, even when the answer gets lost)
const merkSt = (env, rid, text) => env.DB.prepare("INSERT OR IGNORE INTO requests(request_id, answer, created) VALUES(?,?,?)").bind(rid, text, now());
// version 8p: on these paths a database error answers "BUSY|…" (status 503): not OK and not ERR, so the game keeps the
// booking in its queue and sends it again (before: "ERR|SERVER" counted as done -> bookings and wheel spins got lost)
const WIEDERHOLBAR = new Set(["/coins/delta", "/coins/sync", "/trade/log", "/online", "/orders/paid", "/orders/done", "/adminshop/sync", "/wheel/spin"]);
async function remembered(env, rid) {
  if (!rid) return null;
  const r = await env.DB.prepare("SELECT answer FROM requests WHERE request_id=?").bind(rid).first();
  return r ? new Response(r.answer, { headers: { "content-type": "text/plain; charset=utf-8" } }) : null;
}
async function remember(env, rid, res) {
  if (!rid) return res;
  const body = await res.clone().text();
  await env.DB.prepare("INSERT OR IGNORE INTO requests(request_id, answer, created) VALUES(?,?,?)").bind(rid, body, now()).run();
  return res;
}

// ---------- Lottery (version 6) ----------
const LOTTO_MAX_BUY = 1000;      // tickets per purchase
const lottoCfg = (env) => env.DB.prepare("SELECT * FROM lotto WHERE id=1").first();
const zufall = (n) => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; };
const dauer = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h >= 48 ? `${Math.floor(h / 24)} days ${h % 24} h` : h ? `${h} h ${m} min` : `${m} min`; };
async function lottoNeueRunde(env, L, t) {
  await env.DB.prepare("UPDATE lotto SET on_=1, round=round+1, pot=base, ends_at=?, status='open' WHERE id=1").bind(t + Math.round(num(L.hours, 24) * 3600)).run();
  const n = await lottoCfg(env);
  ansage(env, "lotto_start", `🎟️ **Tirage de loterie n°${n.round} lancé** : jackpot ${round2(n.pot)} coins, billet ${round2(n.price)} coins - tirage <t:${n.ends_at}:R>`);
  return n;
}
// Draws the running round when its time is up (or when force is set). Gives a text for the admin.
async function lottoZiehen(env, t, force = false) {
  const L = await lottoCfg(env);
  if (!L || L.status !== "open" || (!force && L.ends_at > t)) return "";
  const u = await env.DB.prepare("UPDATE lotto SET status='drawing' WHERE id=1 AND status='open' AND round=?").bind(L.round).run();
  if (u.meta.changes !== 1) return "";
  const tk = (await env.DB.prepare("SELECT player, player_name, n FROM lotto_tickets WHERE round=? AND n>0 ORDER BY player").bind(L.round).all()).results;
  const alle = tk.reduce((a, x) => a + num(x.n), 0);
  let text;
  if (alle > 0) {
    let r = zufall(alle), w = tk[0];
    for (const x of tk) { if (r < x.n) { w = x; break; } r -= x.n; }
    const pot = round2(L.pot);
    await env.DB.batch([
      env.DB.prepare("UPDATE lotto SET last_winner=?, last_name=?, last_pot=?, last_tickets=?, last_all=?, last_at=?, last_round=? WHERE id=1")
        .bind(w.player, clean(w.player_name), pot, w.n, alle, t, L.round),
      env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,note,created) VALUES(?, 'coins', ?, 'coins', ?, ?)")
        .bind(w.player, pot, `Lottery round #${L.round}: you won the jackpot!`, t),
      notiz(env, w.player, `You won the lottery! ${pot} coins (round #${L.round}, ${w.n}/${alle} tickets) are in your mailbox.`, t),
      trade(env, { kind: "lotto", ref: L.round, buyer: w.player, buyer_name: w.player_name, seller_name: "LOTTERY",
        item_name: `Lottery jackpot (round #${L.round})`, qty: 1, price: pot }, t),
    ]);
    ansage(env, "lotto_win", `🎉 **Tirage de loterie n°${L.round}**: **${DC(w.player_name)}** remporte le jackpot de **${pot} coins** avec ${w.n} sur ${alle} tickets !`);
    text = `Round #${L.round} drawn: ${clean(w.player_name)} won ${pot} coins (${w.n}/${alle} tickets).`;
  } else {
    await env.DB.prepare("UPDATE lotto SET last_winner='', last_name='', last_pot=0, last_tickets=0, last_all=0, last_at=?, last_round=? WHERE id=1").bind(t, L.round).run();
    text = `Round #${L.round} ended without tickets - nobody won.`;
  }
  if (L.on_ && L.auto) { const n = await lottoNeueRunde(env, L, t); text += ` Round #${n.round} started.`; }
  else await env.DB.prepare("UPDATE lotto SET status='idle' WHERE id=1").run();
  return text;
}
function lottoInfo(L, mine, alle, spieler, t, zeilen = false) {
  if (L.status !== "open") return L.on_ ? "The next lottery round has not started yet." : "The lottery is closed right now.";
  const ch = alle > 0 ? round2((mine / alle) * 100) : 0;
  if (zeilen)   // version 8f, newer game versions (nl=1): one fact per line, "~n~" = line break in the game
    return [`Ticket price: ${round2(L.price)} coins`, `Jackpot now: ${round2(L.pot)} coins (start jackpot ${round2(L.base)} + ${round2(L.pot - L.base)} from tickets)`,
      `Tickets sold: ${alle} by ${spieler} different players`, `Your tickets: ${mine} (${ch}% chance)`, `Draw in: ${dauer(L.ends_at - t)}`].join("~n~");
  return `Jackpot ${round2(L.pot)} coins - draw in ${dauer(L.ends_at - t)} - ticket ${round2(L.price)} coins - ${alle} tickets by ${spieler} players - your tickets: ${mine} (${ch}% chance)`;
}
const lottoLetzte = (L) => (L.last_round ? (L.last_name ? `Last draw (round #${L.last_round}): ${L.last_name} won ${round2(L.last_pot)} coins (${L.last_tickets}/${L.last_all} tickets).`
  : `Last draw (round #${L.last_round}): no tickets, nobody won.`) : "");

async function settle(env, limit = 50) {
  const t = now();
  try { await lottoZiehen(env, t); } catch (e) { /* next time */ }
  const ended = await env.DB.prepare(
    "SELECT * FROM listings WHERE kind='auction' AND status='open' AND ends_at<=? ORDER BY ends_at LIMIT ?").bind(t, limit).all();
  let n = 0;
  for (const a of ended.results) {
    let stmts;
    if (a.bidder) {
      stmts = [
        env.DB.prepare("UPDATE listings SET status='sold', buyer=? WHERE id=? AND status='open' AND ends_at<=?").bind(a.bidder, a.id, t),
        env.DB.prepare("INSERT INTO mailbox(player,type,item_name,item_blob,note,created) SELECT ?, 'item', item_name, item_blob, ?, ? FROM listings WHERE id=? AND changes()=1")
          .bind(a.bidder, `Won auction #${a.id}`, t, a.id),
        zahlung(env, a, a.seller, a.cur_bid, `Auction #${a.id} sold`, t),
      ];
    } else {
      stmts = [
        env.DB.prepare("UPDATE listings SET status='expired' WHERE id=? AND status='open' AND ends_at<=? AND bidder=''").bind(a.id, t),
        env.DB.prepare("INSERT INTO mailbox(player,type,item_name,item_blob,note,created) SELECT ?, 'item', item_name, item_blob, ?, ? FROM listings WHERE id=? AND changes()=1")
          .bind(a.seller, `Auction #${a.id} ended without bids`, t, a.id),
      ];
    }
    const r = await env.DB.batch(stmts);
    if (r[0].meta.changes === 1) {
      n++;
      if (a.bidder) ansage(env, "auction_end", `🏆 **Enchère n°${a.id} terminée** sur ${DC(a.server)}: **${DC(a.item_name)}** vendu à ${DC(a.bidder_name)} pour ${a.cur_bid} ${DC(waehrung(a))} (vendeur ${DC(a.seller_name)})`, a.server);
      if (a.bidder) await trade(env, { kind: "auction", ref: a.id, buyer: a.bidder, buyer_name: a.bidder_name, seller: a.seller,
        seller_name: a.seller_name, item_name: a.item_name, qty: a.qty, price: a.cur_bid,
        currency: preisItem(a).cls ? preisItem(a).name : "coins" }, t).run();
    }
  }
  // Buy requests run out after WANT_DAYS: coins back to the mailbox.
  const alt = await env.DB.prepare("SELECT id, player, price FROM wants WHERE status='open' AND ends_at<=? LIMIT ?").bind(t, limit).all();
  for (const w of alt.results) {
    await env.DB.batch([
      env.DB.prepare("UPDATE wants SET status='expired' WHERE id=? AND status='open'").bind(w.id),
      env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,note,created) SELECT ?, 'coins', ?, 'coins', ?, ? WHERE changes()=1")
        .bind(w.player, w.price, `Buy request #${w.id} ran out`, t),
    ]);
  }
  await env.DB.prepare("DELETE FROM requests WHERE created < ?").bind(t - 7 * 86400).run();
  return n;
}

// Discord purchase: check everything that doesn't need the coins. Gives {err, msg} or the details for liefern().
async function pruefen(env, player, kind, ref, n, t) {
  if (kind === "bid") {
    const a = await env.DB.prepare("SELECT * FROM listings WHERE id=?").bind(ref).first();
    if (!a || a.status !== "open" || a.kind !== "auction" || a.ends_at <= t) return { err: "CLOSED", msg: "This auction is over" };
    if (a.seller === player) return { err: "OWN", msg: "You can't bid on your own auction" };
    if (preisItem(a).cls) return { err: "ITEMS", msg: `Bids are in ${preisItem(a).name} - bid in the game` };
    const amt = round2(n);
    if (amt < a.price) return { err: "LOW", msg: `The minimum bid is ${a.price}` };
    if (amt <= a.cur_bid) return { err: "LOW", msg: `Bid more than ${a.cur_bid}` };
    return { kind, a, n: amt, cost: amt, name: clean(a.item_name) };
  }
  if (kind === "buynow") {   // version 8p: buy an auction at its buy now price (coins only)
    const a = await env.DB.prepare("SELECT * FROM listings WHERE id=?").bind(ref).first();
    if (!a || a.status !== "open" || a.kind !== "auction" || a.ends_at <= t) return { err: "CLOSED", msg: "This auction is over" };
    if (a.seller === player) return { err: "OWN", msg: "You can't buy your own auction" };
    if (!(a.buy_now > 0)) return { err: "KIND", msg: "This auction has no buy now price" };
    if (preisItem(a).cls) return { err: "ITEMS", msg: `This auction costs ${preisItem(a).name} - buy it in the game` };
    return { kind, a, n: 1, cost: round2(a.buy_now), name: clean(a.item_name) };
  }
  if (kind === "lotto") {   // version 8p: lottery tickets
    await lottoZiehen(env, t);
    const L = await lottoCfg(env);
    if (!L || L.status !== "open" || L.ends_at <= t) return { err: "OFF", msg: "The lottery is closed right now" };
    const x = Math.floor(num(n));
    if (x < 1 || x > LOTTO_MAX_BUY) return { err: "COUNT", msg: `Buy 1 to ${LOTTO_MAX_BUY} tickets at once` };
    return { kind, L, n: x, cost: round2(x * L.price), name: `${x} lottery ticket${x > 1 ? "s" : ""}`, text: `${x} lottery ticket${x > 1 ? "s" : ""} (round ${L.round})` };
  }
  if (kind.startsWith("coins_")) {
    const mode = kind.slice(6), x = round2(Math.max(0, n));
    const bal = (await balance(env, player)) ?? 0;
    if (mode === "give") return { kind, n: x, cost: -x, name: "coins", text: `An admin gave you ${x} coins` };
    if (mode === "take") { const y = round2(Math.max(0, Math.min(x, bal))); return { kind, n: y, cost: y, name: "coins", text: `An admin took ${y} coins` }; }   // version 8r: never below 0, never negative
    if (mode === "set") return { kind, n: x, cost: round2(bal - x), name: "coins", text: `An admin set your coins to ${x}` };
    return { err: "KIND", msg: "Unknown coins command" };
  }
  if (kind === "admin") {
    const e = await env.DB.prepare(`SELECT * FROM adminshop WHERE id=? AND active=1 AND ${AS_FRISCH_SQL}`).bind(ref, t - ADMINSHOP_FRISCH).first();   // version 8r: not from stale servers
    if (!e) return { err: "NOENTRY", msg: "No such admin shop entry" };
    if (e.cd_key && e.cooldown_min > 0) {
      const c = await env.DB.prepare("SELECT free_at FROM cooldowns WHERE player=? AND cd_key=? AND free_at>?").bind(player, e.cd_key, t).first();
      if (c) return { err: "COOLDOWN", msg: `You can buy ${clean(e.name)} again in ${Math.ceil((c.free_at - t) / 60)} min` };
      if (n > 1) return { err: "QTY", msg: "Items with a cooldown can only be bought one at a time" };
    }
    if (n > 20) return { err: "QTY", msg: "At most 20 at once" };
    {
    }
    return { kind, e, n, cost: round2(e.price * n), name: clean(e.name) };
  }
  const l = await env.DB.prepare("SELECT * FROM listings WHERE id=?").bind(ref).first();
  if (!l || l.status !== "open" || l.kind !== "shop") return { err: "SOLD", msg: "This offer is no longer available" };
  if (l.seller === player) return { err: "OWN", msg: "You can't buy your own offer" };
  if (preisItem(l).cls) return { err: "ITEMS", msg: `This offer costs ${l.price} ${preisItem(l).name} - buy it in the game` };
  const menge = l.per_unit ? n : l.qty;
  if (l.per_unit && menge > l.qty) return { err: "QTY", msg: `Only ${l.qty} available` };
  return { kind, l, n: menge, cost: round2(l.per_unit ? l.price * menge : l.price), name: clean(l.item_name) };
}
// Deliver after payment (mailbox, seller payment, cooldown, purchase log). Gives {text} or {err, msg} (then refund).
async function liefern(env, player, buyerName, pr, t, source) {
  if (pr.kind.startsWith("coins_")) return { text: pr.text };   // the coins were already changed (game or database)
  if (pr.kind === "bid") {
    const a = pr.a;
    const r = await env.DB.batch([
      env.DB.prepare("UPDATE listings SET cur_bid=?, bidder=?, bidder_name=? WHERE id=? AND status='open' AND ends_at>? AND cur_bid=? AND bidder=?")
        .bind(pr.n, player, clean(buyerName), a.id, t, a.cur_bid, a.bidder),
      zahlung(env, a, a.bidder, a.cur_bid, `You were outbid on auction #${a.id}`, t),
      notiz(env, a.bidder, ueberbotenText(a, `new highest bid ${pr.n} coins by ${clean(buyerName)} (Discord)`), t),
    ]);
    if (r[0].meta.changes !== 1) return { err: "OUTBID", msg: "Someone else bid at the same time or the auction ended" };
    await env.DB.prepare("INSERT INTO bids(listing,player,name,amount,source,created) VALUES(?,?,?,?,?,?)").bind(a.id, player, clean(buyerName), pr.n, source || "discord", t).run().catch(() => null);
    return { text: `Your bid of ${pr.n} coins on ${clean(a.item_name)} (auction #${a.id}) is the highest bid now` };
  }
  if (pr.kind === "buynow") {   // version 8p
    const l = pr.a;
    const ra = await env.DB.batch([
      env.DB.prepare("UPDATE listings SET status='sold', buyer=?, cur_bid=?, bidder=?, bidder_name=? WHERE id=? AND status='open' AND ends_at>? AND bidder=? AND cur_bid=?")
        .bind(player, l.buy_now, player, clean(buyerName), l.id, t, l.bidder, l.cur_bid),
      env.DB.prepare("INSERT INTO mailbox(player,type,item_name,item_blob,note,created) SELECT ?, 'item', item_name, item_blob, ?, ? FROM listings WHERE id=? AND changes()=1")
        .bind(player, `Bought now from ${clean(l.seller_name)} (auction #${l.id})`, t, l.id),
      zahlung(env, l, l.seller, l.buy_now, `Auction #${l.id} sold (buy now) to ${clean(buyerName)}`, t),
      zahlung(env, l, l.bidder, l.cur_bid, `You were outbid on auction #${l.id} (bought now)`, t),
      notiz(env, l.bidder, ueberbotenText(l, `${clean(buyerName)} bought it now`), t),
    ]);
    if (ra[0].meta.changes !== 1) return { err: "BUSY", msg: "Someone else bid or bought at the same time" };
    await trade(env, { kind: "auction", ref: l.id, buyer: player, buyer_name: buyerName, seller: l.seller, seller_name: l.seller_name,
      item_name: l.item_name, qty: l.qty, price: l.buy_now, source }, t).run();
    ansage(env, "sale", `💰 **Vente n°${l.id}** sur ${DC(l.server)} (achat immédiat): **${DC(l.item_name)}** x${l.qty} pour ${l.buy_now} coins - ${DC(l.seller_name)} → ${DC(buyerName)}`, l.server);
    return { text: `Bought ${clean(l.item_name)} (auction #${l.id}) for ${l.buy_now} coins - it is in your mailbox` };
  }
  if (pr.kind === "lotto") {   // version 8p
    const L = pr.L;
    const r = await env.DB.batch([
      env.DB.prepare("UPDATE lotto SET pot=pot+? WHERE id=1 AND status='open' AND round=? AND ends_at>?").bind(pr.cost, L.round, t),
      env.DB.prepare("INSERT INTO lotto_tickets(round,player,player_name,server,n,paid) SELECT ?, ?, ?, ?, ?, ? WHERE changes()=1 ON CONFLICT(round, player) DO UPDATE SET n=n+excluded.n, paid=paid+excluded.paid, player_name=excluded.player_name")
        .bind(L.round, player, clean(buyerName), source || "", pr.n, pr.cost),
    ]);
    if (r[0].meta.changes !== 1) return { err: "ENDED", msg: "This lottery round just ended" };
    return { text: `Bought ${pr.n} lottery ticket${pr.n > 1 ? "s" : ""} for ${pr.cost} coins (round ${L.round})` };
  }
  if (pr.kind === "admin") {
    const e = pr.e;
    // one mailbox entry per piece (the game builds one admin shop item per claim)
    const stmts = Array.from({ length: pr.n }, () => env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,item_blob,note,created) VALUES(?, 'adminshop', 1, ?, ?, ?, ?)")
      .bind(player, e.name, e.descr, `Bought ${source === "console" ? "via console" : "in Discord"} (admin shop #${e.id})`, t));
    stmts.push(
      trade(env, { kind: "admin", ref: e.id, buyer: player, buyer_name: buyerName, seller_name: "ADMINSHOP", item_name: e.name, qty: pr.n,
        price: pr.cost, source }, t));
    if (e.cd_key && e.cooldown_min > 0) {
      stmts.push(env.DB.prepare("INSERT INTO cooldowns(player,cd_key,free_at) VALUES(?,?,?) ON CONFLICT(player,cd_key) DO UPDATE SET free_at=excluded.free_at")
        .bind(player, e.cd_key, t + e.cooldown_min * 60));
    }
    await env.DB.batch(stmts);
    return { text: `Bought ${clean(e.name)} x${pr.n} for ${pr.cost} coins - it is in your mailbox` };
  }
  const l = pr.l, menge = pr.n, rest = l.qty - menge;
  const r = await env.DB.batch([
    l.per_unit && rest > 0
      ? env.DB.prepare("UPDATE listings SET qty=? WHERE id=? AND status='open' AND qty=?").bind(rest, l.id, l.qty)
      : env.DB.prepare("UPDATE listings SET qty=CASE WHEN per_unit=1 THEN 0 ELSE qty END, status='sold', buyer=? WHERE id=? AND status='open' AND qty=?").bind(player, l.id, l.qty),
    env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,item_blob,note,created) SELECT ?, 'item', ?, item_name, item_blob, ?, ? FROM listings WHERE id=? AND changes()=1")
      .bind(player, l.per_unit ? menge : 0, `Bought ${source === "console" ? "via console" : "in Discord"} from ${clean(l.seller_name)}`, t, l.id),
    env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,note,created) SELECT ?, 'coins', ?, ?, ?, ? WHERE changes()=1")
      .bind(l.seller, pr.cost, l.item_name, `Sold to ${clean(buyerName)} (Discord)`, t),
  ]);
  if (r[0].meta.changes !== 1) return { err: "SOLD", msg: "This offer is no longer available" };
  ansage(env, "sale", `💰 **Vente n°${l.id}** sur ${DC(l.server)} (Discord): **${DC(l.item_name)}** x${menge} pour ${pr.cost} coins - ${DC(l.seller_name)} → ${DC(buyerName)}`, l.server);
  await trade(env, { kind: "shop", ref: l.id, buyer: player, buyer_name: buyerName, seller: l.seller, seller_name: l.seller_name,
    item_name: l.item_name, qty: menge, price: pr.cost, source }, t).run();
  return { text: `Bought ${clean(l.item_name)}${l.per_unit ? " x" + menge : ""} for ${pr.cost} coins - it is in your mailbox` };
}

// ---------- Discord slash commands (version 7) ----------
const SUCHE = { type: 3, name: "search", description: "Item, seller or map (optional)", required: false };
const DISCORD_CMDS_EN = [
  { name: "link", description: "Link Discord with your ARK character (code: shop window -> Send Coins -> Link Discord)",
    options: [{ type: 3, name: "code", description: "The 6-letter code from the game", required: true }] },
  { name: "unlink", description: "Remove the link between Discord and your ARK character" },
  { name: "balance", description: "Show your coins" },
  { name: "offers", description: "Player shop offers (number, item, price)", options: [SUCHE] },
  { name: "auctions", description: "Running auctions (number, item, highest bid)", options: [SUCHE] },
  { name: "shop", description: "Admin shop items (number, item, price)", options: [SUCHE] },
  { name: "buyoffer", description: "Buy a player shop offer - the item goes to your mailbox",
    options: [{ type: 4, name: "id", description: "Offer number (#)", required: true }, { type: 4, name: "amount", description: "Amount (only for a price per piece)", required: false }] },
  { name: "buy", description: "Buy from the admin shop - the item goes to your mailbox",
    options: [{ type: 4, name: "id", description: "Admin shop number (#)", required: true }, { type: 4, name: "amount", description: "Amount (default 1)", required: false }] },
  { name: "wheel", description: "Lucky wheel: prizes, chances, price per spin and your wait time" },
  { name: "spin", description: "Spin the lucky wheel - the prize goes to your mailbox (only while you are not in the game)" },
  { name: "bid", description: "Bid in an auction (coins)",
    options: [{ type: 4, name: "id", description: "Auction number (#)", required: true }, { type: 10, name: "amount", description: "Your bid in coins", required: true }] },
  // v8d: admin commands - hidden for normal members (default_member_permissions "0"); server admins unlock them for roles in
  // Server Settings -> Integrations. The worker checks again: Administrator permission or a role named in DISCORD_ADMIN_ROLES.
  ...[
    { name: "admin-coins", description: "ADMIN: show, give, take or set a player's coins",
      options: [{ type: 3, name: "action", description: "What to do", required: true, choices: ["show", "give", "take", "set"].map((x) => ({ name: x, value: x })) },
        { type: 3, name: "player", description: "In-game name or ARK ID", required: true },
        { type: 10, name: "amount", description: "Coins (for give / take / set)", required: false }] },
    { name: "admin-economy", description: "ADMIN: economy overview of the cluster" },
    { name: "admin-log", description: "ADMIN: newest trades and admin coin changes",
      options: [{ type: 4, name: "count", description: "How many lines (default 15, max 25)", required: false }] },
    { name: "admin-wheel", description: "ADMIN: lucky wheel for the whole cluster (on/off, price, wait time)",
      options: [{ type: 3, name: "action", description: "What to do", required: true, choices: ["show", "on", "off", "price", "pause"].map((x) => ({ name: x, value: x })) },
        { type: 10, name: "value", description: "Price in coins / wait time in minutes", required: false }] },
    { name: "admin-lotto", description: "ADMIN: lottery (start, stop, draw, settings)",
      options: [{ type: 3, name: "action", description: "What to do", required: true,
        choices: ["show", "start", "stop", "draw", "price", "base", "hours", "auto"].map((x) => ({ name: x, value: x })) },
        { type: 10, name: "value", description: "price/base: coins, hours: 1-720, auto: 1 = on, 0 = off", required: false }] },
  ].map((c) => ({ ...c, default_member_permissions: "0", dm_permission: false })),
];
// version 8i: German names and descriptions (Discord shows them to players whose Discord language is German).
// Discord still sends the English names to the worker, so nothing else changes.
const DE_BEFEHLE = {
  link: ["verknüpfen", "Discord mit deiner ARK-Figur verknüpfen (Code: Shop → Coins senden → Link Discord)"],
  unlink: ["trennen", "Verknüpfung zwischen Discord und deiner ARK-Figur lösen"],
  balance: ["kontostand", "Zeigt deine Coins"],
  offers: ["angebote", "Angebote der Spieler-Shops (Nummer, Item, Preis)"],
  auctions: ["auktionen", "Laufende Auktionen (Nummer, Item, Höchstgebot)"],
  shop: ["adminshop", "Waren im Admin-Shop (Nummer, Item, Preis)"],
  buyoffer: ["angebotkaufen", "Spieler-Angebot kaufen - das Item kommt in dein Postfach"],
  buy: ["kaufen", "Im Admin-Shop kaufen - das Item kommt in dein Postfach"],
  wheel: ["glücksrad", "Glücksrad: Gewinne, Chancen, Preis pro Dreh und deine Wartezeit"],
  spin: ["drehen", "Glücksrad drehen - der Gewinn kommt ins Postfach (nur wenn du nicht im Spiel bist)"],
  bid: ["bieten", "Bei einer Auktion bieten (Coins)"],
  "admin-coins": ["admin-guthaben", "ADMIN: Coins eines Spielers anzeigen, geben, nehmen oder setzen"],
  "admin-economy": ["admin-wirtschaft", "ADMIN: Wirtschaftsübersicht des Clusters"],
  "admin-log": ["admin-protokoll", "ADMIN: neueste Käufe und Admin-Coin-Änderungen"],
  "admin-wheel": ["admin-glücksrad", "ADMIN: Glücksrad für den ganzen Cluster (an/aus, Preis, Wartezeit)"],
  "admin-lotto": ["admin-lotterie", "ADMIN: Lotterie (starten, stoppen, ziehen, Einstellungen)"],
};
const DE_OPTIONEN = {
  code: ["code", "Der 6-stellige Code aus dem Spiel"], search: ["suche", "Item, Verkäufer oder Map (optional)"],
  id: ["nummer", "Nummer (#)"], amount: ["menge", "Menge"], action: ["aktion", "Was soll passieren"],
  player: ["spieler", "Name im Spiel oder ARK-ID"], count: ["anzahl", "Wie viele Zeilen (Standard 15, höchstens 25)"],
  value: ["wert", "Wert (Coins, Minuten oder Stunden)"],
};
const DE_OPTIONEN_EXTRA = { "bid.amount": ["betrag", "Dein Gebot in Coins"], "buyoffer.amount": ["menge", "Menge (nur bei Preis pro Stück)"],
  "buy.amount": ["menge", "Menge (Standard 1)"], "admin-coins.amount": ["menge", "Coins (für give / take / set)"] };
const DE_AUSWAHL = { show: "anzeigen", give: "geben", take: "nehmen", set: "setzen", on: "an", off: "aus", price: "preis",
  pause: "wartezeit", start: "starten", stop: "stoppen", draw: "ziehen", base: "startjackpot", hours: "stunden", auto: "automatisch" };
// version 8j: German commands are separate commands (e.g. /kontostand next to /balance) and always answer in German.
// Which commands show up in which channel is set by the server admin (Server Settings -> Integrations -> Shop & Auctions).
const DE_OPT = (cmd, o) => DE_OPTIONEN_EXTRA[cmd + "." + o] || DE_OPTIONEN[o];
const DISCORD_CMDS_DE = DISCORD_CMDS_EN.filter((c) => DE_BEFEHLE[c.name]).map((c) => {
  const de = DE_BEFEHLE[c.name];
  const o = { ...c, name: de[0], description: de[1] };
  if (c.options) o.options = c.options.map((x) => {
    const od = DE_OPT(c.name, x.name);
    return { ...x, ...(od ? { name: od[0], description: od[1] } : {}),
      ...(x.choices ? { choices: x.choices.map((ch) => ({ ...ch, name: DE_AUSWAHL[ch.value] || ch.name })) } : {}) };
  });
  return o;
});
const DISCORD_CMDS = [...DISCORD_CMDS_EN, ...DISCORD_CMDS_DE];
// German command -> English command and option names (the logic below only knows the English names)
const DE_ZU_EN = Object.fromEntries(Object.entries(DE_BEFEHLE).map(([en, [de]]) => [de, en]));
function deutscheBefehleUebersetzen(j) {
  const en = j && j.data && DE_ZU_EN[j.data.name];
  if (!en) return;
  const opts = (DISCORD_CMDS_EN.find((c) => c.name === en) || {}).options || [];
  const rueck = Object.fromEntries(opts.map((o) => [(DE_OPT(en, o.name) || [o.name])[0], o.name]));
  j.data = { ...j.data, name: en, options: (j.data.options || []).map((o) => ({ ...o, name: rueck[o.name] || o.name })) };
  j.deutscherBefehl = true;
}
const DISCORD_CMDS_VERSION = "8j";
// Discord role names allowed to use the admin commands (DISCORD_ADMIN_ROLES, comma list) -> role ids, cached per isolate
let ADMIN_ROLLEN = { gilde: "", ids: [], bis: 0 };
async function istDiscordAdmin(j, env) {
  const m = j.member || {};
  try { if ((BigInt(m.permissions || "0") & 8n) === 8n) return true; } catch (e) { /* no permissions field */ }
  const namen = String(env.DISCORD_ADMIN_ROLES || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (!namen.length || !j.guild_id || !env.DISCORD_BOT_TOKEN) return false;
  if (ADMIN_ROLLEN.gilde !== j.guild_id || ADMIN_ROLLEN.bis < Date.now()) {
    const r = await fetch(`https://discord.com/api/v10/guilds/${j.guild_id}/roles`, { headers: { authorization: "Bot " + env.DISCORD_BOT_TOKEN } });
    if (!r.ok) return false;
    const rollen = await r.json();
    ADMIN_ROLLEN = { gilde: j.guild_id, ids: rollen.filter((x) => namen.includes(String(x.name).trim().toLowerCase())).map((x) => x.id), bis: Date.now() + 300000 };
  }
  return (m.roles || []).some((id) => ADMIN_ROLLEN.ids.includes(id));
}
// Player by ARK ID or in-game name (exact first, then part of the name)
async function spielerFinden(env, text) {
  const x = String(text || "").trim();
  if (!x) return { fehler: "Please enter a player name or ARK ID." };
  const genau = await env.DB.prepare("SELECT player, name, coins FROM accounts WHERE player=? OR LOWER(name)=LOWER(?) LIMIT 5").bind(x, x).all();
  const liste = genau.results.length ? genau.results
    : (await env.DB.prepare("SELECT player, name, coins FROM accounts WHERE LOWER(name) LIKE LOWER(?) ORDER BY name LIMIT 6").bind("%" + x + "%").all()).results;
  if (!liste.length) return { fehler: `No coin account found for "${clean(x)}" (the player must log in once on a server with the cluster market).` };
  if (liste.length > 1) return { fehler: `Several players match "${clean(x)}": ` + liste.map((a) => `**${clean(a.name)}** (${a.player})`).join(", ") + ". Please use the exact name or the ARK ID." };
  return { a: liste[0] };
}
// version 8p: one spin check for game and Discord (shared wait time key WHEEL). balance null = not checked here.
async function radDrehen(env, player, guthaben, t) {
  const { w, gew, summe } = await radLesen(env);
  if (!w.on_ || !gew.length || summe <= 0) return { err: "OFF", msg: "The lucky wheel is turned off right now." };
  const pause = Math.max(0, Math.round(num(w.pause) * 60));
  const cd = await env.DB.prepare("SELECT free_at FROM cooldowns WHERE player=? AND cd_key='WHEEL' AND free_at>?").bind(player, t).first();
  const rest = cd ? Math.min(cd.free_at - t, pause) : 0;
  if (rest > 0) return { err: "COOLDOWN", msg: `You can spin the lucky wheel again in ${Math.ceil(rest / 60)} min.`, rest };
  const preis = round2(w.price);
  if (guthaben !== null && guthaben + 0.0001 < preis) return { err: "COINS", msg: `You need ${preis} coins to spin the lucky wheel.` };
  let r = zufall(1000000) / 1000000 * summe, nr = gew.length - 1;
  for (let i = 0; i < gew.length; i++) { if (r < gew[i].gewicht) { nr = i; break; } r -= gew[i].gewicht; }
  return { w, g: gew[nr], nr, preis, pause, frei: t + pause };
}
const radLesen = async (env) => {
  const w = await env.DB.prepare("SELECT * FROM wheel WHERE id=1").first();
  const gew = String(w.prizes || "").split("\n").map((z) => z.trim()).filter(Boolean).map((z) => {
    const [art = "", wert = "", gewicht = "0", name = ""] = z.split("~~"); return { art, wert, gewicht: Math.max(0, num(gewicht)), name, zeile: z }; });
  return { w, gew, summe: gew.reduce((a, g) => a + g.gewicht, 0) };
};
// version 8: wheel as one header field of the /online answer: on^^price^^pause^^prize@@prize ("|" inside a prize -> "#~#")
const radKodiert = (w) => [w.on_ ? 1 : 0, round2(w.price), w.pause,
  String(w.prizes || "").split("\n").map((z) => z.trim()).filter(Boolean).map((z) => z.split("|").join("#~#")).join("@@")].join("^^");
const radDekodiert = (x) => {
  const [an = "0", preis = "0", pause = "0", gew = ""] = String(x).split("^^");
  return { an, preis, pause, zeilen: gew.split("@@").map((z) => z.split("#~#").join("|")) };
};
const radSpeichern = async (env, r, t) => {
  const prizes = r.zeilen.map((x) => x.trim()).filter((x) => x.split("~~").length >= 4).slice(0, 100).join("\n");
  const alt = await env.DB.prepare("SELECT version FROM wheel WHERE id=1").first();
  const v = Math.max(num(alt && alt.version) + 1, t);
  await env.DB.prepare("UPDATE wheel SET on_=?, price=?, pause=?, prizes=?, version=? WHERE id=1")
    .bind(r.an === "1" ? 1 : 0, Math.max(0, round2(num(r.preis))), Math.max(0, num(r.pause)), prizes, v).run();
  return v;
};
const CODE_ZEICHEN = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const hexBytes = (h) => new Uint8Array(String(h || "").match(/../g)?.map((x) => parseInt(x, 16)) || []);
async function discordEcht(req, body, env) {
  const sig = req.headers.get("X-Signature-Ed25519"), ts = req.headers.get("X-Signature-Timestamp");
  if (!sig || !ts || !env.DISCORD_PUBLIC_KEY) return false;
  const daten = new TextEncoder().encode(ts + body);
  for (const algo of [{ name: "Ed25519" }, { name: "NODE-ED25519", namedCurve: "NODE-ED25519" }]) {
    try {
      const key = await crypto.subtle.importKey("raw", hexBytes(env.DISCORD_PUBLIC_KEY), algo, false, ["verify"]);
      return await crypto.subtle.verify(algo.name, key, hexBytes(sig), daten);
    } catch (e) { /* next algorithm name */ }
  }
  return false;
}
// Registers the slash commands once per command version (called by the timer; needs DISCORD_APP_ID + DISCORD_BOT_TOKEN).
async function discordBefehleEintragen(env, force = false) {
  if (!env.DISCORD_APP_ID || !env.DISCORD_BOT_TOKEN) return "DISCORD_APP_ID / DISCORD_BOT_TOKEN missing";
  const k = await env.DB.prepare("SELECT v FROM kv WHERE k='discord_cmds'").first();
  if (!force && k && k.v === DISCORD_CMDS_VERSION + "|" + env.DISCORD_APP_ID) return "up to date";
  const r = await fetch(`https://discord.com/api/v10/applications/${env.DISCORD_APP_ID}/commands`, {
    method: "PUT", headers: { "content-type": "application/json", authorization: "Bot " + env.DISCORD_BOT_TOKEN }, body: JSON.stringify(DISCORD_CMDS) });
  if (!r.ok) return "Discord answered " + r.status + " " + (await r.text()).slice(0, 200);
  await env.DB.prepare("INSERT INTO kv(k,v) VALUES('discord_cmds',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(DISCORD_CMDS_VERSION + "|" + env.DISCORD_APP_ID).run();
  return "registered " + DISCORD_CMDS.length + " commands";
}
const dAntwort = (text) => new Response(JSON.stringify({ type: 4, data: { content: String(text).slice(0, 1950), flags: 64, allowed_mentions: { parse: [] } } }),
  { headers: { "content-type": "application/json" } });
const dZeit = (u) => `<t:${num(u)}:R>`;
const zeilenText = (txt) => { const z = String(txt).split("\n"); return { kopf: z[0], zeilen: z.slice(1).filter(Boolean).map((x) => x.split("|")) }; };
// v8c: Discord waits only 3 s for an answer. With ctx the worker answers at once with "thinking..." (type 5, only
// visible to the player) and sends the real answer afterwards (edit of the original message) - a cold start with
// migrate/settle can take longer than 3 s. Without ctx (local test server) it answers directly as before.
// version 8f: German answers in Discord (optional). DISCORD_DEUTSCH = channel IDs (comma) and/or "locale" (Discord language of the player).
const DE_TEXTE = [
  ["Only admins can use this command.", "Nur Admins können diesen Befehl benutzen."],
  ["Please enter an amount (0 or more).", "Bitte eine Menge angeben (0 oder mehr)."],
  ["is online right now - the game", "ist gerade online - das Spiel"],
  ["within about a minute", "in etwa einer Minute"],
  ["sets the coins to", "setzt die Coins auf"],
  ["New balance:", "Neuer Stand:"],
  ["Nothing in the log yet.", "Noch nichts im Protokoll."],
  ["Newest trades and admin changes", "Neueste Käufe und Admin-Änderungen"],
  ["The wheel has no prizes yet. Add prizes in the game (Admin Panel -> Wheel prizes) first.", "Das Rad hat noch keine Gewinne. Bitte zuerst im Spiel Gewinne eintragen (Admin Panel -> Glücksrad)."],
  ["Please enter the price per spin (0 or more).", "Bitte den Preis pro Dreh angeben (0 oder mehr)."],
  ["Please enter the wait time in minutes (0 = none).", "Bitte die Wartezeit in Minuten angeben (0 = keine)."],
  ["all maps take it over within about a minute", "alle Maps übernehmen es in etwa einer Minute"],
  ["Please enter a value for", "Bitte einen Wert angeben für"],
  ["Unknown admin command.", "Unbekannter Admin-Befehl."],
  ["Unknown request.", "Unbekannte Anfrage."],
  ["This code is unknown or expired. In the game: shop window → **Send Coins** → **Link Discord** gives you a new code (valid 10 minutes).", "Dieser Code ist unbekannt oder abgelaufen. Im Spiel: Shop-Fenster → **Coins senden** → **Link Discord** gibt dir einen neuen Code (10 Minuten gültig)."],
  ["Linked with your ARK character", "Verknüpft mit deiner ARK-Figur"],
  ["Now you can use", "Jetzt kannst du"],
  ["bought items go to your mailbox in the game.", "benutzen - gekaufte Items landen im Spiel in deinem Postfach."],
  ["The link was removed.", "Die Verknüpfung wurde gelöst."],
  ["You were not linked.", "Du warst nicht verknüpft."],
  ["Nothing found for", "Nichts gefunden für"],
  ["There are no offers right now.", "Gerade gibt es keine Angebote."],
  ["There are no auctions right now.", "Gerade gibt es keine Auktionen."],
  ["The admin shop is empty.", "Der Admin-Shop ist leer."],
  ["Buy with", "Kaufen mit"],
  ["Bid with", "Bieten mit"],
  ["offers with a price in items can only be bought in the game", "Angebote mit Preis in Items gibt es nur im Spiel"],
  ["Link your account first: in the game open the shop → **Send Coins** → **Link Discord**, then type `/link <code>` here.", "Verknüpfe zuerst dein Konto: im Spiel den Shop öffnen → **Coins senden** → **Link Discord**, dann hier `/link <code>` eingeben."],
  ["No coin account yet - log in once on a server of the cluster.", "Noch kein Coin-Konto - logge dich einmal auf einem Server des Clusters ein."],
  ["The lucky wheel is turned off right now.", "Das Glücksrad ist gerade ausgeschaltet."],
  ["**Lucky wheel**", "**Glücksrad**"],
  ["coins per spin", "Coins pro Dreh"],
  ["one spin every", "ein Dreh alle"],
  ["Your next spin: in", "Dein nächster Dreh: in"],
  ["Spin with", "Drehen mit"],
  ["You can spin again in", "Du kannst wieder drehen in"],
  ["You are in the game right now - spin the lucky wheel there (shop → Lucky Wheel).", "Du bist gerade im Spiel - dreh das Glücksrad dort (Shop → Glücksrad)."],
  ["Not enough coins", "Nicht genug Coins"],
  ["needed, you have", "nötig, du hast"],
  ["You won", "Du hast gewonnen:"],
  ["It is in your mailbox (in the game: shop → Mailbox).", "Es liegt in deinem Postfach (im Spiel: Shop → Postfach)."],
  ["Coins left:", "Coins übrig:"],
  ["Your coins:", "Deine Coins:"],
  ["You are online right now - the game does it within about a minute and shows you the result there.", "Du bist gerade online - das Spiel erledigt es in etwa einer Minute und zeigt dir dort das Ergebnis."],
  ["Unknown command.", "Unbekannter Befehl."],
  ["Something went wrong, please try again in a minute.", "Etwas ist schiefgelaufen, bitte in einer Minute nochmal versuchen."],
  ["**Lottery** is", "**Lotterie** ist"],
  ["round #", "Runde #"],
  ["running, jackpot", "läuft, Jackpot"],
  ["tickets from", "Tickets von"],
  ["players, draw", "Spielern, Ziehung"],
  ["no round running", "keine Runde läuft"],
  ["Ticket ", "Ticket "],
  ["start jackpot", "Start-Jackpot"],
  ["round length", "Rundendauer"],
  ["auto restart", "Auto-Neustart"],
  [" has **", " hat **"],
  [" - offline", " - offline"],
  [" - online on ", " - online auf "],
  ["Saved. ", "Gespeichert. "],
  [" is **ON**", " ist **AN**"],
  [" is **OFF**", " ist **AUS**"],
  ["wait ", "Wartezeit "],
  ["No prizes yet.", "Noch keine Gewinne."],
  ["min.", "Min."],
  // 8i: command names last (after the full sentences above)
  ["/balance, /offers, /auctions, /shop, /buyoffer, /buy and /bid", "/kontostand, /angebote, /auktionen, /adminshop, /angebotkaufen, /kaufen und /bieten"],
  ["`/buyoffer", "`/angebotkaufen"], ["`/buy ", "`/kaufen "], ["`/bid ", "`/bieten "], ["`/link ", "`/verknüpfen "], ["`/spin`", "`/drehen`"]
];
const aufDeutsch = (j, env) => {
  const l = String(env.DISCORD_DEUTSCH || "").split(",").map((x) => x.trim()).filter(Boolean);
  return !!j.deutscherBefehl || (l.length > 0 && (l.includes(String(j.channel_id || "")) || (l.includes("locale") && String(j.locale || "").startsWith("de"))));
};
const deutsch = (text) => DE_TEXTE.reduce((t, [en, de]) => t.split(en).join(de), String(text));
async function discordHandle(req, env, ctx) {
  const body = await req.text();
  if (!(await discordEcht(req, body, env))) return new Response("invalid request signature", { status: 401 });
  let j; try { j = JSON.parse(body); } catch (e) { return new Response("bad json", { status: 400 }); }
  if (j.type === 1) return new Response(JSON.stringify({ type: 1 }), { headers: { "content-type": "application/json" } });
  if (!(ctx && ctx.waitUntil) || !j.token || !j.application_id) {
    const r = await discordBefehl(j, env);
    if (!aufDeutsch(j, env)) return r;
    const o = await r.json(); o.data.content = deutsch(o.data.content);
    return new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } });
  }
  ctx.waitUntil((async () => {
    let inhalt;
    try { inhalt = (await (await discordBefehl(j, env)).json()).data.content; if (aufDeutsch(j, env)) inhalt = deutsch(inhalt); }
    catch (e) { inhalt = "❌ Something went wrong, please try again in a minute. (" + clean(e && e.message).slice(0, 150) + ")"; }
    await fetch(`https://discord.com/api/v10/webhooks/${j.application_id}/${j.token}/messages/@original`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: inhalt, allowed_mentions: { parse: [] } }) });
    if (ANSAGEN.length) await ansagenSenden(env);
  })());
  return new Response(JSON.stringify({ type: 5, data: { flags: 64 } }), { headers: { "content-type": "application/json" } });
}
async function discordAdmin(cmd, opt, j, env, t, uname, intern) {
  if (!(j.rcon || await istDiscordAdmin(j, env))) return dAntwort("⛔ Only admins can use this command.");
  const rid = "dca-" + j.id;
  const wert = opt.value === undefined ? NaN : num(opt.value, NaN);
  if (cmd === "admin-coins") {
    const s = await spielerFinden(env, opt.player);
    if (s.fehler) return dAntwort("❌ " + s.fehler);
    const a = s.a, art = String(opt.action || "show");
    if (art === "show") {
      const c = (await intern(`/coins?player=${encodeURIComponent(a.player)}`)).split("|");
      return dAntwort(c[0] === "OK" ? `💰 **${clean(a.name)}** (${a.player}) has **${c[1]} coins**${c[3] === "1" ? ` - online on ${c[4]}` : " - offline"}.` : "❌ " + (c[2] || c.join(" ")));
    }
    if (!(num(opt.amount, -1) >= 0)) return dAntwort("❌ Please enter an amount (0 or more).");
    const menge = num(opt.amount);
    const r = (await intern("/bot/coins", "POST", [a.player, art, menge, rid].join("|"))).split("|");
    if (r[0] !== "OK") return dAntwort("❌ " + (r[2] || r.join(" ")));
    if (r[1] === "QUEUED") return dAntwort(`⏳ **${clean(a.name)}** is online right now - the game ${art === "set" ? `sets the coins to ${menge}` : (art === "give" ? "adds " : "removes ") + menge + " coins"} within about a minute (by ${uname}).`);
    const genommen = round2(Math.max(0, num(a.coins) - num(r[r.length - 1])));   // version 8r: take clamps at 0 -> show what was really taken
    const was = { give: `gave ${menge} coins to`, take: `took ${genommen} coins${genommen < menge ? ` (of ${menge} - the balance stops at 0)` : ""} from`, set: `set the coins of` }[art];
    return dAntwort(`✅ ${uname} ${was} **${clean(a.name)}**${art === "set" ? ` to ${menge}` : ""}. New balance: **${r[r.length - 1]} coins**.`);
  }
  if (cmd === "admin-economy") {
    const r = await intern("/economy");
    return dAntwort(r.startsWith("OK|") ? "📊 " + r.slice(3) : "❌ " + r);
  }
  if (cmd === "admin-log") {
    const n = Math.min(Math.max(num(opt.count, 15), 1), 25);
    const z = (await intern(`/adminlog?limit=${n}`)).split("\n").slice(1).filter(Boolean).map((x) => x.split("|"));
    if (!z.length) return dAntwort("📜 Nothing in the log yet.");
    return dAntwort("📜 **Newest trades and admin changes**\n" + z.map((f) => `${dZeit(f[0])} ${f.slice(1).join(" ")}`).join("\n"));
  }
  if (cmd === "admin-wheel") {
    const art = String(opt.action || "show");
    const { w, gew, summe } = await radLesen(env);
    if (art !== "show") {
      const r = { an: w.on_ ? "1" : "0", preis: String(w.price), pause: String(w.pause), zeilen: gew.map((g) => g.zeile) };
      if (art === "on") { if (!gew.length || summe <= 0) return dAntwort("❌ The wheel has no prizes yet. Add prizes in the game (Admin Panel -> Wheel prizes) first."); r.an = "1"; }
      else if (art === "off") r.an = "0";
      else if (art === "price") { if (!(wert >= 0)) return dAntwort("❌ Please enter the price per spin (0 or more)."); r.preis = String(round2(wert)); }
      else if (art === "pause") { if (!(wert >= 0)) return dAntwort("❌ Please enter the wait time in minutes (0 = none)."); r.pause = String(wert); }
      await radSpeichern(env, r, t);
    }
    const n = await radLesen(env);
    const z = n.gew.map((g) => `• ${clean(g.name)} - ${n.summe > 0 ? round2((g.gewicht / n.summe) * 100) : 0} %`);
    return dAntwort(`🎡 ${art === "show" ? "" : "Saved. "}**Lucky wheel** is **${n.w.on_ ? "ON" : "OFF"}** - ${round2(n.w.price)} coins per spin, wait ${round2(n.w.pause)} min` +
      (art === "show" ? "" : " (all maps take it over within about a minute)") + `\n${z.join("\n") || "No prizes yet."}`);
  }
  if (cmd === "admin-lotto") {
    const art = String(opt.action || "show");
    if (art !== "show") {
      if (["price", "base", "hours", "auto"].includes(art) && !Number.isFinite(wert)) return dAntwort("❌ Please enter a value for " + art + ".");
      const r = (await intern("/lotto/admin", "POST", [clean(uname), art, Number.isFinite(wert) ? wert : 0, rid].join("|"))).split("|");
      return dAntwort(r[0] === "OK" ? "🎟️ " + r.slice(1).join(" ") : "❌ " + (r[2] || r.join(" ")));
    }
    const f = (await intern("/lotto")).split("|");
    if (f[0] !== "OK") return dAntwort("❌ " + f.join(" "));
    const [, an, status, runde, ende, pot, preis, tickets, , spieler, auto, stunden, basis] = f;
    return dAntwort(`🎟️ **Lottery** is **${an === "1" ? "ON" : "OFF"}** - ${status === "open" ? `round #${runde} running, jackpot **${pot} coins**, ${tickets} tickets from ${spieler} players, draw ${dZeit(ende)}` : "no round running"}.\n` +
      `Ticket ${preis} coins, start jackpot ${basis} coins, round length ${stunden} h, auto restart ${auto === "1" ? "on" : "off"}.`);
  }
  return dAntwort("Unknown admin command.");
}
// version 8g: admin commands from the server console / RCON ("ScriptCommand Shop..."), sent by the game to POST /admin/cmd
// as "sender|command text". Words: ShopCoins balance|give|take|set <player> [amount] [reason] - ShopLottery <action> [value]
// - ShopWheel <action> [value] - ShopStatus. Extra words: id=<order id> (runs only once), dry=1 (only shows what would happen).
const RCON_MAX_COINS = 10000;
// ShopAdminShop: list | add <Blueprint> <price> [quantity] [weekly limit] [name] | adddino <Blueprint> <price> <level> [name]
// | price <nr> <price> | stock <nr> <weekly limit, 0 = none> | remove <nr>. Works on the cluster settings (A|price|name|spec, X|spec~~limit).
// version 8r: | db list | db remove <id> - the per-server rows of /adminshop/sync (stale servers first, with their last sync).
function rconKlasse(x) {
  let k = String(x || "").trim().replace(/^[A-Za-z]*'/, "").replace(/'$/, "").replace(/"/g, "");
  if (!k.startsWith("/") || /[|~@\s]/.test(k)) return "";
  if (!k.includes(".")) k += "." + k.split("/").pop();
  return k.endsWith("_C") ? k : k + "_C";
}
function rconName(k) {
  const n = k.split(".").pop().replace(/_C$/, "").replace(/^PrimalItem[A-Za-z]*?_/, "").replace(/_Character_BP.*$/i, "").replace(/_/g, " ").trim();
  return n || "Item";
}
// version 8r: ShopAdminShop db list | db remove <id> - the admin shop rows the maps sent with /adminshop/sync (per server)
async function rconAdminShopDb(env, w, dry, t) {
  const art = String(w[0] || "list").toLowerCase();
  const grenze = t - ADMINSHOP_FRISCH;
  if (art === "servers" || art === "maps") {   // version 8t: one line per map - does it have the newest settings, when did it sync
    const cv = num(((await env.DB.prepare("SELECT version FROM cluster_cfg WHERE id=1").first()) || {}).version);
    const rows_ = (await env.DB.prepare("SELECT server, COUNT(*) AS n FROM adminshop WHERE active=1 GROUP BY server").all()).results;
    const syn = (await env.DB.prepare("SELECT server, synced FROM adminshop_sync").all()).results;
    const cfg = (await env.DB.prepare("SELECT server, cfg_version, at FROM server_cfg").all()).results;
    const onl = (await env.DB.prepare("SELECT server, MAX(seen) AS seen FROM online GROUP BY server").all()).results;
    const m = new Map();
    const hol = (sv) => { const k = clean(sv) || "(none)"; if (!m.has(k)) m.set(k, { n: 0, sync: 0, cfg: null, seen: 0 }); return m.get(k); };
    for (const x of rows_) hol(x.server).n = num(x.n);
    for (const x of syn) hol(x.server).sync = num(x.synced);
    for (const x of cfg) hol(x.server).cfg = num(x.cfg_version);
    for (const x of onl) hol(x.server).seen = num(x.seen);
    if (!m.size) return "OK|No map has reported yet.";
    const z = [...m].sort((a, b) => a[0].localeCompare(b[0])).map(([k, x]) => {
      const st = x.cfg === null ? "settings: unknown (old mod version or no player online since 8t)"
        : x.cfg < 0 ? "settings: OLD - an admin change there was REFUSED (it had old settings), it gets the newest ones with the next player"
        : x.cfg >= cv ? "settings: newest" : "settings: OLD - takes the newest ones over as soon as a player is online there";
      return `${k}: ${x.n} admin shop rows, last sync ${x.sync ? zeitT(x.sync) : "never"}, last player online ${x.seen ? zeitT(x.seen) : "never"} - ${st}`;
    });
    return "OK|" + z.join("\n") + "\nMaps only sync while a player is online there (every few minutes).";
  }
  if (art === "list") {
    const filt = w.slice(1).join(" ").trim().toLowerCase();   // version 8t: db list <map> - only the rows of one map
    if (filt) {
      const sv = (await env.DB.prepare("SELECT DISTINCT server FROM adminshop WHERE active=1").all()).results.map((x) => x.server)
        .filter((x) => String(x).toLowerCase().includes(filt));
      if (!sv.length) return `ERR|No active admin shop rows for a map with "${clean(filt)}" in its name - see ShopAdminShop db servers.`;
      if (sv.length > 1) return `ERR|Several maps match "${clean(filt)}": ${sv.map(clean).join(", ")} - please write more of the name.`;
      const sy = await env.DB.prepare("SELECT synced FROM adminshop_sync WHERE server=?").bind(sv[0]).first();
      const r = (await env.DB.prepare("SELECT id, name, price FROM adminshop WHERE active=1 AND server=? ORDER BY id DESC LIMIT 25").bind(sv[0]).all()).results;
      const n = num(((await env.DB.prepare("SELECT COUNT(*) AS n FROM adminshop WHERE active=1 AND server=?").bind(sv[0]).first()) || {}).n);
      return `OK|Server ${clean(sv[0])} - ${n} rows - last sync ${sy ? zeitT(num(sy.synced)) : "never"} - newest ${r.length}:\n` +
        r.map((x) => `#${x.id} ${clean(x.name)} - ${round2(num(x.price))} coins`).join("\n");
    }
    const r = (await env.DB.prepare(`SELECT a.id, a.name, a.price, a.server, s.synced FROM adminshop a LEFT JOIN adminshop_sync s ON s.server=a.server
      WHERE a.active=1 ORDER BY COALESCE(s.synced, 0), a.server, a.id LIMIT 200`).all()).results;
    if (!r.length) return "OK|No active admin shop rows in the database (no map has sent its admin shop list).";
    const n = (await env.DB.prepare("SELECT server, COUNT(*) AS n FROM adminshop WHERE active=1 GROUP BY server").all()).results;
    const anzahl = new Map(n.map((x) => [x.server, num(x.n)]));
    const zeilen = [];
    let srv = null, gezeigt = 0;
    for (const x of r) {
      if (zeilen.length >= 59) break;
      if (x.server !== srv) {
        srv = x.server;
        const s = num(x.synced);
        zeilen.push(`Server ${clean(x.server) || "(none)"} - ${anzahl.get(x.server) || 0} rows - last sync ${s ? zeitT(s) : "never"}${s > grenze ? "" : " (STALE: hidden from the lists)"}:`);
        if (zeilen.length >= 59) break;
      }
      zeilen.push(`#${x.id} ${clean(x.name)} - ${round2(num(x.price))} coins`); gezeigt++;
    }
    const alle = [...anzahl.values()].reduce((a, b) => a + b, 0);
    if (gezeigt < alle) zeilen.push(`... ${alle - gezeigt} more rows (${anzahl.size} servers). Remove a row with: ShopAdminShop db remove <id>`);
    return "OK|" + zeilen.join("\n");
  }
  if (art === "remove") {
    const id = Math.floor(num(w[1], 0));
    if (!(id > 0)) return "ERR|Use: ShopAdminShop db remove <id> (the id from ShopAdminShop db list)";
    const x = await env.DB.prepare("SELECT a.id, a.name, a.price, a.server, a.active, s.synced FROM adminshop a LEFT JOIN adminshop_sync s ON s.server=a.server WHERE a.id=?").bind(id).first();
    if (!x || !x.active) return `ERR|There is no active admin shop row #${id} - see ShopAdminShop db list.`;
    const was = `admin shop row #${id} ${clean(x.name)} (${round2(num(x.price))} coins, server ${clean(x.server) || "(none)"})`;
    const hinweis = num(x.synced) > grenze ? ` Note: ${clean(x.server)} still syncs - if the item is still in its admin shop list, its next sync adds it again.` : "";
    if (dry) return `OK|DRY RUN - would deactivate ${was}.${hinweis}`;
    const u = await env.DB.prepare("UPDATE adminshop SET active=0 WHERE id=? AND active=1").bind(id).run();
    return u.meta.changes ? `OK|Deactivated ${was} - Discord and the lists no longer show it.${hinweis}` : `ERR|Admin shop row #${id} was already inactive.`;
  }
  return "ERR|Use: ShopAdminShop db servers | db list [map] | db remove <id>";
}
// version 8s: own categories for admin shop items (Discord /shop, read API, bots) - kept in table adminshop_cat (by item definition),
// so saving the settings in the game never loses them. ShopAdminShop category <nr> <name> | category <nr> none | categories | add ... category=<name>
// version 8z: field 14 of the definition "1" = the item is delivered as a blueprint (field 13 = quality 0-5)
const asIstBp = (def) => String(def).split("|")[14] === "1";
const AS_KAT_STD = (def) => asIstBp(def) ? "Blueprints" : ({ D: "Dinos", I: "Items", S: "Items" }[String(def).split("|")[0]] || "");
const asKatName = (x) => clean(String(x || "").replace(/_/g, " ")).trim().slice(0, 30);
async function asKatSetzen(env, def, kat, t) {
  if (!kat) {
    await env.DB.batch([env.DB.prepare("DELETE FROM adminshop_cat WHERE descr=?").bind(def),
      env.DB.prepare("UPDATE adminshop SET category=? WHERE descr=?").bind(AS_KAT_STD(def), def)]);
    return;
  }
  await env.DB.batch([env.DB.prepare("INSERT INTO adminshop_cat(descr,category,created) VALUES(?,?,?) ON CONFLICT(descr) DO UPDATE SET category=excluded.category").bind(def, kat, t),
    env.DB.prepare("UPDATE adminshop SET category=? WHERE descr=?").bind(kat, def)]);
}
async function rconAdminShop(env, w0, dry, t) {
  const katWort = w0.find((x) => /^(category|cat)=/i.test(x));
  // version 8z: type=blueprint quality=<0-5|name> damage= durability= armor= cold= heat= (only for "add")
  const OPT = /^(type|quality|damage|durability|armor|cold|heat)=(.*)$/i, opt = {};
  const w = w0.filter((x) => { const m = x !== katWort && String(w0[0]).toLowerCase() === "add" && OPT.exec(x); if (m) opt[m[1].toLowerCase()] = m[2]; return x !== katWort && !m; });
  const katNeu = katWort ? asKatName(katWort.split("=").slice(1).join("=")) : "";
  if (katWort && !katNeu) return "ERR|Please give a category name, e.g. category=Chibis (use _ for spaces: category=Boss_packs)";
  const art = String(w[0] || "list").toLowerCase();
  const katMap = new Map((await env.DB.prepare("SELECT descr, category FROM adminshop_cat").all()).results.map((x) => [x.descr, x.category]));
  if (art === "db") return rconAdminShopDb(env, w.slice(1), dry, t);   // version 8r
  const c = await env.DB.prepare("SELECT data FROM cluster_cfg WHERE id=1").first();
  const zeilen = String((c && c.data) || "").split("\n").filter(Boolean);
  if (!zeilen.some((z) => z.startsWith("M|"))) return KEINE_CFG;
  const waren = zeilen.map((z, i) => ({ z, i })).filter((x) => x.z.startsWith("A|")).map((x) => {
    const f = x.z.split("|"); return { i: x.i, preis: num(f[1]), name: f[2] || "?", def: f.slice(3).join("|") }; });
  const limit = (def) => { const x = zeilen.find((z) => z.startsWith("X|") && z.slice(2).split("~~")[0] === def); return x ? num(x.split("~~")[1]) : 0; };
  const nr = Math.floor(num(w[1], 0)), ware = waren[nr - 1];
  const speichern = async (neu, txt) => {
    if (dry) return "OK|DRY RUN - would " + txt;
    const v = await cfgSpeichern(env, neu, t);
    return v ? `OK|${txt.charAt(0).toUpperCase() + txt.slice(1)} - every map takes it over within about a minute.` : "ERR|Could not save the settings.";
  };
  if (art === "list") {
    if (!waren.length) return "OK|The admin shop is empty.";
    return "OK|" + waren.map((x, k) => `#${k + 1} ${x.name} - ${round2(x.preis)} coins${limit(x.def) ? " - limit " + limit(x.def) + "/week" : ""} [${katMap.get(x.def) || AS_KAT_STD(x.def) || "-"}]`).join(" / ");
  }
  if (art === "categories") {
    const z = new Map();
    for (const x of waren) { const k = katMap.get(x.def) || AS_KAT_STD(x.def) || "-"; z.set(k, (z.get(k) || 0) + 1); }
    return waren.length ? "OK|Admin shop categories: " + [...z].map(([k, n]) => `${k} (${n})`).join(", ") + ". Change with: ShopAdminShop category <nr> <name>" : "OK|The admin shop is empty.";
  }
  if (art === "category" || art === "cat") {
    const nr = Math.floor(num(w[1], 0)), ware = waren[nr - 1];
    if (!ware) return `ERR|Use: ShopAdminShop category <nr> <name> (or none) - there is no item #${clean(w[1] || "")} (1 to ${waren.length}).`;
    const roh = w.slice(2).join(" ");
    if (!roh) return "ERR|Use: ShopAdminShop category <nr> <name> (or none for the default)";
    const kat = ["none", "-", "default", "reset"].includes(roh.toLowerCase()) ? "" : asKatName(roh);
    if (dry) return `OK|DRY RUN - would put #${nr} ${ware.name} into the category ${kat || AS_KAT_STD(ware.def) || "-"}`;
    await asKatSetzen(env, ware.def, kat, t);
    return `OK|#${nr} ${ware.name} is now in the category ${kat || AS_KAT_STD(ware.def) + " (default)"}.`;
  }
  if (art === "add" || art === "adddino") {
    const k = rconKlasse(w[1]), preis = num(w[2], NaN);
    if (!k) return "ERR|Please give the blueprint path, e.g. /Game/PrimalEarth/CoreBlueprints/Resources/PrimalItemResource_Stone.PrimalItemResource_Stone_C";
    if (!(preis >= 0)) return "ERR|Please give a price (0 or more).";
    let def, name;
    if (art === "adddino") {
      const lvl = Math.min(Math.max(Math.floor(num(w[3], 0)), 1), 1000);
      if (!(num(w[3], 0) >= 1)) return "ERR|Please give the creature level (1 or more).";
      name = clean(w.slice(4).join(" ")) || `${rconName(k)} (Lvl ${lvl}, random gender)`;
      def = ["D", k, "1", "1", lvl, "0", "", "", "", "", "", name, "0"].join("|");
    } else {
      const menge = Math.min(Math.max(Math.floor(num(w[3], 1)), 1), 10000), lim = Math.max(Math.floor(num(w[4], 0)), 0);
      name = clean(w.slice(5).join(" ")) || `${rconName(k)} x${menge}`;
      def = ["S", k, menge, "100", "0", "0", "", "", "", "", "", name, "0"].join("|");
      if (Object.keys(opt).length) {   // version 8z: gear with quality / values, or its blueprint
        const typ = String(opt.type || "item").toLowerCase();
        if (!["item", "blueprint", "bp"].includes(typ)) return "ERR|type must be item or blueprint";
        const bp = typ !== "item", q = opt.quality === undefined ? "" : mpQual(opt.quality);
        if (q !== "" && !(q >= 0)) return "ERR|quality must be 0-5 or primitive, ramshackle, apprentice, journeyman, mastercraft, ascendant.";
        const werte = [];
        for (const [f, von] of [["damage", "Damage"], ["durability", "Durability"], ["armor", "Armor"], ["cold", "Cold protection"], ["heat", "Heat protection"]]) {
          const v = opt[f] === undefined ? "" : num(opt[f], NaN);
          if (v !== "" && !(v > 0 && v <= 1000000)) return `ERR|${f} must be a number above 0`;
          werte.push([v, von, f === "damage" ? "%" : ""]);
        }
        const zus = [...(q !== "" ? [WANT_Q[q]] : []), ...werte.filter((x) => x[0] !== "").map((x) => `${x[1]} ${x[0]}${x[2]}`)].join(", ");
        const nm = clean(w.slice(5).join(" ")) || rconName(k);
        name = `${bp && !/blueprint/i.test(nm) ? "[Blueprint] " : ""}${nm}${zus ? " - " + zus : ""} x${menge}`;
        def = ["I", k, menge, "1", "0", "0", ...werte.map((x) => x[0]), name, "0", q, bp ? "1" : "0"].join("|");
      }
      const neu = [...zeilen, `A|${round2(preis)}|${name}|${def}`, ...(lim > 0 ? [`X|${def}~~${lim}`] : [])];
      const r = await speichern(neu, `add "${name}" for ${round2(preis)} coins${lim > 0 ? `, limit ${lim}/week` : ""} as #${waren.length + 1}${katNeu ? ` in the category ${katNeu}` : ""}`);
      if (katNeu && !dry && r.startsWith("OK|")) await asKatSetzen(env, def, katNeu, t);
      return r;
    }
    const r = await speichern([...zeilen, `A|${round2(preis)}|${name}|${def}`], `add "${name}" for ${round2(preis)} coins as #${waren.length + 1}${katNeu ? ` in the category ${katNeu}` : ""}`);
    if (katNeu && !dry && r.startsWith("OK|")) await asKatSetzen(env, def, katNeu, t);
    return r;
  }
  if (!["price", "stock", "remove"].includes(art)) return "ERR|Use: ShopAdminShop list | add <Blueprint> <price> [quantity] [weekly limit] [name] [category=<name>] [type=blueprint] [quality=<0-5>] [damage= durability= armor= cold= heat=] | adddino <Blueprint> <price> <level> [name] [category=<name>] | price <nr> <price> | stock <nr> <limit> | category <nr> <name or none> | categories | remove <nr> | db list | db remove <id> (rows the maps sent; version 8r)";
  if (!ware) return `ERR|There is no admin shop item #${clean(w[1] || "")} (1 to ${waren.length}) - see ShopAdminShop list.`;
  if (art === "price") {
    const preis = num(w[2], NaN);
    if (!(preis >= 0)) return "ERR|Please give a price (0 or more).";
    const neu = zeilen.slice(); neu[ware.i] = `A|${round2(preis)}|${ware.name}|${ware.def}`;
    return speichern(neu, `set the price of #${nr} ${ware.name} to ${round2(preis)} coins`);
  }
  if (art === "stock") {
    const lim = Math.floor(num(w[2], NaN));
    if (!(lim >= 0)) return "ERR|Please give the weekly limit (0 = no limit).";
    const neu = zeilen.filter((z) => !(z.startsWith("X|") && z.slice(2).split("~~")[0] === ware.def));
    if (lim > 0) neu.push(`X|${ware.def}~~${lim}`);
    return speichern(neu, lim > 0 ? `set the weekly limit of #${nr} ${ware.name} to ${lim}` : `remove the weekly limit of #${nr} ${ware.name}`);
  }
  const neu = zeilen.filter((z, i) => i !== ware.i && !((z.startsWith("X|") || z.startsWith("R|")) && z.slice(2).split("~~")[0] === ware.def));
  return speichern(neu, `remove #${nr} ${ware.name} from the admin shop`);
}

// version 9c: contract type "craft" (target = item class); 10th and 11th field of a V line = shown name and class path of the target (kept as they are)
// version 9b: contract that only the first player of the cluster gets (item_name = contract id). The winner gets the coins into the
// mailbox and the contract disappears from the cluster settings (every map takes that over); later players only get a notice.
async function auftragErster(env, id, player, pname, coinsSpiel, t) {
  id = clean(id);
  if (!id || !player) return err("FORMAT", "Expected the contract id");
  const r = await env.DB.prepare("INSERT INTO contract_claims(contract,player,player_name,created) VALUES(?,?,?,?) ON CONFLICT(contract) DO NOTHING").bind(id, player, clean(pname), t).run();
  const zeilen = await cfgZeilen(env), z = zeilen.find((x) => x.startsWith(`V|${id}|`)), f = z ? z.split("|") : [];
  if (r.meta.changes === 1) {
    const coins = round2(z ? num(f[5]) : Math.min(Math.max(coinsSpiel, 0), 1000000)), name = clean(f[7] || "Contract");
    await env.DB.batch([
      env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,note,created) VALUES(?, 'coins', ?, 'coins', ?, ?)").bind(player, coins, `Contract "${name}" - you were the first`, t),
      notiz(env, player, `You were the first to finish the contract "${name}"! ${coins} coins are in your mailbox.`, t)]);
    if (z) await cfgSpeichern(env, zeilen.filter((x) => x !== z), t);
    return ok("WON", coins);
  }
  const c = await env.DB.prepare("SELECT player, player_name FROM contract_claims WHERE contract=?").bind(id).first();
  if (c && c.player !== player) await env.DB.prepare("INSERT INTO notices(player,text,created) VALUES(?,?,?)").bind(player, `${clean(c.player_name) || "Another player"} finished this contract before you - only the first player gets the reward.`, t).run();
  return err("TAKEN", "Another player finished this contract first");
}
// ---- version 9a: contracts for the whole cluster. Settings lines "V|<id>|<type>|<target>|<amount>|<reward>|<daily 1/0>|<name>|<min level>|<only one 1/0>", "VD|<daily per player>"
const VT_TYP = ["hunt", "tame", "gather", "loot", "travel", "craft"];
const VT_HILFE = "Use: ShopContract list | add <name>;<hunt|tame|gather|loot|travel|craft>;<target or any, for loot: white|green|blue|purple|yellow|red>;<amount>;<reward coins>;<daily|once|first>[;<min level>] | remove <nr> | daily <number per player, 0 = all>";
async function rconAuftrag(env, text, dry, t) {
  const roh = String(text || "").trim(), art = (roh.split(/\s+/)[0] || "list").toLowerCase(), rest = roh.slice(art.length).trim();
  const zeilen = await cfgZeilen(env);
  if (!zeilen.some((z) => z.startsWith("M|"))) return KEINE_CFG;
  const liste = zeilen.filter((z) => z.startsWith("V|")).map((z) => { const f = z.split("|"); return { z, id: f[1], typ: f[2], ziel: f[3], n: num(f[4]), coins: num(f[5]), tag: f[6] === "1", name: f[7] || "?", lvl: num(f[8]), einer: f[9] === "1" }; })
    .sort((a, b) => Number(a.tag) - Number(b.tag));   // once first, then daily
  const zeig = (x) => `${x.name} (${x.typ} ${x.ziel || "any"}${x.lvl > 1 ? " level " + x.lvl + "+" : ""} x${x.n}, ${round2(x.coins)} coins, ${x.einer ? "only the first player" : x.tag ? "daily" : "once per player"})`;
  if (art === "list") return liste.length ? "OK|" + liste.map((x, i) => `#${i + 1} ${zeig(x)}`).join(" / ") : "OK|There are no contracts yet.";
  if (art === "daily") {
    const n = Math.floor(num(rest, NaN)); if (!(n >= 0 && n <= 100)) return "ERR|" + VT_HILFE;
    return cfgAendern(env, [...zeilen.filter((z) => !z.startsWith("VD|")), "VD|" + n], dry, n ? `give every player ${n} random daily contracts per day` : "show all daily contracts to every player", t);
  }
  if (art === "remove") {
    const x = liste[Math.floor(num(rest, 0)) - 1]; if (!x) return `ERR|There is no contract #${clean(rest)} (1 to ${liste.length}) - see ShopContract list.`;
    return cfgAendern(env, zeilen.filter((z) => z !== x.z), dry, `remove the contract ${zeig(x)}`, t);
  }
  if (art === "add") {
    const f = rest.split(";").map((x) => clean(x).trim());
    const [name, typ0, ziel0, n0, c0, wie0, l0 = "0"] = f, typ = String(typ0 || "").toLowerCase(), wie = String(wie0 || "").toLowerCase();
    const n = Math.floor(num(n0, NaN)), coins = num(c0, NaN), lvl = Math.floor(num(l0 || 0, NaN));
    if (f.length < 6 || !name || !VT_TYP.includes(typ) || !(n >= 1) || !(coins >= 0) || !["daily", "once", "first", "1", "0"].includes(wie) || !(lvl >= 0)) return "ERR|" + VT_HILFE;
    if (lvl > 1 && !["hunt", "tame"].includes(typ)) return "ERR|A minimum level only works with hunt and tame.";
    const ziel = ["any", "*", ""].includes(String(ziel0).toLowerCase()) ? "any" : ziel0;
    const x = { name, typ, ziel, n, coins: round2(coins), tag: wie === "daily" || wie === "1", lvl, einer: wie === "first" };
    if (!zeilen.some((z) => z.startsWith("VD|"))) zeilen.push("VD|0");   // the maps only take contracts over when this line exists
    return cfgAendern(env, [...zeilen, `V|${t}-${zufall(100000)}|${typ}|${ziel}|${n}|${x.coins}|${x.tag ? 1 : 0}|${name}|${lvl}|${x.einer ? 1 : 0}`], dry, `add the contract ${zeig(x)}`, t);
  }
  return "ERR|" + VT_HILFE;
}
// ---- version 8h: more console/RCON commands
async function cfgZeilen(env) {
  const c = await env.DB.prepare("SELECT data FROM cluster_cfg WHERE id=1").first();
  return String((c && c.data) || "").split("\n").filter(Boolean);
}
const KEINE_CFG = "ERR|No cluster settings yet - create them with 'ShopSettings init' (or open the Admin Panel on one map and save once).";
async function cfgAendern(env, zeilen, dry, txt, t) {
  if (dry) return "OK|DRY RUN - would " + txt;
  return (await cfgSpeichern(env, zeilen, t)) ? `OK|${txt.charAt(0).toUpperCase() + txt.slice(1)} - every map takes it over within about a minute.` : "ERR|Could not save the settings.";
}
// ShopSettings show | adminshop|shops|auctions on|off | rewards <login coins> <playtime coins> <every hours> <start coins>
async function rconSettings(env, w, dry, t) {
  const art = String(w[0] || "show").toLowerCase();
  const zeilen = await cfgZeilen(env);
  // version 8k: list the maps the backend knows / create the cluster settings without an in-game admin
  const karten = async () => (await env.DB.prepare(`SELECT server, COUNT(*) AS n FROM adminshop WHERE active=1 AND ${AS_FRISCH_SQL} GROUP BY server ORDER BY n DESC`).bind(t - ADMINSHOP_FRISCH).all()).results;   // version 8r
  if (art === "maps") {
    const k = await karten();
    return k.length ? "OK|Admin shop lists in the backend: " + k.map((x) => `${clean(x.server)} (${x.n} items)`).join(", ") : "OK|No map has sent its admin shop list yet.";
  }
  if (art === "init") {
    const force = w.some((x) => String(x).toLowerCase() === "force");
    if (zeilen.some((z) => z.startsWith("M|")) && !force) return "ERR|The cluster settings already exist (see ShopSettings show). Add 'force' to replace them.";
    const wunsch = w.slice(1).filter((x) => String(x).toLowerCase() !== "force").join(" ").trim();
    const k = await karten();
    const karte = wunsch ? k.find((x) => x.server.toLowerCase() === wunsch.toLowerCase()) : k[0];
    if (wunsch && !karte) return `ERR|No admin shop list from the map "${clean(wunsch)}" - see ShopSettings maps.`;
    const waren = karte ? (await env.DB.prepare("SELECT price, name, descr FROM adminshop WHERE active=1 AND server=? ORDER BY id").bind(karte.server).all()).results : [];
    const neu = ["M|1|1|1", "W|0", "S|0", "SP|0", "L|0|1|-1|0|0|0",
      ...waren.map((x) => `A|${round2(x.price)}|${clean(x.name)}|${String(x.descr).replace(/[\r\n]/g, " ")}`)];
    return cfgAendern(env, neu, dry, `create the cluster settings (all modules on, rewards off${karte ? `, admin shop of ${clean(karte.server)}: ${waren.length} items` : ", empty admin shop"}) - change them with ShopSettings / ShopAdminShop`, t);
  }
  const mi = zeilen.findIndex((z) => z.startsWith("M|")), li = zeilen.findIndex((z) => z.startsWith("L|"));
  if (mi < 0) return "ERR|No cluster settings yet - create them with 'ShopSettings init' (or open the Admin Panel on one map and save once).";
  const m = zeilen[mi].split("|"), l = (li >= 0 ? zeilen[li] : "L|0|1|-1|0|0|0").split("|");
  const an = (x) => (x === "1" ? "on" : "off");
  const wert = (kz) => num((zeilen.find((z) => z.startsWith(kz)) || kz + "0").split("|")[1]);
  if (art === "show")
    return `OK|admin shop ${an(m[1])}, player shops ${an(m[2])}, auctions ${an(m[3])} - language ${["en", "de", "fr", "es"][wert("SP|")] || "en"}, currency ${["both", "coins", "items"][wert("W|")] || "both"} - rewards: daily login ${num(l[1])} coins, playtime ${num(l[5])} coins every ${num(l[4])} h (0 = off), start coins ${num(l[6])}`;
  const modul = { adminshop: 1, shops: 2, playershops: 2, auctions: 3 }[art];
  if (modul) {
    const v = String(w[1] || "").toLowerCase();
    if (!["on", "off"].includes(v)) return `ERR|Use: ShopSettings ${art} on|off`;
    m[modul] = v === "on" ? "1" : "0";
    const neu = zeilen.slice(); neu[mi] = m.join("|");
    return cfgAendern(env, neu, dry, `turn the ${["", "admin shop", "player shops", "auctions"][modul]} ${v}`, t);
  }
  if (art === "language" || art === "currency") {   // version 8l
    const liste = art === "language" ? ["en", "de", "fr", "es"] : ["both", "coins", "items"];
    const v = String(w[1] || "").toLowerCase(), i = /^[0-9]$/.test(v) ? num(v) : liste.indexOf(v);
    if (!(i >= 0 && i < liste.length)) return `ERR|Use: ShopSettings ${art} ${liste.join("|")}`;
    const kz = art === "language" ? "SP|" : "W|";
    const neu = zeilen.filter((z) => !z.startsWith(kz)); neu.push(kz + i);
    const text = art === "language" ? `set the server language to ${["English", "German", "French", "Spanish"][i]}`
      : `set the player trade currency to ${["coins + items", "coins only", "items only"][i]}`;
    return cfgAendern(env, neu, dry, text, t);
  }
  if (art === "rewards") {
    const z = w.slice(1, 5).map((x) => num(x, NaN));
    if (z.length < 4 || z.some((x) => !(x >= 0))) return "ERR|Use: ShopSettings rewards <daily login coins> <playtime coins> <every hours> <start coins> (0 = off)";
    l[1] = String(z[0]); l[5] = String(z[1]); l[4] = String(z[2]); l[6] = String(z[3]);
    while (l.length < 7) l.push("0");
    const neu = zeilen.slice(); if (li >= 0) neu[li] = l.join("|"); else neu.push(l.join("|"));
    return cfgAendern(env, neu, dry, `set the rewards: daily login ${z[0]} coins, playtime ${z[1]} coins every ${z[2]} h, start coins ${z[3]}`, t);
  }
  return "ERR|Use: ShopSettings show | maps | init [map] [force] | adminshop|shops|auctions on|off | language en|de|fr|es | currency both|coins|items | rewards <login coins> <playtime coins> <every hours> <start coins>";
}
// ShopWheel prize list | coins <amount> <weight> [name] | item <Blueprint> <quantity> <weight> [quality 0-5] [dmg=..] [dur=..] [armor=..] [name] | remove <nr>
async function rconRadGewinne(env, w, dry, t) {
  const art = String(w[0] || "list").toLowerCase();
  const { w: rad, gew, summe } = await radLesen(env);
  const basis = { an: rad.on_ ? "1" : "0", preis: String(rad.price), pause: String(rad.pause), zeilen: gew.map((g) => g.zeile) };
  const sichern = async (zeilen, txt) => {
    if (dry) return "OK|DRY RUN - would " + txt;
    await radSpeichern(env, { ...basis, zeilen }, t);
    return `OK|${txt.charAt(0).toUpperCase() + txt.slice(1)} - every map takes it over within about a minute.`;
  };
  if (art === "list") return gew.length ? "OK|" + gew.map((g, i) => `#${i + 1} ${clean(g.name)} (${summe > 0 ? round2((g.gewicht / summe) * 100) : 0}%, weight ${g.gewicht})`).join(" / ") : "OK|The wheel has no prizes yet.";
  if (art === "coins") {
    const menge = num(w[1], NaN), gewicht = num(w[2], NaN);
    if (!(menge > 0) || !(gewicht > 0)) return "ERR|Use: ShopWheel prize coins <amount> <weight> [name]";
    const name = clean(w.slice(3).join(" ")) || `${round2(menge)} coins`;
    return sichern([...basis.zeilen, `C~~${round2(menge)}~~${gewicht}~~${name}`], `add the prize "${name}" (weight ${gewicht})`);
  }
  if (art === "item") {
    // version 8p: optional stats dmg=<%> dur=<%> armor=<value> anywhere after the weight (like the in-game "Item stats" fields)
    const werte = {};
    w = w.filter((x, i) => {
      const m = i >= 4 && /^(dmg|damage|dur|durability|armor|armour)=(\d+(?:\.\d+)?)$/i.exec(String(x));
      if (m) werte[{ dm: "d", da: "d", du: "h", ar: "r" }[m[1].toLowerCase().slice(0, 2)]] = round2(num(m[2]));
      return !m;
    });
    const k = rconKlasse(w[1]), menge = Math.min(Math.max(Math.floor(num(w[2], 1)), 1), 10000), gewicht = num(w[3], NaN);
    if (!k || !(gewicht > 0)) return "ERR|Use: ShopWheel prize item <Blueprint> <quantity> <weight> [quality 0-5] [dmg=<%>] [dur=<%>] [armor=<value>] [name]";
    const hatQ = /^[0-5]$/.test(String(w[4] || "")), q = hatQ ? num(w[4]) : 0;
    const hatW = Object.keys(werte).length > 0;
    const wt = [werte.d !== undefined ? `damage ${werte.d}%` : "", werte.h !== undefined ? `durability ${werte.h}%` : "", werte.r !== undefined ? `armor ${werte.r}` : ""].filter(Boolean).join(", ");
    const name = clean(w.slice(hatQ ? 5 : 4).join(" ")) || `${rconName(k)} x${menge}`;
    const def = q > 0 || hatW ? ["I", k, menge, "1", "0", "0", werte.d ?? "", werte.h ?? "", werte.r ?? "", "", "", name, "", hatQ ? q : ""].join("|")
      : ["S", k, menge, "100", "0", "0", "", "", "", "", "", name, "0"].join("|");
    return sichern([...basis.zeilen, `I~~${def}~~${gewicht}~~${name}`], `add the prize "${name}" (weight ${gewicht}${hatQ ? ", quality " + q : ""}${wt ? ", " + wt : ""})`);
  }
  if (art === "creature" || art === "dino") {   // version 8m: tamed creature in a cryopod (like the admin shop)
    const k = rconKlasse(w[1]), lvl = Math.floor(num(w[2], 0)), gewicht = num(w[3], NaN);
    if (!k || !(lvl >= 1) || !(gewicht > 0)) return "ERR|Use: ShopWheel prize creature <Blueprint> <level> <weight> [male|female|random] [name]";
    const gIdx = { random: 0, zufall: 0, female: 1, weiblich: 1, w: 1, f: 1, male: 2, maennlich: 2, männlich: 2, m: 2 }[String(w[4] || "").toLowerCase()];
    const hatG = gIdx !== undefined, geschlecht = hatG ? gIdx : 0;
    const name = clean(w.slice(hatG ? 5 : 4).join(" ")) || `${rconName(k)} (Lvl ${Math.min(lvl, 1000)}${geschlecht ? ", " + ["", "female", "male"][geschlecht] : ""})`;
    const def = ["D", k, "1", "1", Math.min(lvl, 1000), geschlecht, "", "", "", "", "", name, "0"].join("|");
    return sichern([...basis.zeilen, `I~~${def}~~${gewicht}~~${name}`], `add the prize "${name}" (weight ${gewicht})`);
  }
  if (art === "remove") {
    const nr = Math.floor(num(w[1], 0)), g = gew[nr - 1];
    if (!g) return `ERR|There is no prize #${clean(w[1] || "")} (1 to ${gew.length}) - see ShopWheel prize list.`;
    return sichern(basis.zeilen.filter((_, i) => i !== nr - 1), `remove the prize #${nr} ${clean(g.name)}`);
  }
  if (art === "weight") {   // version 8q: change the weight (chance) of one prize
    const nr = Math.floor(num(w[1], 0)), g = gew[nr - 1], gewicht = num(w[2], NaN);
    if (!g || !(gewicht > 0)) return `ERR|Use: ShopWheel prize weight <nr 1 to ${gew.length}> <weight> - see ShopWheel prize list.`;
    const teile = g.zeile.split("~~"); teile[2] = String(round2(gewicht));
    return sichern(basis.zeilen.map((z, i) => (i === nr - 1 ? teile.join("~~") : z)), `set the weight of prize #${nr} ${clean(g.name)} to ${round2(gewicht)}`);
  }
  return "ERR|Use: ShopWheel prize list | coins <amount> <weight> [name] | item <Blueprint> <quantity> <weight> [quality 0-5] [name] | creature <Blueprint> <level> <weight> [male|female|random] [name] | weight <nr> <weight> | remove <nr>";
}
// version 8v: fill a buy request with a real item (from /list with hours "-<id>"); checks kind, quality/level, blueprint
async function gesuchMitItem(env, id, filler, fname, server, iname, qty, classes, blob, t) {
  const w = await env.DB.prepare("SELECT * FROM wants WHERE id=?").bind(id).first();
  if (!w || w.status !== "open" || w.ends_at <= t) return err("GONE", "This buy request is no longer open");
  if (w.player === filler) return err("OWN", "You can't fill your own buy request");
  const tok = String(classes || "").split(",").map((c) => c.trim()).filter(Boolean);
  if (!w.req) return err("WANTKIND", "This buy request is for resources - use 'Fill this request' with the items in your inventory");
  const paket = (c) => String(c).replace(/^\w+'/, "").replace(/'$/, "").split(".")[0].toLowerCase();   // compare by package path (with or without _C)
  if (!tok.some((c) => c.startsWith("/") && paket(c) === paket(w.item_cls))) return err("WANTITEM", `This is not ${clean(w.item_name)}`);
  if (tok.includes("BP")) return err("WANTBP", "A blueprint can't fill this buy request");
  const hat = (b) => { const x = tok.find((c) => new RegExp("^" + b + "\\d+$").test(c)); return x ? num(x.slice(1)) : -1; };
  const soll = num(w.req.slice(1));
  if (w.req[0] === "L" && hat("L") < soll) return err("WANTLEVEL", `The creature must be level ${soll} or higher (this one: ${hat("L") < 0 ? "unknown" : hat("L")})`);
  if (w.req[0] === "Q" && hat("Q") < soll) return err("WANTQUALITY", `The item must be ${WANT_Q[soll]} or better${hat("Q") >= 0 ? ` (this one: ${WANT_Q[hat("Q")] || "?"})` : ""}`);
  const r = await env.DB.batch([
    env.DB.prepare("UPDATE wants SET status='filled', filler=?, filler_name=? WHERE id=? AND status='open'").bind(filler, clean(fname), w.id),
    env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,item_blob,note,created) SELECT ?, 'item', 0, ?, ?, ?, ? WHERE changes()=1")
      .bind(w.player, clean(iname) || w.item_name, blob, `Buy request #${w.id} filled by ${clean(fname)}`, t),
    env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,note,created) SELECT ?, 'coins', ?, ?, ?, ? WHERE changes()=1")
      .bind(filler, w.price, w.item_name, `Sold to ${clean(w.player_name)} (buy request #${w.id})`, t),
  ]);
  if (r[0].meta.changes !== 1) return err("GONE", "Someone else filled this buy request first");
  await trade(env, { kind: "want", ref: w.id, buyer: w.player, buyer_name: w.player_name, seller: filler, seller_name: fname,
    item_name: clean(iname) || w.item_name, qty: Math.max(1, num(qty, 1)), price: w.price, currency: "coins" }, t).run();
  ansage(env, "sale", `💰 **Vente** (demande d'achat n°${w.id} sur ${DC(w.server)}): **${DC(clean(iname) || w.item_name)}** pour ${w.price} coins - ${DC(fname)} → ${DC(w.player_name)}`, w.server);
  return ok("WANT", `Buy request #${w.id} filled: ${clean(w.player_name)} gets ${clean(iname) || clean(w.item_name)}, your ${round2(w.price)} coins are in your mailbox.`);
}
// version 8u: ShopWant list [player] | cancel <nr> [reason] - buy requests; cancel gives the coins back to the requester's mailbox
async function rconGesuch(env, w, dry, t) {
  const art = String(w[0] || "list").toLowerCase();
  if (art === "list") {
    const wer = clean(w.slice(1).join(" ")).toLowerCase();
    const r = (await env.DB.prepare("SELECT * FROM wants WHERE status='open' AND ends_at>? ORDER BY id DESC LIMIT 200").bind(t).all()).results
      .filter((x) => !wer || String(x.player_name).toLowerCase().includes(wer) || x.player === wer);
    if (!r.length) return "OK|No open buy requests" + (wer ? ` of "${wer}".` : ".");
    return `OK|${r.length} open buy request${r.length === 1 ? "" : "s"}:\n` + r.slice(0, 40).map((x) =>
      `#${x.id} ${clean(x.player_name)} (${clean(x.server)}) wants ${clean(x.item_name)} x${x.qty}${x.req ? " (" + wantReqText(x.req) + ")" : ""} for ${round2(x.price)} coins`).join("\n")
      + (r.length > 40 ? `\n... ${r.length - 40} more` : "");
  }
  if (art === "cancel" || art === "remove") {
    const nr = Math.floor(num(w[1], 0)), grund = clean(w.slice(2).join(" "));
    const x = await env.DB.prepare("SELECT * FROM wants WHERE id=?").bind(nr).first();
    if (!x || x.status !== "open") return `ERR|There is no open buy request #${clean(w[1] || "")}.`;
    const txt = `cancel buy request #${nr} (${clean(x.item_name)} x${x.qty}) of ${clean(x.player_name)} and give ${round2(x.price)} coins back`;
    if (dry) return "OK|DRY RUN - would " + txt;
    const r = await env.DB.batch([
      env.DB.prepare("UPDATE wants SET status='cancelled' WHERE id=? AND status='open'").bind(nr),
      env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,note,created) SELECT player, 'coins', price, 'coins', ?, ? FROM wants WHERE id=? AND changes()=1")
        .bind(`Buy request #${nr} cancelled by an admin${grund ? ": " + grund : ""}`, t, nr),
    ]);
    return r[0].meta.changes ? `OK|${txt.charAt(0).toUpperCase() + txt.slice(1)} - done (coins are in the player's mailbox).` : `ERR|Buy request #${nr} is no longer open.`;
  }
  return "ERR|Use: ShopWant list [player] | cancel <nr> [reason]";
}
// ShopOffer cancel <nr> [reason] / ShopAuction cancel <nr> [reason]: item back to the seller, highest bid back to the bidder
async function rconAbbrechen(env, auktion, w, dry, t) {
  const was = auktion ? "auction" : "offer";
  if (String(w[0] || "").toLowerCase() !== "cancel") return `ERR|Use: Shop${auktion ? "Auction" : "Offer"} cancel <nr> [reason]`;
  const nr = Math.floor(num(w[1], 0)), grund = clean(w.slice(2).join(" "));
  const l = await env.DB.prepare("SELECT * FROM listings WHERE id=?").bind(nr).first();
  if (!l || l.status !== "open" || (auktion ? l.kind !== "auction" : !String(l.kind).startsWith("shop"))) return `ERR|There is no open ${was} #${nr}.`;
  const txt = `cancel ${was} #${nr} ${clean(l.item_name)} of ${clean(l.seller_name)}${auktion && l.bidder ? ` and give ${l.cur_bid} ${waehrung(l)} back to ${clean(l.bidder_name)}` : ""}`;
  if (dry) return "OK|DRY RUN - would " + txt;
  const notizText = `Your ${was} #${nr} (${clean(l.item_name)}) was cancelled by an admin${grund ? ": " + grund : ""}.`;
  const st = [
    env.DB.prepare("UPDATE listings SET status='withdrawn' WHERE id=? AND status='open'").bind(nr),
    env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,item_blob,note,created) SELECT seller, 'item', CASE WHEN per_unit=1 THEN qty ELSE 0 END, item_name, item_blob, ?, ? FROM listings WHERE id=? AND changes()=1")
      .bind(`${auktion ? "Auction" : "Offer"} #${nr} cancelled by an admin`, t, nr),
    notiz(env, l.seller, notizText + " The item is back in your mailbox.", t),
  ];
  if (auktion && l.bidder) {
    st.push(zahlung(env, l, l.bidder, l.cur_bid, `Auction #${nr} was cancelled by an admin - your bid back`, t));
    st.push(notiz(env, l.bidder, `Auction #${nr} (${clean(l.item_name)}) was cancelled by an admin${grund ? ": " + grund : ""}. Your bid of ${l.cur_bid} ${waehrung(l)} is back in your mailbox.`, t));
  }
  const r = await env.DB.batch(st);
  if (r[0].meta.changes !== 1) return `ERR|The ${was} #${nr} is no longer open.`;
  return `OK|${txt.charAt(0).toUpperCase() + txt.slice(1)}${grund ? " - reason: " + grund : ""}.`;
}
// version 8o: minimum prices for offers and auctions (switch, default off)
// version 9a: blueprints also per category ("Blueprints: Weapons"; without its own price the general "Blueprints" price counts)
const MP_KAT = ["Resources", "Weapons", "Armor", "Saddles", "Blueprints", "Dinos", "Skins", "Consumables", "Ammo", "Structures", "Artifacts & Trophies", "Other",
  "Blueprints: Weapons", "Blueprints: Armor", "Blueprints: Saddles", "Blueprints: Structures", "Blueprints: Consumables", "Blueprints: Ammo", "Blueprints: Other"];
const MP_QUAL = ["primitive", "ramshackle", "apprentice", "journeyman", "mastercraft", "ascendant"];
// version 9a: the admin panel sends the words of the player's language (e.g. "Waffen", "(Überragend)") - understand them too
const mpNorm = (x) => String(x ?? "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
const MP_KAT_FREMD = { ressourcen: "Resources", ressources: "Resources", recursos: "Resources", waffen: "Weapons", armes: "Weapons", armas: "Weapons",
  ruestung: "Armor", ruestungen: "Armor", armure: "Armor", armadura: "Armor", saettel: "Saddles", selles: "Saddles", sillas: "Saddles",
  bauplaene: "Blueprints", bauplan: "Blueprints", plans: "Blueprints", planos: "Blueprints", kreaturen: "Dinos", verbrauchsgueter: "Consumables",
  consommables: "Consumables", consumibles: "Consumables", munition: "Ammo", munitions: "Ammo", municion: "Ammo", strukturen: "Structures",
  estructuras: "Structures", artefaktetrophaeen: "Artifacts & Trophies", artefactstrophees: "Artifacts & Trophies", artefactosytrofeos: "Artifacts & Trophies",
  aspectos: "Skins", sonstiges: "Other", autres: "Other", otros: "Other" };
const MP_QUAL_FREMD = { primitiv: 0, primitif: 0, primitivo: 0, klapprig: 1, behelfsmaessig: 1, delabre: 1, destartalado: 1, lehrling: 2, apprenti: 2, aprendiz: 2,
  geselle: 3, compagnon: 3, oficial: 3, meisterhaft: 4, meisterwerk: 4, meister: 4, maitre: 4, chefdoeuvre: 4, maestro: 4, ueberragend: 5, aufgestiegen: 5, ascendent: 5, ascendente: 5 };
const mpKat = (x) => { const v = mpNorm(x);
  if (!v) return "";
  for (const bp of ["blueprints", "blueprint", "bauplaene", "bauplan"]) if (v.startsWith(bp) && v.length > bp.length) {
    const rest = v.slice(bp.length), u = rest.length >= 3 ? mpKat(rest) : "";
    if (u) return MP_KAT.find((k) => k === "Blueprints: " + u) || "Blueprints: Other"; }
  return MP_KAT_FREMD[v] || MP_KAT.find((k) => { const kk = mpNorm(k); return kk === v || kk.startsWith(v) && v.length >= 3 || kk === v + "s"; }) || ""; };
const mpQual = (x) => { const v = mpNorm(x); if (/^[0-5]$/.test(v)) return num(v); const i = MP_QUAL.indexOf(v); return i >= 0 ? i : (MP_QUAL_FREMD[v] ?? -1); };
// version 8s: more rule kinds. Keys: global | cat|<Category>[|q<0-5>] | bp|<item Blueprint>[|q<0-5>] (per piece, quality = item tier)
//   | dino|<creature Blueprint> (coins per level) | dinoflat|<creature Blueprint> (coins for any level)
//   | dinolvl|<creature Blueprint or *>|<from level> (coins from this level on; * = every creature) | adminshop (percent of the admin shop price)
// Dinos: the rules of the creature's own blueprint count (highest of flat, its level steps, per level); only without them the
// level steps for every creature (*), and only without those the category Dinos (per level). Global and admin shop % always count too.
const mpQ = (k) => k.includes("|q") ? " " + MP_QUAL[num(k.split("|q")[1])] : "";
const mpText = (k) => {
  if (k === "global") return "every offer and auction (global)";
  if (k === "adminshop") return "items of the admin shop (% of the admin shop price)";
  const f = k.split("|");
  if (f[0] === "bp") return rconName(f[1]) + mpQ(k) + " (per piece)";
  if (f[0] === "dino") return rconName(f[1]) + " (per level)";   // version 8r
  if (f[0] === "dinoflat") return rconName(f[1]) + " (any level)";
  if (f[0] === "dinolvl") return (f[1] === "*" ? "every creature" : rconName(f[1])) + ` from level ${num(f[2])}`;
  return `${f[1]}${mpQ(k)}${f[1] === "Dinos" ? " (per level)" : " (per piece)"}`;
};
async function mpLesen(env) {
  const an = await env.DB.prepare("SELECT v FROM kv WHERE k='minprice_on'").first();
  const bpv = await env.DB.prepare("SELECT v FROM kv WHERE k='blueprints_trade'").first();
  const r = (await env.DB.prepare("SELECT k, coins, name FROM minprice ORDER BY k").all()).results;
  const regeln = new Map(r.map((x) => [x.k, num(x.coins)]));
  const as = new Map();   // class -> lowest admin shop price per piece (only read when the % rule exists)
  const asBp = new Map();   // version 8z: the same for blueprints - a blueprint is only compared with the blueprint's own price
  if (regeln.has("adminshop")) {
    const c = await env.DB.prepare("SELECT data FROM cluster_cfg WHERE id=1").first();
    for (const z of String((c && c.data) || "").split("\n")) {
      if (!z.startsWith("A|")) continue;
      const f = z.split("|"), d = f.slice(3);
      if (d[0] === "P" || !String(d[1] || "").startsWith("/")) continue;   // not supply packs
      const stk = round2(num(f[1]) / Math.max(1, d[0] === "D" ? 1 : num(d[2], 1)));
      const ziel = d[14] === "1" ? asBp : as;
      if (!ziel.has(d[1]) || stk < ziel.get(d[1])) ziel.set(d[1], stk);
    }
  }
  return { an: !!(an && an.v === "1"), bpAus: !!(bpv && bpv.v === "0"), regeln, liste: r, as, asBp };
}
// needed coins for a listing; tokens = 14th field split by "," (class paths, Q<n>, BP, L<n>)
function mpPruefen(R, kind, cat, iname, iinfo, qty, price, tokens) {
  const pfade = tokens.filter((x) => x.startsWith("/"));
  const q = (tokens.find((x) => /^Q[0-5]$/.test(x)) || "").slice(1);
  const bp = tokens.includes("BP");
  let lvl = num((tokens.find((x) => /^L\d+$/.test(x)) || "").slice(1), 0);
  let kat = bp ? "Blueprints" : (mpKat(cat) || clean(cat));
  if (bp) {   // version 9a: price of this kind of blueprint first, otherwise the general blueprint price
    const u = mpKat("Blueprints " + clean(cat)) || "Blueprints: Other";
    if (R.regeln.has("cat|" + u) || q !== "" && R.regeln.has(`cat|${u}|q${q}`)) kat = u;
  }
  const hat = (k) => R.regeln.has(k), wert = (k) => R.regeln.get(k) || 0;
  const pdino = pfade.find((x) => hat("dino|" + x) || hat("dinoflat|" + x) || [...R.regeln.keys()].some((k) => k.startsWith(`dinolvl|${x}|`))) || "";
  const istDino = kat === "Dinos" || !!pdino;
  if (istDino && !lvl) lvl = num(((String(iname) + " " + String(iinfo)).match(/Lvl\.?\s*(\d+)/i) || [])[1], 1);
  lvl = Math.max(1, lvl);
  const stufe = (wer) => {   // highest "from level" step <= lvl
    let best = -1, c = 0;
    for (const [k, v] of R.regeln) {
      const f = k.split("|");
      if (f[0] !== "dinolvl" || f[1] !== wer) continue;
      const ab = num(f[2]);
      if (ab <= lvl && ab > best) { best = ab; c = v; }
    }
    return best >= 0 ? { c, ab: best } : null;
  };
  let stk = 0, grund = "";
  const nimm = (c, g) => { if (c > stk) { stk = round2(c); grund = g; } };
  const pItem = !istDino && (pfade.find((x) => q !== "" && hat(`bp|${x}|q${q}`)) || pfade.find((x) => hat("bp|" + x)));
  if (pItem) {
    const k = q !== "" && hat(`bp|${pItem}|q${q}`) ? `bp|${pItem}|q${q}` : "bp|" + pItem;
    nimm(wert(k), rconName(pItem) + mpQ(k));
  } else if (pdino) {
    const n = rconName(pdino);
    if (hat("dinoflat|" + pdino)) nimm(wert("dinoflat|" + pdino), `${n}`);
    const s = stufe(pdino); if (s) nimm(s.c, `${n} from level ${s.ab}`);
    if (hat("dino|" + pdino)) nimm(wert("dino|" + pdino) * lvl, `${n} level ${lvl}`);
  } else if (istDino && stufe("*")) {
    const s = stufe("*"); nimm(s.c, `creatures from level ${s.ab}`);
  } else {
    const kq = q !== "" && hat(`cat|${kat}|q${q}`) ? `cat|${kat}|q${q}` : `cat|${kat}`;
    if (hat(kq)) {
      if (kat === "Dinos") nimm(wert(kq) * lvl, `${kat} level ${lvl}`);
      else nimm(wert(kq), kat + mpQ(kq));
    }
  }
  const proc = wert("adminshop");   // version 8s: % of the admin shop price (per piece / per creature)
  if (proc > 0) {   // version 8y/8z: finished items against the finished item's price, blueprints only against the blueprint's price
    const pr = bp ? R.asBp : R.as, pa = pfade.find((x) => pr.has(x));
    if (pa) nimm(round2(pr.get(pa) * proc / 100), `${round2(proc)}% of the admin shop price of ${rconName(pa)}`);
  }
  const g = wert("global");
  const proStk = kind === "shopunit";
  const proStueck = !istDino;   // creatures: the rule is for one creature
  const noetig = round2(Math.max(g, proStk || !proStueck ? stk : stk * Math.max(1, qty)));
  if (num(price) >= noetig || noetig <= 0) return "";
  const was = kind === "auction" ? "minimum bid" : proStk ? "price per piece" : "price";
  const teil = stk > 0 && noetig > g ? ` (${grund}: ${stk} coins${proStk ? " each" : proStueck && qty > 1 ? " each x " + qty : ""})` : "";
  return `Too cheap: the lowest allowed ${was} for this is ${noetig} coins${teil}`;
}
const MP_HILFE = "ERR|Use: ShopMarket minprice list | on | off | global <coins> | category <Resources|Weapons|Armor|Saddles|Blueprints|Dinos|Skins|...> <coins> [quality 0-5] | <item Blueprint> <coins> [quality 0-5] | dino <creature Blueprint> <coins per level> | dinoflat <creature Blueprint> <coins> | dinolevel <creature Blueprint or all> <from level> <coins> | adminshop <percent of the admin shop price> | remove <the same without coins> (add dry=1 to only see what would happen; bulk: POST /admin/minprice/import). Blueprint trading: ShopMarket blueprints on|off";
// one rule from words (without "remove"): -> { k, rest } or { fehler }
function mpSchluessel(r, weg) {
  const a0 = String(r[0] || "").toLowerCase();
  const qual = (x) => { if (x === undefined) return ""; const qq = mpQual(x); return qq < 0 ? null : "|q" + qq; };
  const QF = "Quality must be 0-5 or primitive, ramshackle, apprentice, journeyman, mastercraft, ascendant.";
  if (a0 === "global") return { k: "global", rest: r.slice(1) };
  if (a0 === "adminshop") return { k: "adminshop", rest: r.slice(1) };
  if (a0 === "dino" || a0 === "dinoflat") {
    const kl = rconKlasse(r[1]);
    if (!kl) return { fehler: `Use: ShopMarket minprice ${a0} <creature Blueprint> <coins${a0 === "dino" ? " per level" : ""}>` };
    return { k: `${a0}|${kl}`, rest: r.slice(2) };
  }
  if (a0 === "dinolevel" || a0 === "dinolvl") {
    const wer = ["all", "*", "any"].includes(String(r[1] || "").toLowerCase()) ? "*" : rconKlasse(r[1]);
    const ab = Math.floor(num(r[2], NaN));
    if (!wer || !(ab >= 1 && ab <= 100000)) return { fehler: "Use: ShopMarket minprice dinolevel <creature Blueprint or all> <from level> <coins>" };
    return { k: `dinolvl|${wer}|${ab}`, rest: r.slice(3) };
  }
  if (a0 === "category" || a0 === "cat") {
    const kat = mpKat(r[1]);
    if (!kat) return { fehler: `Unknown category "${clean(r[1] || "")}". Use one of: ${MP_KAT.join(", ")}` };
    const qq = qual(r[weg ? 2 : 3]);
    if (qq === null) return { fehler: QF };
    return { k: `cat|${kat}${qq}`, rest: r.slice(2) };
  }
  const kl = rconKlasse(r[0]);
  if (!kl) return { fehler: MP_HILFE.slice(4) };
  const qq = qual(r[weg ? 1 : 2]);   // version 8s: <item Blueprint> <coins> [quality]
  if (qq === null) return { fehler: QF };
  return { k: `bp|${kl}${qq}`, rest: r.slice(1) };
}
async function rconMindest(env, w, dry, t) {
  const art = String(w[0] || "list").toLowerCase();
  const R = await mpLesen(env);
  const kv = (v) => env.DB.prepare("INSERT INTO kv(k,v) VALUES('minprice_on',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(v).run();
  if (art === "list" || art === "show") {
    const z = R.liste.map((x) => `${mpText(x.k)}: ${round2(x.coins)}${x.k === "adminshop" ? "%" : ""}`);
    return `OK|Minimum prices are ${R.an ? "ON" : "OFF"}. ` + (z.length ? z.join(", ") : "No minimum prices set yet.") + (R.an ? "" : " (turn on with: ShopMarket minprice on)") + ` Blueprints can ${R.bpAus ? "NOT " : ""}be traded.`;
  }
  if (art === "blueprints" || art === "blueprint") return rconBauplaene(env, w.slice(1), dry);   // version 8s: also via ShopMinPreis in the game
  if (art === "on" || art === "off") {
    if (dry) return `OK|DRY RUN - would turn minimum prices ${art}`;
    await kv(art === "on" ? "1" : "0");
    return `OK|Minimum prices are now ${art.toUpperCase()}${art === "on" && !R.liste.length ? " - no prices set yet" : ""}.`;
  }
  if (art === "set" || ((art === "remove" || art === "delete") && w[1] && !["global", "category", "cat", "dino", "dinoflat", "dinolevel", "dinolvl", "adminshop"].includes(String(w[1]).toLowerCase()) && !String(w[1]).startsWith("/"))) {
    // admin panel: set <global|category|Blueprint> [quality] <coins>  /  remove <category> [quality]
    let x = w.slice(1);
    if (x.length > 2 && !String(x[0]).startsWith("/")) {   // version 9a: category of several words, e.g. "Blueprints: Weapons" or "Artefakte & Trophäen"
      const ende = art === "set" ? x.length - 1 : x.length;
      for (let i = ende; i >= 2; i--) if (mpKat(x.slice(0, i).join(" "))) { x = [mpKat(x.slice(0, i).join(" ")).replace(/[ :&]+/g, "_"), ...x.slice(i)]; break; }
    }
    const was = String(x[0] || "");
    if (!was) return MP_HILFE;
    const coins = art === "set" ? x[x.length - 1] : undefined;
    const q = art === "set" ? (x.length >= 3 ? x[1] : undefined) : x[1];
    const qa = q !== undefined && String(q) !== "" && String(q).toLowerCase() !== "any" ? [q] : [];
    if (was.toLowerCase() === "global") return rconMindest(env, art === "set" ? ["global", coins] : ["remove", "global"], dry, t);
    if (was.startsWith("/")) return rconMindest(env, art === "set" ? [was, coins, ...qa] : ["remove", was, ...qa], dry, t);
    return rconMindest(env, art === "set" ? ["category", was, coins, ...qa] : ["remove", "category", was, ...qa], dry, t);
  }
  const weg = art === "remove" || art === "delete";
  const s = mpSchluessel(weg ? w.slice(1) : w, weg);
  if (s.fehler) return "ERR|" + s.fehler;
  const k = s.k;
  if (weg) {
    if (dry) return `OK|DRY RUN - would remove the minimum price for ${mpText(k)}`;
    const d = await env.DB.prepare("DELETE FROM minprice WHERE k=?").bind(k).run();
    return d.meta.changes ? `OK|Minimum price removed: ${mpText(k)}.` : `ERR|There was no minimum price for ${mpText(k)}.`;
  }
  const coins = num(s.rest[0], NaN);
  if (!(coins >= 0) || coins > 100000000 || (k === "adminshop" && coins > 1000)) return "ERR|Please give the " + (k === "adminshop" ? "percent (0-1000)" : "coins (0 or more)") + ". " + MP_HILFE.slice(4);
  if (coins === 0) {
    if (dry) return `OK|DRY RUN - would remove the minimum price for ${mpText(k)}`;
    await env.DB.prepare("DELETE FROM minprice WHERE k=?").bind(k).run();
    return `OK|Minimum price removed: ${mpText(k)}.`;
  }
  const einh = k === "adminshop" ? "%" : " coins";
  if (dry) return `OK|DRY RUN - would set the minimum price for ${mpText(k)} to ${round2(coins)}${einh}`;
  await env.DB.prepare("INSERT INTO minprice(k,coins,name,created) VALUES(?,?,?,?) ON CONFLICT(k) DO UPDATE SET coins=excluded.coins, created=excluded.created")
    .bind(k, round2(coins), mpText(k), t).run();
  return `OK|Minimum price for ${mpText(k)}: ${round2(coins)}${einh}.${R.an ? "" : " Minimum prices are still OFF - turn on with: ShopMarket minprice on"}`;
}
// version 8s: ShopMarket blueprints on|off|show - may blueprints be listed in player shops / auctions? (default on)
async function rconBauplaene(env, w, dry) {
  const art = String(w[0] || "show").toLowerCase();
  const R = await mpLesen(env);
  if (!["on", "off"].includes(art)) return `OK|Blueprints can ${R.bpAus ? "NOT " : ""}be traded in player shops and auctions. Change with: ShopMarket blueprints on|off`;
  if (dry) return `OK|DRY RUN - would turn blueprint trading ${art}`;
  await env.DB.prepare("INSERT INTO kv(k,v) VALUES('blueprints_trade',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(art === "on" ? "1" : "0").run();
  return `OK|Blueprint trading is now ${art.toUpperCase()}${art === "off" ? " - new offers and auctions with blueprints are refused (open ones stay)" : ""}.`;
}
// version 8r: bulk import of minimum prices (POST /admin/minprice/import). One rule per line:
//   <Blueprint> <coins> [quality] | dino <creature Blueprint> <coins per level> | dinoflat <creature Blueprint> <coins>
//   | dinolevel <creature Blueprint or all> <from level> <coins> | category <Category> <coins> [quality 0-5 or name] | global <coins> | adminshop <percent>
//   coins 0 = remove the rule. Optional first line "dry=1" (nothing is saved). Empty lines and lines starting with "#" or "//" are skipped.
const MP_IMPORT_MAX = 5000;
function mpImportZeile(z) {   // -> { k, coins } or { fehler }
  const w = z.split(/\s+/).filter(Boolean);
  const s = mpSchluessel(w, false);
  if (s.fehler) return { fehler: s.fehler.replace(/^Use: ShopMarket minprice /, "expected: ").replace(/^Unknown category/, "unknown category") };
  const c = num(s.rest[0], NaN);
  if (!(c >= 0 && c <= 100000000) || (s.k === "adminshop" && c > 1000)) return { fehler: "coins missing or not a number from 0 to 100000000" };
  const extra = s.k.startsWith("cat|") || s.k.startsWith("bp|") ? (s.k.includes("|q") ? 1 : 0) : 0;
  if (s.rest.length > 1 + extra) return { fehler: `too many words` };
  return { k: s.k, coins: round2(c) };
}
async function mpImport(env, body, t) {
  let zeilen = String(body || "").split(/\r?\n/);
  let dry = false;
  const erste = zeilen.findIndex((z) => z.trim() !== "");
  if (erste >= 0 && /^dry=1$/i.test(zeilen[erste].trim())) { dry = true; zeilen[erste] = ""; }
  const echte = zeilen.map((z, i) => ({ z: z.trim(), nr: i + 1 })).filter((x) => x.z && !x.z.startsWith("#") && !x.z.startsWith("//"));
  if (echte.length > MP_IMPORT_MAX) return err("LIMIT", `At most ${MP_IMPORT_MAX} lines per import (got ${echte.length})`);
  const R = await mpLesen(env);
  const stand = new Map(R.regeln);   // rules as they will be after the lines before
  const fehler = [], st = [];
  let n = 0;
  for (const x of echte) {
    const e = mpImportZeile(x.z);
    if (e.fehler) { fehler.push(`line ${x.nr}: ${e.fehler}: ${clean(x.z).slice(0, 120)}`); continue; }
    if (e.coins === 0) {
      if (!stand.has(e.k)) continue;   // nothing to remove
      stand.delete(e.k); n++;
      st.push(env.DB.prepare("DELETE FROM minprice WHERE k=?").bind(e.k));
    } else {
      if (stand.get(e.k) === e.coins) continue;   // unchanged
      stand.set(e.k, e.coins); n++;
      st.push(env.DB.prepare("INSERT INTO minprice(k,coins,name,created) VALUES(?,?,?,?) ON CONFLICT(k) DO UPDATE SET coins=excluded.coins, created=excluded.created")
        .bind(e.k, e.coins, mpText(e.k), t));
    }
  }
  if (!dry) for (let i = 0; i < st.length; i += 90) await env.DB.batch(st.slice(i, i + 90));   // ~90 statements per D1 batch
  return new Response([["OK", n, fehler.length, ...(dry ? ["dry"] : [])].join("|"), ...fehler.slice(0, 20)].join("\n"),
    { headers: { "content-type": "text/plain; charset=utf-8" } });
}
// ShopMarket block <Blueprint> [name] | unblock <Blueprint> | list - cluster-wide trade blacklist
async function rconSperre(env, w, dry, wer, t) {
  const art = String(w[0] || "list").toLowerCase();
  if (art === "minprice") return rconMindest(env, w.slice(1), dry, t);
  if (art === "blueprints" || art === "blueprint") return rconBauplaene(env, w.slice(1), dry);   // version 8s
  if (art === "list") {
    const r = (await env.DB.prepare("SELECT name, path FROM blacklist ORDER BY name").all()).results;
    return r.length ? "OK|Blocked for trading: " + r.map((x) => `${clean(x.name)} (${x.path})`).join(", ") : "OK|The trade blacklist is empty.";
  }
  const k = rconKlasse(w[1]);
  if (!["block", "unblock"].includes(art) || !k) return "ERR|Use: ShopMarket block <Blueprint> [name] | unblock <Blueprint> | list | minprice ...";
  const name = clean(w.slice(2).join(" ")) || rconName(k);
  if (art === "unblock") {
    if (dry) return `OK|DRY RUN - would allow trading ${name} again`;
    const r = await env.DB.prepare("DELETE FROM blacklist WHERE path=?").bind(k).run();
    return r.meta.changes ? `OK|Trading allowed again on every map: ${name}` : `ERR|${name} was not blocked.`;
  }
  if (dry) return `OK|DRY RUN - would block ${name} for trading on every map`;
  await env.DB.prepare("INSERT INTO blacklist(path,name,added_by,created) VALUES(?,?,?,?) ON CONFLICT(path) DO UPDATE SET name=excluded.name").bind(k, name, clean(wer), t).run();
  return `OK|Blocked for trading on every map of the cluster: ${name}. Players can no longer put it up in a player shop or auction.`;
}
// ShopLink remove <player> - remove the Discord link
async function rconLink(env, w, dry) {
  if (String(w[0] || "").toLowerCase() !== "remove") return "ERR|Use: ShopLink remove <player>";
  const f = await spielerFinden(env, w.slice(1).join(" "));
  if (f.fehler) return "ERR|" + f.fehler.replace(/\*\*/g, "");
  const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM discord_links WHERE player=?").bind(f.a.player).first()).n;
  if (!num(n)) return `ERR|${clean(f.a.name)} has no Discord link.`;
  if (dry) return `OK|DRY RUN - would remove the Discord link of ${clean(f.a.name)}`;
  await env.DB.prepare("DELETE FROM discord_links WHERE player=?").bind(f.a.player).run();
  return `OK|Discord link of ${clean(f.a.name)} (${f.a.player}) removed.`;
}
// ShopMail coins <player> <amount> [note] | item <player> <Blueprint> [quantity] [quality 0-5] - into the player's mailbox
async function rconPost(env, w, dry, t) {
  const art = String(w[0] || "").toLowerCase();
  if (!["coins", "item"].includes(art)) return "ERR|Use: ShopMail coins <player> <amount> [note] | item <player> <Blueprint> [quantity] [quality 0-5]";
  const f = await spielerFinden(env, w[1] || "");
  if (f.fehler) return "ERR|" + f.fehler.replace(/\*\*/g, "");
  if (art === "coins") {
    const menge = num(w[2], NaN), note = clean(w.slice(3).join(" ")) || "From an admin";
    if (!(menge > 0)) return "ERR|Please give an amount (more than 0).";
    if (menge > RCON_MAX_COINS) return `ERR|At most ${RCON_MAX_COINS} coins per command.`;
    if (dry) return `OK|DRY RUN - would put ${round2(menge)} coins into the mailbox of ${clean(f.a.name)}`;
    await env.DB.batch([
      env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,note,created) VALUES(?, 'coins', ?, 'coins', ?, ?)").bind(f.a.player, round2(menge), note, t),
      env.DB.prepare("INSERT INTO notices(player,text,created) VALUES(?,?,?)").bind(f.a.player, `An admin sent you ${round2(menge)} coins - they are in your mailbox.`, t),
    ]);
    return `OK|${round2(menge)} coins are in the mailbox of ${clean(f.a.name)} (${f.a.player}).`;
  }
  const k = rconKlasse(w[2]);
  if (!k) return "ERR|Please give the blueprint path of the item.";
  const menge = Math.min(Math.max(Math.floor(num(w[3], 1)), 1), 10000), q = /^[0-5]$/.test(String(w[4] || "")) ? num(w[4]) : 0;
  const name = `${rconName(k)} x${menge}`;
  const def = q > 0 ? ["I", k, menge, "1", "0", "0", "", "", "", "", "", name, "", q].join("|") : ["S", k, menge, "100", "0", "0", "", "", "", "", "", name, "0"].join("|");
  if (dry) return `OK|DRY RUN - would put ${name}${q > 0 ? " (quality " + q + ")" : ""} into the mailbox of ${clean(f.a.name)}`;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,item_blob,note,created) VALUES(?, 'adminshop', 1, ?, ?, ?, ?)").bind(f.a.player, name, def, "From an admin", t),
    env.DB.prepare("INSERT INTO notices(player,text,created) VALUES(?,?,?)").bind(f.a.player, `An admin sent you ${name} - it is in your mailbox.`, t),
  ]);
  return `OK|${name}${q > 0 ? " (quality " + q + ")" : ""} is in the mailbox of ${clean(f.a.name)} (${f.a.player}).`;
}

// ---------- version 8p: console trading for a player (B1) and read commands (B3)
const zeitT = (u) => new Date(num(u) * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";
async function rconHandel(env, kind, w, dry, t, intern, j) {
  const f = await spielerFinden(env, w[0] || "");
  if (f.fehler) return "ERR|" + f.fehler.replace(/\*\*/g, "");
  const ref = kind === "lotto" ? 0 : Math.floor(num(w[1], 0));
  const menge = kind === "lotto" ? Math.floor(num(w[1], 0)) : kind === "bid" ? round2(num(w[2], 0)) : Math.max(1, Math.floor(num(w[2], 1)));
  if (kind !== "lotto" && !(ref > 0)) return "ERR|Please give the number (#) after the player.";
  if (!(menge > 0)) return kind === "bid" ? "ERR|Please give the bid in coins." : "ERR|Please give the number of tickets.";
  if (dry) {
    const pr = await pruefen(env, f.a.player, kind, ref, menge, t);
    return pr.err ? "ERR|" + pr.msg : `OK|DRY RUN - would ${kind === "bid" ? "bid" : "buy"} for ${clean(f.a.name)}: ${pr.name}${kind === "bid" ? "" : pr.n > 1 && kind !== "lotto" ? " x" + pr.n : ""} - ${pr.cost} coins (balance in the database ${round2(f.a.coins)})`;
  }
  const a = await intern("/bot/buy", "POST", [f.a.player, kind, ref, menge, j.id].join("|"));
  const x = a.split("|");
  if (a.startsWith("OK|DONE")) return `OK|${clean(f.a.name)}: ${x[2]}. Coins left: ${x[3]}.`;
  if (a.startsWith("OK|QUEUED")) return `OK|${clean(f.a.name)} is online - the game does it within about a minute and shows the result there (order #${x[2]}).`;
  return "ERR|" + (x[2] || a);
}
async function rconListingInfo(env, w) {
  const l = await env.DB.prepare("SELECT * FROM listings WHERE id=?").bind(Math.floor(num(w[0], 0))).first();
  if (!l) return `ERR|There is no offer or auction #${clean(w[0] || "")}.`;
  const wa = waehrung(l);
  const teile = [`#${l.id} ${l.kind === "auction" ? "auction" : "offer"} (${l.status})`, `${clean(l.item_name)} x${l.qty}`,
    l.item_info ? "info: " + clean(l.item_info).slice(0, 300) : "", l.item_cls ? "class: " + clean(String(l.item_cls).split(",").filter((z) => z.startsWith("/")).join(", ")).slice(0, 200) : "",
    l.kind === "auction" ? `minimum bid ${l.price} ${wa}, highest bid ${l.cur_bid}${l.bidder_name ? " by " + clean(l.bidder_name) : ""}${l.buy_now > 0 ? ", buy now " + l.buy_now : ""}, ends ${zeitT(l.ends_at)}`
      : `price ${l.price} ${wa}${l.per_unit ? " each" : ""}`,
    `seller ${clean(l.seller_name)} (${l.seller}) on ${clean(l.server)}`, `created ${zeitT(l.created)}`];
  return "OK|" + teile.filter(Boolean).join(" - ");
}
async function rconGebote(env, w) {
  const id = Math.floor(num(w[0], 0));
  const a = await env.DB.prepare("SELECT * FROM listings WHERE id=? AND kind='auction'").bind(id).first();
  if (!a) return `ERR|There is no auction #${clean(w[0] || "")}.`;
  const b = (await env.DB.prepare("SELECT player, name, amount, source, created FROM bids WHERE listing=? ORDER BY id DESC LIMIT 15").bind(id).all()).results;
  const kopf = `Auction #${id} ${clean(a.item_name)} (${a.status}) - highest bid ${a.cur_bid}${a.bidder_name ? " by " + clean(a.bidder_name) : ""}`;
  return "OK|" + kopf + (b.length ? " - bids: " + b.map((x) => `${x.amount} by ${clean(x.name)} (${x.player}, ${x.source}, ${zeitT(x.created)})`).join(" / ") : " - no bid history (recorded since backend 8p)");
}
async function rconTickets(env, w, t) {
  await lottoZiehen(env, t);
  const L = await lottoCfg(env);
  if (!L || L.status !== "open") return `OK|The lottery is closed right now (last winner: ${clean(L && L.last_name) || "-"}).`;
  const kopf = `Lottery round ${L.round} - jackpot ${round2(L.pot)} coins - ticket ${round2(L.price)} coins - draw ${zeitT(L.ends_at)}`;
  if (w[0]) {
    const f = await spielerFinden(env, w.join(" "));
    if (f.fehler) return "ERR|" + f.fehler.replace(/\*\*/g, "");
    const m = await env.DB.prepare("SELECT n, paid FROM lotto_tickets WHERE round=? AND player=?").bind(L.round, f.a.player).first();
    return `OK|${kopf} - ${clean(f.a.name)} has ${num(m && m.n)} tickets (paid ${round2(num(m && m.paid))} coins).`;
  }
  const z = (await env.DB.prepare("SELECT player_name, player, n FROM lotto_tickets WHERE round=? AND n>0 ORDER BY n DESC LIMIT 20").bind(L.round).all()).results;
  return "OK|" + kopf + (z.length ? " - tickets: " + z.map((x) => `${clean(x.player_name)} (${x.player}) ${x.n}`).join(", ") : " - no tickets yet");
}
async function rconRadZeit(env, art, w, dry, t) {
  const { w: rad } = await radLesen(env);
  const pause = Math.max(0, Math.round(num(rad.pause) * 60));
  const reset = w.some((x) => String(x).toLowerCase() === "reset");
  const wer = w.filter((x) => String(x).toLowerCase() !== "reset").join(" ");
  if (reset && wer.toLowerCase() === "all") {
    if (dry) return "OK|DRY RUN - would reset the lucky wheel wait time of every player";
    const r = await env.DB.prepare("DELETE FROM cooldowns WHERE cd_key='WHEEL'").run();
    return `OK|Lucky wheel wait time reset for ${r.meta.changes} players (game servers with mod version 20+ ask the backend, so it counts at once).`;
  }
  if (!wer) {
    const z = (await env.DB.prepare("SELECT c.player, a.name, c.free_at FROM cooldowns c LEFT JOIN accounts a ON a.player=c.player WHERE c.cd_key='WHEEL' AND c.free_at>? ORDER BY c.free_at LIMIT 25").bind(t).all()).results;
    return `OK|Lucky wheel: one spin every ${round2(num(rad.pause))} min.` + (z.length ? " Waiting: " + z.map((x) => `${clean(x.name || "?")} (${x.player}) ${Math.ceil(Math.min(x.free_at - t, pause) / 60)} min`).join(", ") : " Nobody is waiting.");
  }
  const f = await spielerFinden(env, wer);
  if (f.fehler) return "ERR|" + f.fehler.replace(/\*\*/g, "");
  if (reset) {
    if (dry) return `OK|DRY RUN - would reset the lucky wheel wait time of ${clean(f.a.name)}`;
    await env.DB.prepare("DELETE FROM cooldowns WHERE player=? AND cd_key='WHEEL'").bind(f.a.player).run();
    return `OK|Lucky wheel wait time of ${clean(f.a.name)} (${f.a.player}) reset - they can spin again now.`;
  }
  const cd = await env.DB.prepare("SELECT free_at FROM cooldowns WHERE player=? AND cd_key='WHEEL' AND free_at>?").bind(f.a.player, t).first();
  const rest = cd ? Math.min(cd.free_at - t, pause) : 0;
  return `OK|${clean(f.a.name)} (${f.a.player}): ` + (rest > 0 ? `next lucky wheel spin in ${Math.ceil(rest / 60)} min (${zeitT(t + rest)}).` : "can spin the lucky wheel now.");
}
// version 8q: ShopWheel spin <player> - spin for a player who is offline (coins from the database, prize into the mailbox,
// same wait time as game + Discord). Online players spin in the game (the game holds their coins while they play).
async function rconRadSpin(env, w, dry, t) {
  if (!w.length) return "ERR|Use: ShopWheel spin <player or ARK ID>";
  const f = await spielerFinden(env, w.join(" "));
  if (f.fehler) return "ERR|" + f.fehler.replace(/\*\*/g, "");
  const p = f.a.player;
  if (await istOnline(env, p, t)) return `ERR|${clean(f.a.name)} is online right now - they spin in the game (shop -> Lucky Wheel); while online the game holds their coins.`;
  const d = await radDrehen(env, p, num(f.a.coins), t);
  if (d.err) return "ERR|" + d.msg.replace("You can", `${clean(f.a.name)} can`).replace("You need", `${clean(f.a.name)} needs`);
  if (dry) return `OK|DRY RUN - would spin the lucky wheel for ${clean(f.a.name)} (${d.preis} coins; they have ${round2(f.a.coins)})`;
  if (d.preis > 0 && !(await abziehen(env, p, d.preis, "Console: lucky wheel spin", "console", t)))
    return `ERR|${clean(f.a.name)} needs ${d.preis} coins (has ${await balance(env, p)}).`;
  const g = d.g, st = [];
  if (g.art === "C") st.push(env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,note,created) VALUES(?, 'coins', ?, 'coins', ?, ?)")
    .bind(p, round2(num(g.wert)), "Lucky wheel prize (console)", t));
  else st.push(env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,item_blob,note,created) VALUES(?, 'adminshop', 1, ?, ?, ?, ?)")
    .bind(p, clean(g.name), g.wert, "Lucky wheel prize (console)", t));
  st.push(trade(env, { kind: "wheel", ref: d.nr + 1, buyer: p, buyer_name: f.a.name, seller_name: "LUCKY WHEEL", item_name: g.name, qty: 1, price: d.preis, source: "console" }, t));
  if (d.pause > 0) st.push(env.DB.prepare("INSERT INTO cooldowns(player,cd_key,free_at) VALUES(?, 'WHEEL', ?) ON CONFLICT(player,cd_key) DO UPDATE SET free_at=excluded.free_at").bind(p, d.frei));
  await env.DB.batch(st);
  return `OK|${clean(f.a.name)} spun the lucky wheel and won ${clean(g.name)} (in the mailbox). Coins left: ${await balance(env, p)}.`;
}
async function rconCoinsCheck(env, w, t) {
  const f = await spielerFinden(env, w.join(" "));
  if (f.fehler) return "ERR|" + f.fehler.replace(/\*\*/g, "");
  const o = await env.DB.prepare("SELECT server, seen FROM online WHERE player=?").bind(f.a.player).first();
  const l = (await env.DB.prepare("SELECT delta, balance, reason, source, created FROM ledger WHERE player=? ORDER BY id DESC LIMIT 10").bind(f.a.player).all()).results;
  const post = await env.DB.prepare("SELECT COALESCE(SUM(amount),0) AS c, COUNT(*) AS n FROM mailbox WHERE player=? AND claimed=0 AND type='coins'").bind(f.a.player).first();
  const on = o && o.seen > t - ONLINE_SECONDS;
  return `OK|${clean(f.a.name)} (${f.a.player}): ${round2(f.a.coins)} coins in the database` + (on ? ` - online on ${clean(o.server)} (while online the game is in charge; its changes arrive one booking every 10 s)` : ` - offline${o ? ", last seen " + zeitT(o.seen) + " on " + clean(o.server) : ""}`) +
    ` - mailbox: ${round2(post.c)} coins in ${num(post.n)} letters` + (l.length ? " - last bookings: " + l.map((x) => `${x.delta > 0 ? "+" : ""}${round2(x.delta)} = ${round2(x.balance)} (${clean(x.reason)}, ${x.source}, ${zeitT(x.created)})`).join(" / ") : "");
}
async function rconLinkSetzen(env, wer, discordId, dry, t) {
  const did = String(discordId || "").replace(/[^0-9]/g, "");
  if (did.length < 5) return "ERR|Use: ShopLink <player or ARK ID> <Discord user ID (numbers)> | ShopLink remove <player>";
  const f = await spielerFinden(env, wer);
  if (f.fehler) return "ERR|" + f.fehler.replace(/\*\*/g, "");
  if (dry) return `OK|DRY RUN - would link ${clean(f.a.name)} (${f.a.player}) with Discord user ${did}`;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM discord_links WHERE player=? OR discord_id=?").bind(f.a.player, did),
    env.DB.prepare("INSERT INTO discord_links(discord_id,player,name,dname,created) VALUES(?,?,?,?,?)").bind(did, f.a.player, clean(f.a.name), "", t),
  ]);
  return `OK|${clean(f.a.name)} (${f.a.player}) is now linked with Discord user ${did}.`;
}
async function rconNeu(env, befehl, art, a, dry, t, intern, j) {
  const r = a.slice(2);
  if (befehl === "shopmarket" && art === "buy") return rconHandel(env, "shop", r, dry, t, intern, j);
  if (befehl === "shopoffer" && art === "buy") return rconHandel(env, "shop", r, dry, t, intern, j);
  if (befehl === "shopadminshop" && art === "buy") return rconHandel(env, "admin", r, dry, t, intern, j);
  if (befehl === "shopauction" && art === "bid") return rconHandel(env, "bid", r, dry, t, intern, j);
  if (befehl === "shopauction" && art === "buynow") return rconHandel(env, "buynow", r, dry, t, intern, j);
  if (befehl === "shoplottery" && art === "buy") return rconHandel(env, "lotto", r, dry, t, intern, j);
  if (befehl === "shoplottery" && art === "tickets") return rconTickets(env, r, t);
  if (befehl === "shopauction" && art === "bids") return rconGebote(env, r);
  if (["shopmarket", "shopoffer", "shopauction"].includes(befehl) && art === "info") return rconListingInfo(env, r);
  if (befehl === "shopwheel" && (art === "next" || art === "cooldown")) return rconRadZeit(env, art, r, dry, t);
  if (befehl === "shopwheel" && art === "spin") return rconRadSpin(env, r, dry, t);   // version 8q
  if (befehl === "shopcoins" && art === "check") return rconCoinsCheck(env, r, t);
  if (befehl === "shoplink" && a.length >= 3 && art !== "remove") return rconLinkSetzen(env, a[1], a[2], dry, t);
  return null;
}

async function rconBefehl(env, wer, text, t) {
  const w = String(text || "").trim().split(/\s+/).filter(Boolean);
  const id = (w.find((x) => /^id=/i.test(x)) || "").slice(3), dry = w.some((x) => /^dry=1$/i.test(x));
  const a = w.filter((x) => !/^(id|dry)=/i.test(x));
  const rid = id ? "rcon-" + id.slice(0, 80) : "";
  const alt = rid ? await remembered(env, rid) : null;
  if (alt) return "OK|Already done (id=" + clean(id) + "): " + (await alt.text()).replace(/^(OK|ERR)\|/, "");
  const intern = async (path, method = "GET", body = undefined) => (await handle(new Request("https://intern" + path, {
    method, headers: { "X-Shop-Key": env.SHOP_KEY }, body }), env)).text();
  const ohneMd = async (r) => String((await r.json()).data.content).replace(/\*\*/g, "").replace(/`/g, "");
  const j = { rcon: true, id: rid || "rcon-" + t + "-" + Math.random().toString(36).slice(2, 8) };
  const befehl = (a[0] || "").toLowerCase(), art = (a[1] || "show").toLowerCase();
  let antwort = await rconNeu(env, befehl, art, a, dry, t, intern, j);   // version 8p
  if (antwort !== null) { /* done */ } else if (befehl === "shopstatus") {
    const o = await env.DB.prepare("SELECT COUNT(*) AS n FROM online WHERE seen>?").bind(t - ONLINE_SECONDS).first();
    const c = await env.DB.prepare("SELECT version FROM cluster_cfg WHERE id=1").first();
    const m = (String((await env.DB.prepare("SELECT data FROM cluster_cfg WHERE id=1").first() || {}).data || "").split("\n").find((z) => z.startsWith("M|")) || "M|?|?|?").split("|");
    const dk = await env.DB.prepare("SELECT v FROM kv WHERE k='discord_cmds_result'").first().catch(() => null);
    antwort = (dk ? "" : "") + `OK|Backend version ${BUILD} reachable - ${num(o.n)} players online in the cluster - admin shop ${m[1] === "1" ? "on" : "off"}, player shops ${m[2] === "1" ? "on" : "off"}, auctions ${m[3] === "1" ? "on" : "off"} - settings version ${c ? num(c.version) : 0}${dk ? " - Discord commands: " + clean(dk.v) : ""}`;
  } else if (befehl === "shopcoins") {
    if (!["balance", "show", "give", "take", "set"].includes(art)) antwort = "ERR|Use: ShopCoins balance|give|take|set <player> [amount] [reason]";
    else {
      const ziel = a[2] || "", menge = num(a[3], NaN), grund = a.slice(4).join(" ");
      if (art !== "balance" && art !== "show" && !(menge >= 0)) antwort = "ERR|Please enter an amount (0 or more).";
      else if (menge > RCON_MAX_COINS) antwort = `ERR|At most ${RCON_MAX_COINS} coins per command.`;
      else if (dry) {
        const f = await spielerFinden(env, ziel);
        const menge_ = art === "take" ? round2(Math.max(0, Math.min(menge, num(f.a ? f.a.coins : 0)))) : menge;   // version 8r: take clamps at 0
        antwort = f.fehler ? "ERR|" + f.fehler.replace(/\*\*/g, "") : `OK|DRY RUN - would ${art} ${art === "balance" || art === "show" ? "" : menge_ + " coins "}for ${clean(f.a.name)} (${f.a.player}, now ${round2(f.a.coins)} coins)${art === "take" && menge_ < menge ? " - the balance stops at 0" : ""}${grund ? " - reason: " + clean(grund) : ""}`;
      } else {
        const txt = await ohneMd(await discordAdmin("admin-coins", { action: art === "balance" ? "show" : art, player: ziel, amount: menge }, j, env, t, clean(wer), intern));
        antwort = (txt.startsWith("❌") ? "ERR|" : "OK|") + txt.replace(/^[^\w(]+/u, "") + (grund ? " - reason: " + clean(grund) : "");
      }
    }
  } else if (befehl === "shoplottery" || (befehl === "shopwheel" && art !== "prize")) {
    const opt = { action: art === "on" && befehl === "shoplottery" ? "start" : (art === "off" && befehl === "shoplottery" ? "stop" : art), value: a[2] };
    if (dry && art !== "show") antwort = `OK|DRY RUN - would run ${befehl === "shoplottery" ? "lottery" : "wheel"} ${opt.action}${a[2] !== undefined ? " " + clean(a[2]) : ""}`;
    else {
      const txt = await ohneMd(await discordAdmin(befehl === "shoplottery" ? "admin-lotto" : "admin-wheel", opt, j, env, t, clean(wer), intern));
      antwort = (txt.startsWith("❌") ? "ERR|" : "OK|") + txt.replace(/^[^\w(]+/u, "");
    }
  } else if (befehl === "shopadminshop") {
    antwort = await rconAdminShop(env, a.slice(1), dry, t);
  } else if (befehl === "shopsettings") {
    antwort = await rconSettings(env, a.slice(1), dry, t);
  } else if (befehl === "shopwheel" && art === "prize") {
    antwort = await rconRadGewinne(env, a.slice(2), dry, t);
  } else if (befehl === "shopoffer" || befehl === "shopauction") {
    antwort = await rconAbbrechen(env, befehl === "shopauction", a.slice(1), dry, t);
  } else if (befehl === "shopmarket") {
    antwort = await rconSperre(env, a.slice(1), dry, wer, t);
  } else if (befehl === "shopcontract" || befehl === "shopcontracts") {   // version 9a
    antwort = await rconAuftrag(env, a.slice(1).join(" "), dry, t);
  } else if (befehl === "shopwant") {   // version 8u
    antwort = await rconGesuch(env, a.slice(1), dry, t);
  } else if (befehl === "shoplink") {
    antwort = await rconLink(env, a.slice(1), dry);
  } else if (befehl === "shopmail") {
    antwort = await rconPost(env, a.slice(1), dry, t);
  } else antwort = "ERR|Unknown command. Use ShopStatus, ShopCoins, ShopAdminShop, ShopSettings, ShopWheel, ShopLottery, ShopOffer, ShopAuction, ShopMarket, ShopWant, ShopContract, ShopLink or ShopMail (extra: id=<order id>, dry=1). Admin shop rows per map: ShopAdminShop db servers | db list [map] | db remove <id>. Trading for a player: ShopMarket buy <player> <nr> [qty], ShopAuction bid <player> <nr> <coins> | buynow <player> <nr>, ShopAdminShop buy <player> <nr> [qty], ShopLottery buy <player> <tickets>.";
  antwort = antwort.replace(/\n+/g, " / ");
  if (rid && !dry && antwort.startsWith("OK|")) await remember(env, rid, new Response(antwort));
  await env.DB.prepare("INSERT INTO rcon_log(order_id,sender,command,answer,created) VALUES(?,?,?,?,?)")
    .bind(id.slice(0, 80), clean(wer), String(text || "").slice(0, 500), antwort.slice(0, 2000), t).run().catch(() => null);
  return antwort;
}

async function discordBefehl(j, env) {
  deutscheBefehleUebersetzen(j);
  await migrate(env);
  if (j.type !== 2 || !j.data) return dAntwort("Unknown request.");
  const t = now();
  const user = (j.member && j.member.user) || j.user || {};
  const uid = String(user.id || ""), uname = clean(user.global_name || user.username || "?");
  const opt = {}; for (const o of j.data.options || []) opt[o.name] = o.value;
  const intern = async (path, method = "GET", text = undefined) => (await handle(new Request("https://intern" + path, {
    method, headers: { "X-Shop-Key": env.SHOP_KEY }, body: text }), env)).text();
  const cmd = j.data.name;
  if (cmd.startsWith("admin-")) return discordAdmin(cmd, opt, j, env, t, uname, intern);
  if (cmd === "link") {
    const code = String(opt.code || "").trim().toUpperCase();
    const c = await env.DB.prepare("SELECT player, name FROM link_codes WHERE code=? AND expires>?").bind(code, t).first();
    if (!c) return dAntwort("❌ This code is unknown or expired. In the game: shop window → **Send Coins** → **Link Discord** gives you a new code (valid 10 minutes).");
    await env.DB.batch([
      env.DB.prepare("INSERT INTO discord_links(discord_id,player,name,dname,created) VALUES(?,?,?,?,?) ON CONFLICT(discord_id) DO UPDATE SET player=excluded.player, name=excluded.name, dname=excluded.dname, created=excluded.created")
        .bind(uid, c.player, c.name, uname, t),
      env.DB.prepare("DELETE FROM link_codes WHERE code=?").bind(code),
    ]);
    return dAntwort(`✅ Linked with your ARK character **${clean(c.name)}**. Now you can use /balance, /offers, /auctions, /shop, /buyoffer, /buy and /bid - bought items go to your mailbox in the game.`);
  }
  const link = await env.DB.prepare("SELECT player, name FROM discord_links WHERE discord_id=?").bind(uid).first();
  if (cmd === "unlink") {
    await env.DB.prepare("DELETE FROM discord_links WHERE discord_id=?").bind(uid).run();
    return dAntwort(link ? "✅ The link was removed." : "You were not linked.");
  }
  const suche = String(opt.search || "").toLowerCase();
  const passt = (...f) => !suche || f.some((x) => String(x || "").toLowerCase().includes(suche));
  if (cmd === "offers" || cmd === "auctions") {
    const { zeilen } = zeilenText(await intern(`/listings?kind=${cmd === "offers" ? "shop" : "auction"}&limit=500`));
    const treffer = zeilen.filter((f) => passt(f[6], f[3], f[4], f[5])).slice(0, 15);
    if (!treffer.length) return dAntwort(suche ? `Nothing found for "${clean(opt.search)}".` : (cmd === "offers" ? "There are no offers right now." : "There are no auctions right now."));
    const wa = (f) => (f[10] ? clean(String(f[10]).split(";")[1] || "items") : "coins");
    const z = treffer.map((f) => cmd === "offers"
      ? `**#${f[0]}** ${f[6]} x${f[8]} - ${f[9]} ${wa(f)}${f[14] === "1" ? " each" : ""} - ${f[3]} (${f[4]})`
      : `**#${f[0]}** ${f[6]} - ${num(f[11]) > 0 ? "highest bid " + f[11] : "minimum bid " + f[9]} ${wa(f)}${num(f[18]) > 0 ? ", buy now " + f[18] : ""} - ends ${dZeit(f[13])} - ${f[3]}`);
    const tipp = cmd === "offers" ? "Buy with `/buyoffer <number>` (offers with a price in items can only be bought in the game)." : "Bid with `/bid <number> <amount>`.";
    return dAntwort(z.join("\n") + "\n" + tipp);
  }
  if (cmd === "shop") {
    const { zeilen } = zeilenText(await intern("/bot/shop"));
    const treffer = zeilen.filter((f) => passt(f[1], f[2])).slice(0, 20);
    if (!treffer.length) return dAntwort(suche ? `Nothing found for "${clean(opt.search)}".` : "The admin shop is empty.");
    return dAntwort(treffer.map((f) => `**#${f[0]}** ${f[1]} - ${f[3]} coins${num(f[4]) > 0 ? ` (once per ${f[4]} min)` : ""}`).join("\n") + "\nBuy with `/buy <number>`.");
  }
  if (!link) return dAntwort("🔗 Link your account first: in the game open the shop → **Send Coins** → **Link Discord**, then type `/link <code>` here.");
  if (cmd === "balance") {
    const a = await intern(`/coins?player=${encodeURIComponent(link.player)}`);
    const f = a.split("|");
    return dAntwort(a.startsWith("OK") ? `💰 **${clean(link.name)}** has **${f[1]} coins**.` : "❌ " + (f[2] || "No coin account yet - log in once on a server of the cluster."));
  }
  if (cmd === "wheel" || cmd === "spin") {
    const { w, gew, summe } = await radLesen(env);
    if (!w.on_ || !gew.length || summe <= 0) return dAntwort("🎡 The lucky wheel is turned off right now.");
    const cd = await env.DB.prepare("SELECT free_at FROM cooldowns WHERE player=? AND cd_key='WHEEL' AND free_at>?").bind(link.player, t).first();
    const rest = cd ? Math.min(cd.free_at - t, Math.round(num(w.pause) * 60)) : 0;
    if (cmd === "wheel") {
      const z = gew.map((g) => `• **${clean(g.name)}** - ${round2((g.gewicht / summe) * 100)} %`);
      return dAntwort(`🎡 **Lucky wheel** - ${round2(w.price)} coins per spin${num(w.pause) > 0 ? `, one spin every ${round2(w.pause)} min` : ""}\n${z.join("\n")}\n` +
        (rest > 0 ? `⏳ Your next spin: in ${Math.ceil(rest / 60)} min.` : "Spin with `/spin`."));
    }
    if (rest > 0) return dAntwort(`⏳ You can spin again in ${Math.ceil(rest / 60)} min.`);
    if (await istOnline(env, link.player, t)) return dAntwort("🎮 You are in the game right now - spin the lucky wheel there (shop → Lucky Wheel).");
    const preis = round2(w.price);
    if (preis > 0 && !(await abziehen(env, link.player, preis, "Discord: lucky wheel spin", "discord", t)))
      return dAntwort(`❌ Not enough coins (${preis} needed, you have ${await balance(env, link.player)}).`);
    let r = zufall(1000000) / 1000000 * summe, g = gew[gew.length - 1];
    for (const x of gew) { if (r < x.gewicht) { g = x; break; } r -= x.gewicht; }
    const st = [];
    if (g.art === "C") st.push(env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,note,created) VALUES(?, 'coins', ?, 'coins', ?, ?)")
      .bind(link.player, round2(num(g.wert)), "Lucky wheel prize (Discord)", t));
    else st.push(env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,item_blob,note,created) VALUES(?, 'adminshop', 1, ?, ?, ?, ?)")
      .bind(link.player, clean(g.name), g.wert, "Lucky wheel prize (Discord)", t));
    st.push(trade(env, { kind: "wheel", buyer: link.player, buyer_name: link.name, seller_name: "LUCKY WHEEL", item_name: g.name, qty: 1, price: preis, source: "discord" }, t));
    if (num(w.pause) > 0) st.push(env.DB.prepare("INSERT INTO cooldowns(player,cd_key,free_at) VALUES(?, 'WHEEL', ?) ON CONFLICT(player,cd_key) DO UPDATE SET free_at=excluded.free_at")
      .bind(link.player, t + Math.round(num(w.pause) * 60)));
    await env.DB.batch(st);
    return dAntwort(`🎉 You won **${clean(g.name)}**! It is in your mailbox (in the game: shop → Mailbox). Coins left: **${await balance(env, link.player)}**.`);
  }
  if (cmd === "buyoffer" || cmd === "buy" || cmd === "bid") {
    const rid = "dc-" + j.id;
    const a = cmd === "bid"
      ? await intern("/bot/bid", "POST", [link.player, num(opt.id), num(opt.amount), rid].join("|"))
      : await intern("/bot/buy", "POST", [link.player, cmd === "buy" ? "admin" : "shop", num(opt.id), Math.max(1, num(opt.amount, 1)), rid].join("|"));
    const f = a.split("|");
    if (a.startsWith("OK|DONE")) return dAntwort(`✅ ${f[2]}. Your coins: **${f[3]}**.`);
    if (a.startsWith("OK|QUEUED")) return dAntwort("⏳ You are online right now - the game does it within about a minute and shows you the result there.");
    return dAntwort("❌ " + (f[2] || a));
  }
  return dAntwort("Unknown command.");
}

async function handle(req, env) {
  if (!env.SHOP_KEY || req.headers.get("X-Shop-Key") !== env.SHOP_KEY) return err("KEY", "Wrong or missing shop key", 403);
  await migrate(env);
  // Ended auctions are finished by the cron trigger every 5 minutes; as a backup (cron not set up) also here, at most once a minute.
  if (now() - letztesSettle > 60) { letztesSettle = now(); try { await settle(env, 20); } catch (e) { /* next time */ } }
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const q = url.searchParams;
  const t = now();
  if (req.method !== "GET" && !WIEDERHOLBAR.has(path)) CACHE.clear();   // version 8p: settings may change -> no old cache

  if (req.method === "GET") {
    if (path === "/ping") return ok("shopauctions", VERSION, t);
    if (path === "/discord/commands") return new Response(JSON.stringify(DISCORD_CMDS), { headers: { "content-type": "application/json; charset=utf-8" } });   // 8i: what is registered at Discord
    if (path === "/listings") {
      const kind = q.get("kind") === "auction" ? "auction" : "shop";
      const lim = Math.min(Math.max(num(q.get("limit"), 100), 1), 500);
      // Shop offers: newest first (with after=<id>: page through in ascending id order). Auctions: ending soonest first.
      const r = kind === "auction"
        ? await env.DB.prepare(`SELECT ${LISTING_SEL} FROM listings WHERE status='open' AND kind='auction' AND id>? AND ends_at>? ORDER BY ends_at LIMIT ?`)
          .bind(num(q.get("after")), t, lim).all()
        : q.get("after")
          ? await env.DB.prepare(`SELECT ${LISTING_SEL} FROM listings WHERE status='open' AND kind='shop' AND id>? ORDER BY id LIMIT ?`)
            .bind(num(q.get("after")), lim).all()
          : await env.DB.prepare(`SELECT ${LISTING_SEL} FROM listings WHERE status='open' AND kind='shop' ORDER BY id DESC LIMIT ?`)
            .bind(lim).all();
      return rows(await mitStats(env, r.results, t), [...LISTING_COLS, ...STATS_COLS, "buy_now", "item_cls"]);
    }
    if (path === "/online/list") {   // version 8f: players online in the whole cluster (pick list in the game), lines "P|id|name|map"
      const r = (await env.DB.prepare("SELECT o.player, o.server, a.name FROM online o LEFT JOIN accounts a ON a.player=o.player WHERE o.seen>? ORDER BY a.name LIMIT 80")
        .bind(t - ONLINE_SECONDS).all()).results;
      return new Response(["OK|" + r.length, ...r.map((x) => ["P", x.player, clean(x.name || "?"), clean(x.server)].map((y) => String(y).replace(/[|\r\n]/g, " ")).join("|"))].join("\n"),
        { headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    if (path === "/mine") {
      const r = await env.DB.prepare(`SELECT ${LISTING_SEL} FROM listings WHERE status='open' AND seller=? ORDER BY id`)
        .bind(q.get("player") || "").all();
      return rows(await mitStats(env, r.results, t), [...LISTING_COLS, ...STATS_COLS, "buy_now", "item_cls"]);
    }
    if (path === "/history") {   // version 5: a player's trades of the last <days> days (default 30), newest first
      const p = q.get("player") || "", days = Math.min(Math.max(num(q.get("days"), 30), 1), 90);
      const r = await env.DB.prepare("SELECT * FROM trades WHERE (buyer=? OR seller=?) AND created>? ORDER BY id DESC LIMIT 200")
        .bind(p, p, t - days * 86400).all();
      const hist = r.results.map((x) => ({ ...x, role: x.buyer === p ? "bought" : "sold", other: x.buyer === p ? x.seller_name : x.buyer_name }));
      if (q.get("fmt") === "market") return rows(hist.map(alsMarktZeile), MARKT_COLS());
      return rows(hist, ["created", "kind", "role", "item_name", "qty", "price", "currency", "other"]);
    }
    if (path === "/adminlog") {   // version 5: newest trades of the cluster + Discord admin coin changes, one text per row
      const lim = Math.min(Math.max(num(q.get("limit"), 100), 1), 300);
      const tr = await env.DB.prepare("SELECT * FROM trades ORDER BY id DESC LIMIT ?").bind(lim).all();
      const lg = await env.DB.prepare("SELECT l.*, a.name FROM ledger l LEFT JOIN accounts a ON a.player=l.player WHERE l.source='discord-admin' ORDER BY l.id DESC LIMIT ?").bind(lim).all();
      const alle = [
        ...tr.results.map((x) => ({ created: x.created, text: `${x.buyer_name || x.buyer} bought ${x.item_name} x${x.qty} from ${x.seller_name || x.seller} for ${x.price} ${x.currency} (${x.kind}${x.source !== "game" ? ", " + x.source : ""})` })),
        ...lg.results.map((x) => ({ created: x.created, text: `Discord admin: ${x.name || x.player} ${x.delta > 0 ? "+" : ""}${x.delta} coins (${x.reason})` })),
      ].sort((a, b) => b.created - a.created).slice(0, lim);
      if (q.get("fmt") === "market") return rows(alle.map((x, i) => ({ id: i + 1, kind: "log", seller_name: zeit(x.created), server: "cluster market", item_name: x.text, item_info: "", qty: 1, price: "", price_item: "x; " })), MARKT_COLS());
      return rows(alle, ["created", "text"]);
    }
    if (path === "/minprice/list") {   // version 9a: overview for admins (market window): every rule, then the admin shop items with their lowest price
      const R = await mpLesen(env), z = [];
      const zeile = (name, info, preis, einheit) => z.push({ id: z.length + 1, kind: "log", seller_name: R.an ? "Minimum prices ON" : "Minimum prices OFF", server: einheit, item_name: name, item_info: info, qty: 1, price: preis });
      const einzel = (x) => /^(bp|dino|dinoflat)\|/.test(x.k) || x.k.startsWith("dinolvl|/");   // general rules first, then the admin shop items, then single items/creatures
      const regel = (x) => {
        const f = x.k.split("|"), pfad = ["bp", "dino", "dinoflat"].includes(f[0]) || (f[0] === "dinolvl" && f[1] !== "*") ? f[1] : "";
        zeile(mpText(x.k), pfad || "Rule for " + mpText(x.k), round2(x.coins), ["dino"].includes(f[0]) || x.k.startsWith("cat|Dinos") ? "per level" : "coins");
      };
      for (const x of R.liste) if (x.k !== "adminshop" && !einzel(x)) regel(x);
      const proz = R.regeln.get("adminshop") || 0;
      if (proz > 0) {
        zeile(`Admin shop items: ${round2(proz)}%`, "Everything that is in the admin shop costs at least this % of its price there", 0, "percent rule");
        for (const [m, zus] of [[R.as, ""], [R.asBp, "[Blueprint] "]]) for (const [k, p] of m) zeile(zus + rconName(k), `Admin shop: ${round2(p)} each - ${round2(proz)}%`, round2(p * proz / 100), "per piece");
      }
      for (const x of R.liste) if (einzel(x)) regel(x);
      const such = String(q.get("q") || "").toLowerCase();
      return rows((such ? z.filter((x) => x.item_name.toLowerCase().includes(such)) : z).slice(0, 1500), LISTING_COLS);
    }
    if (path === "/contract/taken") {   // version 9a: contracts only one player can finish that are already gone
      const r = await env.DB.prepare("SELECT contract, player_name, created FROM contract_claims ORDER BY created DESC LIMIT 300").all();
      return rows(r.results, ["contract", "player_name", "created"]);
    }
    if (path === "/adminshop/servers") {   // version 5: maps with an admin shop list (for "copy from map")
      const r = await env.DB.prepare(`SELECT server, COUNT(*) AS n FROM adminshop WHERE active=1 AND server<>'' AND ${AS_FRISCH_SQL} GROUP BY server ORDER BY server`)
        .bind(t - ADMINSHOP_FRISCH).all();   // version 8r
      return rows(r.results, ["server", "n"]);
    }
    if (path === "/adminshop/export") {   // version 5: the admin shop list of one map: price|name|descr (descr contains "|")
      const r = await env.DB.prepare("SELECT price, name, descr FROM adminshop WHERE active=1 AND server=? ORDER BY id").bind(q.get("server") || "").all();
      return new Response(["OK|" + r.results.length, ...r.results.map((x) => `${round2(x.price)}|${clean(x.name)}|${String(x.descr).replace(/[\r\n]/g, " ")}`)].join("\n"),
        { headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    if (path === "/mailbox") {
      const r = await env.DB.prepare("SELECT id AS mail_id,type,amount,item_name,note,created FROM mailbox WHERE player=? AND claimed=0 ORDER BY id LIMIT 200")
        .bind(q.get("player") || "").all();
      return rows(r.results, ["mail_id", "type", "amount", "item_name", "note", "created"]);
    }
    if (path === "/wants" || path === "/wants/mine") {
      const lim = Math.min(Math.max(num(q.get("limit"), 100), 1), 200);
      const r = path === "/wants"
        ? await env.DB.prepare("SELECT * FROM wants WHERE status='open' AND ends_at>? ORDER BY id DESC LIMIT ?").bind(t, lim).all()
        : await env.DB.prepare("SELECT * FROM wants WHERE status='open' AND player=? ORDER BY id DESC LIMIT ?").bind(q.get("player") || "", lim).all();
      return rows(r.results.map(WANT_ROW), [...LISTING_COLS, ...STATS_COLS, "item_cls", "icon", "req"]);
    }
    if (path === "/economy") {   // economy overview for admins (one text line)
      const a = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(coins),0) AS c FROM accounts").first();
      const top = await env.DB.prepare("SELECT name, coins FROM accounts ORDER BY coins DESC LIMIT 5").all();
      const per = async (sec) => env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN currency='coins' THEN price ELSE 0 END),0) AS v FROM trades WHERE created>?").bind(t - sec).first();
      const d1 = await per(86400), d7 = await per(7 * 86400);
      const o = await env.DB.prepare("SELECT SUM(CASE WHEN kind='shop' THEN 1 ELSE 0 END) AS s, SUM(CASE WHEN kind='auction' THEN 1 ELSE 0 END) AS au FROM listings WHERE status='open'").first();
      const m = await env.DB.prepare("SELECT COALESCE(SUM(amount),0) AS c FROM mailbox WHERE claimed=0 AND type='coins'").first();
      const reich = top.results.map((x) => `${clean(x.name) || "?"} ${round2(x.coins)}`).join(", ") || "-";
      return ok(`Economy of the cluster: ${round2(a.c)} coins on ${a.n} accounts (average ${a.n ? round2(a.c / a.n) : 0}), ` +
        `${round2(m.c)} more waiting in mailboxes. Richest: ${reich}. Last 24 h: ${d1.n} trades (${round2(d1.v)} coins). ` +
        `Last 7 days: ${d7.n} trades (${round2(d7.v)} coins). Open now: ${num(o.s)} shop offers, ${num(o.au)} auctions.`);
    }
    if (path === "/notice") {   // login notice: unclaimed mailbox entries -> OK|total|sold|outbid|won|returned
      const r = await env.DB.prepare(`SELECT COUNT(*) AS n,
          SUM(CASE WHEN note LIKE 'Sold%' OR note LIKE 'Auction #% sold' THEN 1 ELSE 0 END) AS sold,
          SUM(CASE WHEN note LIKE 'You were outbid%' THEN 1 ELSE 0 END) AS outbid,
          SUM(CASE WHEN note LIKE 'Won auction%' THEN 1 ELSE 0 END) AS won,
          SUM(CASE WHEN note LIKE '%ended without bids' OR note = 'Withdrawn offer' THEN 1 ELSE 0 END) AS ret
        FROM mailbox WHERE player=? AND claimed=0`).bind(q.get("player") || "").first();
      return ok(num(r.n), num(r.sold), num(r.outbid), num(r.won), num(r.ret));
    }
    if (path === "/settle") return ok(await settle(env));
    if (path === "/blacklist") {
      const r = await env.DB.prepare("SELECT name FROM blacklist ORDER BY name").all();
      const names = r.results.map((x) => clean(x.name));
      return ok(names.length ? `Trade blacklist of the cluster (${names.length}): ${names.join(", ")}`
        : "The trade blacklist of the cluster is empty.");
    }
    if (path === "/stats") {
      const a = await env.DB.prepare("SELECT COUNT(*) AS n FROM listings WHERE status='open' AND kind='shop'").first();
      const b = await env.DB.prepare("SELECT COUNT(*) AS n FROM listings WHERE status='open' AND kind='auction'").first();
      const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM mailbox WHERE claimed=0").first();
      return ok(a.n, b.n, c.n);
    }
    if (path === "/coins") {
      const p = q.get("player") || "";
      const a = await env.DB.prepare("SELECT coins, name FROM accounts WHERE player=?").bind(p).first();
      if (!a) return err("NOACCOUNT", "This player has no coin account yet (logs in once on a server with the cluster market)");
      const srv = await istOnline(env, p, t);
      return ok(round2(a.coins), clean(a.name), srv ? 1 : 0, clean(srv));
    }
    if (path === "/adminshop" || path === "/bot/shop") {
      const r = await env.DB.prepare(`SELECT MIN(id) AS id,name,category,price,cooldown_min,cd_key,descr FROM adminshop WHERE active=1 AND ${AS_FRISCH_SQL} GROUP BY descr, price ORDER BY category, name`)
        .bind(t - ADMINSHOP_FRISCH).all();   // version 8r: only servers that synced within 7 days
      return rows(r.results, path === "/bot/shop" ? ["id", "name", "category", "price", "cooldown_min"]
        : ["id", "name", "category", "price", "cooldown_min", "cd_key", "descr"]);
    }
    if (path === "/bot/order") {
      await env.DB.prepare("UPDATE orders SET status='failed', result='The game did not report back - please check in the game', done_at=? WHERE status='running' AND picked_at<?")
        .bind(t, t - ORDER_TIMEOUT).run();
      const o = await env.DB.prepare("SELECT status, result FROM orders WHERE id=?").bind(num(q.get("id"))).first();
      if (!o) return err("NOORDER", "Unknown order");
      return ok(o.status, clean(o.result));
    }
    if (path === "/trades") {
      const lim = Math.min(Math.max(num(q.get("limit"), 50), 1), 200);
      const p = q.get("player") || "";
      const r = p
        ? await env.DB.prepare("SELECT * FROM trades WHERE buyer=? OR seller=? ORDER BY id DESC LIMIT ?").bind(p, p, lim).all()
        : await env.DB.prepare("SELECT * FROM trades ORDER BY id DESC LIMIT ?").bind(lim).all();
      return rows(r.results, ["id", "kind", "ref", "buyer", "buyer_name", "seller", "seller_name", "item_name", "qty", "price", "currency", "source", "created"]);
    }
    if (path === "/cfg") {   // version 8e: cluster settings -> "OK|version|week" + the stored lines + "Y|def~~sold" (weekly limits, this week)
      const c = await env.DB.prepare("SELECT data, version FROM cluster_cfg WHERE id=1").first();
      const wo = woche(t);
      const so = (await env.DB.prepare("SELECT def, n FROM as_sold WHERE week=?").bind(wo).all()).results;
      const zeilen = String((c && c.data) || "").split("\n").filter(Boolean);
      return new Response([["OK", c ? num(c.version) : 0, wo].join("|"), ...zeilen, ...so.map((x) => `Y|${x.def}~~${x.n}`)].join("\n"),
        { headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    if (path === "/wheel") {   // version 8
      const { w, gew } = await radLesen(env);
      return new Response([["OK", w.on_, round2(w.price), w.pause, w.version, gew.length].join("|"), ...gew.map((g) => g.zeile)].join("\n"),
        { headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    if (path === "/lotto") {   // version 6
      await lottoZiehen(env, t);
      const L = await lottoCfg(env);
      const player = q.get("player") || "";
      const tk = L.status === "open" ? (await env.DB.prepare("SELECT player, player_name, server, n FROM lotto_tickets WHERE round=? AND n>0 ORDER BY n DESC, player LIMIT 200").bind(L.round).all()).results : [];
      const alle = tk.reduce((a, x) => a + num(x.n), 0), mine = num((tk.find((x) => x.player === player) || {}).n);
      if (q.get("fmt") !== "market")
        return ok(L.on_, L.status, L.round, L.ends_at, round2(L.pot), round2(L.price), alle, mine, tk.length, L.auto, L.hours, round2(L.base),
          clean(L.last_name), round2(L.last_pot), L.last_tickets, L.last_at, t);
      const kopf = { id: L.round, kind: "lotto", seller: L.status, seller_name: lottoLetzte(L), server: "", category: L.on_ ? "1" : "0", item_name: "Jackpot",
        item_info: lottoInfo(L, mine, alle, tk.length, t, q.get("nl") === "1"), qty: mine, price: round2(L.pot), price_item: "", cur_bid: round2(L.price),
        bidder_name: L.auto ? "1" : "0", ends_at: L.ends_at, per_unit: alle, sales_n: tk.length, sales_avg: L.hours, sales_last: round2(L.base),
        buy_now: t, item_cls: "" };
      const zeilen = tk.map((x, i) => ({ id: i + 1, kind: "lottop", seller: x.player, seller_name: `${x.n} ticket${x.n === 1 ? "" : "s"}`, server: x.server, category: "",
        item_name: x.player_name || "?", item_info: `${x.n} tickets - ${round2((x.n / alle) * 100)}% chance`, qty: x.n,
        price: round2((x.n / alle) * 100), price_item: ";%", cur_bid: 0, bidder_name: "", ends_at: L.ends_at, per_unit: 0,
        sales_n: 0, sales_avg: 0, sales_last: 0, buy_now: 0, item_cls: "" }));
      return rows([kopf, ...zeilen], MARKT_COLS());
    }
    return err("PATH", "Unknown endpoint", 404);
  }

  if (req.method !== "POST") return err("METHOD", "Use GET or POST", 405);
  const body = await req.text();

  if (path === "/list") {
    const p = body.split("|");
    if (p.length < 13 || p.length > 14) return err("FORMAT", "Expected 13 or 14 fields");
    const [kind, seller, sname, server, cat, iname, iinfo, qty, price, pitem, hours, rid] = p;
    const classes = p.length >= 14 ? p[12] : "";
    const blob = p.length >= 14 ? p.slice(13).join("|") : p.slice(12).join("|");
    const old = await remembered(env, rid); if (old) return old;
    const cls = classes.split(",").map((c) => c.trim()).filter((c) => c.startsWith("/")).slice(0, 10);
    if (cls.length) {
      const b = await env.DB.prepare(`SELECT name FROM blacklist WHERE path IN (${cls.map(() => "?").join(",")}) LIMIT 1`).bind(...cls).first();
      if (b) return err("BLOCKED", `${clean(b.name)} is on the cluster's trade blacklist`);
    }
    if (!["shop", "shopunit", "auction", "want"].includes(kind)) return err("KIND", "kind must be shop, shopunit or auction");
    const perUnit = kind === "shopunit" ? 1 : 0;
    if (!seller || !blob) return err("FORMAT", "seller and item are required");
    // version 8v: kind "want", hours = buy request id: fill that buy request with this real item (the game took it from the inventory like for an offer)
    if (kind === "want") return remember(env, rid, await gesuchMitItem(env, num(hours), seller, sname, server, iname, qty, classes, blob, t));
    if (num(price) < 0) return err("PRICE", "Price can't be negative");
    if (pitem) {
      if (!String(pitem).startsWith("/")) return err("PRICEITEM", "Unknown price item");
      if (perUnit) return err("PRICEITEM", "Price per piece only works with coins");
      if (num(price) < 1 || Math.floor(num(price)) !== num(price)) return err("PRICE", "Item prices must be whole numbers (1 or more)");
    }
    const R = await mpLesen(env);
    if (R.bpAus && classes.split(",").map((c) => c.trim()).includes("BP")) return err("BLUEPRINT", "Blueprints can't be traded on this cluster (the admin turned it off)");   // version 8s
    if (!pitem) {   // version 8o: minimum prices (coin prices only)
      if (R.an && R.regeln.size) {
        const m = mpPruefen(R, kind, cat, iname, iinfo, Math.max(1, num(qty, 1)), price, classes.split(",").map((c) => c.trim()).filter(Boolean));
        if (m) return err("MINPRICE", m);
      }
    }
    let ends = 0, buyNow = 0;
    const [hStr, bnStr = ""] = String(hours).split(";");   // version 5: "hours;buy now price"
    if (kind === "auction") {
      if (!AUCTION_HOURS.includes(num(hStr))) return err("HOURS", "Duration must be 6, 12, 24, 72 or 168 hours");
      ends = t + num(hStr) * 3600;
      buyNow = round2(Math.max(0, num(bnStr)));
      if (buyNow > 0 && buyNow <= num(price)) return err("BUYNOW", "The buy now price must be higher than the minimum bid");
      if (buyNow > 0 && pitem && Math.floor(buyNow) !== buyNow) return err("BUYNOW", "Item prices must be whole numbers");
    }
    // version 8y: a blueprint must not look like the finished item - mark the name, and show the quality tier.
    // The game already sends "Q<n>" and "BP" in the 14th field, so older mod versions get this too.
    const mk = classes.split(",").map((c) => c.trim());
    const istBp = mk.includes("BP");
    const qStufe = (mk.find((x) => /^Q[0-5]$/.test(x)) || "").slice(1);
    const name = istBp && !/blueprint/i.test(iname) ? "[Blueprint] " + iname : iname;
    const zeigeQ = qStufe !== "" && (istBp || ["Weapons", "Armor", "Saddles"].includes(cat));
    const info = (istBp ? "BLUEPRINT - not the finished item  -  " : "") + (zeigeQ ? `Quality ${WANT_Q[num(qStufe)]}  -  ` : "") + iinfo;
    const r = await env.DB.prepare(
      "INSERT INTO listings(kind,seller,seller_name,server,category,item_name,item_info,item_blob,qty,price,price_item,ends_at,created,per_unit,buy_now,item_cls) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(perUnit ? "shop" : kind, seller, clean(sname), clean(server), clean(cat), clean(name), clean(info), blob,
        Math.max(1, num(qty, 1)), num(price), clean(pitem), ends, t, perUnit, buyNow, clean(cls[0] || "")).run();
    const cur = pitem ? DC(String(pitem).split(";")[1] || "items") : "coins";
    const lid = r.meta.last_row_id;
    if (kind === "auction") ansage(env, "new_auction", `🔨 **New auction #${lid}** on ${DC(server)}: **${DC(name)}** by ${DC(sname)} - minimum bid ${num(price)} ${cur}${buyNow > 0 ? `, buy now ${buyNow} ${cur}` : ""}, ends <t:${ends}:R>${pitem ? "" : ` - bid with \`/bid ${lid} <amount>\``}`, server);
    else ansage(env, "new_offer", `🛒 **New offer #${lid}** on ${DC(server)}: **${DC(name)}** x${Math.max(1, num(qty, 1))} for ${num(price)} ${cur}${perUnit ? " each" : ""} by ${DC(sname)}${pitem ? "" : ` - buy with \`/buyoffer ${lid}\``}`, server);
    return remember(env, rid, ok(r.meta.last_row_id));
  }

  if (path === "/buy") {
    const f = body.split("|");
    if (f.length < 5 || f.length > 7) return err("FORMAT", "Expected 5 to 7 fields");
    const [id, buyer, bname, rid, maxPrice, amount = "", pay = ""] = f;
    const old = await remembered(env, rid); if (old) return old;
    const l = await env.DB.prepare("SELECT * FROM listings WHERE id=?").bind(num(id)).first();
    if (!l || l.status !== "open") return remember(env, rid, err("SOLD", "This offer is no longer available"));
    if (l.kind === "auction") {   // version 5: buy now
      if (!(l.buy_now > 0)) return err("KIND", "Auctions can't be bought directly");
      if (l.ends_at <= t) return remember(env, rid, err("CLOSED", "This auction is over"));
      if (l.seller === buyer) return err("OWN", "You can't buy your own offer");
      const fwa = falscheWaehrung({ ...l, price: l.buy_now }, pay);
      if (fwa) return remember(env, rid, err("CURRENCY", fwa));
      if (l.buy_now > num(maxPrice, -1) + 0.005) return remember(env, rid, err("PRICE", `The price is ${l.buy_now} ${waehrung(l)}`));
      const ra = await env.DB.batch([
        env.DB.prepare("UPDATE listings SET status='sold', buyer=?, cur_bid=?, bidder=?, bidder_name=? WHERE id=? AND status='open' AND ends_at>? AND bidder=? AND cur_bid=?")
          .bind(buyer, l.buy_now, buyer, clean(bname), l.id, t, l.bidder, l.cur_bid),
        env.DB.prepare("INSERT INTO mailbox(player,type,item_name,item_blob,note,created) SELECT ?, 'item', item_name, item_blob, ?, ? FROM listings WHERE id=? AND changes()=1")
          .bind(buyer, `Bought now from ${clean(l.seller_name)} (auction #${l.id})`, t, l.id),
        zahlung(env, l, l.seller, l.buy_now, `Auction #${l.id} sold (buy now) to ${clean(bname)}`, t),
        zahlung(env, l, l.bidder, l.cur_bid, `You were outbid on auction #${l.id} (bought now)`, t),
        notiz(env, l.bidder, ueberbotenText(l, `${clean(bname)} bought it now`), t),
      ]);
      if (ra[0].meta.changes !== 1) return remember(env, rid, err("BUSY", "Someone else bid or bought at the same time, please try again"));
      await trade(env, { kind: "auction", ref: l.id, buyer, buyer_name: bname, seller: l.seller, seller_name: l.seller_name,
        item_name: l.item_name, qty: l.qty, price: l.buy_now, currency: waehrung(l) }, t).run();
      ansage(env, "sale", `💰 **Vente n°${l.id}** sur ${DC(l.server)} (achat immédiat): **${DC(l.item_name)}** x${l.qty} pour ${l.buy_now} ${DC(waehrung(l))} - ${DC(l.seller_name)} → ${DC(bname)}`, l.server);
      return remember(env, rid, ok(l.id, l.buy_now, l.seller, clean(l.seller_name), clean(l.item_name), l.qty, clean(waehrung(l))));
    }
    if (l.kind !== "shop") return err("KIND", "Auctions can't be bought directly");
    if (l.seller === buyer) return err("OWN", "You can't buy your own offer");
    const fw = falscheWaehrung(l, pay);
    if (fw) return remember(env, rid, err("CURRENCY", fw));
    if (l.per_unit) {
      const n = Math.floor(num(amount, 0));
      if (n < 1 || n > l.qty) return remember(env, rid, err("QTY", `Only ${l.qty} available`));
      const cost = round2(l.price * n);
      if (cost > num(maxPrice, -1) + 0.005) return remember(env, rid, err("PRICE", `The price is ${cost} coins for ${n}`));
      const rest = l.qty - n;
      const r1 = await env.DB.batch([
        rest > 0
          ? env.DB.prepare("UPDATE listings SET qty=? WHERE id=? AND status='open' AND qty=?").bind(rest, l.id, l.qty)
          : env.DB.prepare("UPDATE listings SET qty=0, status='sold', buyer=? WHERE id=? AND status='open' AND qty=?").bind(buyer, l.id, l.qty),
        env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,item_blob,note,created) SELECT ?, 'item', ?, item_name, item_blob, ?, ? FROM listings WHERE id=? AND changes()=1")
          .bind(buyer, n, `Bought ${n} from ${clean(l.seller_name)}`, t, l.id),
        env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,note,created) SELECT ?, 'coins', ?, ?, ?, ? WHERE changes()=1")
          .bind(l.seller, cost, l.item_name, `Sold ${n} to ${clean(bname)}`, t),
      ]);
      if (r1[0].meta.changes !== 1) return err("BUSY", "Someone else bought at the same time, please try again");
      await trade(env, { kind: "shop", ref: l.id, buyer, buyer_name: bname, seller: l.seller, seller_name: l.seller_name,
        item_name: l.item_name, qty: n, price: cost, currency: "coins" }, t).run();
      ansage(env, "sale", `💰 **Vente n°${l.id}** sur ${DC(l.server)}: **${DC(l.item_name)}** x${n} pour ${cost} coins - ${DC(l.seller_name)} → ${DC(bname)}`, l.server);
      return remember(env, rid, ok(l.id, cost, l.seller, clean(l.seller_name), clean(l.item_name), n, "coins"));
    }
    if (l.price > num(maxPrice, -1)) return remember(env, rid, err("PRICE", `The price is ${l.price} ${preisItem(l).cls ? preisItem(l).name : "coins"}`));
    const r = await env.DB.batch([
      env.DB.prepare("UPDATE listings SET status='sold', buyer=? WHERE id=? AND status='open'").bind(buyer, l.id),
      env.DB.prepare("INSERT INTO mailbox(player,type,item_name,item_blob,note,created) SELECT ?, 'item', item_name, item_blob, ?, ? FROM listings WHERE id=? AND changes()=1")
        .bind(buyer, `Bought from ${clean(l.seller_name)}`, t, l.id),
      zahlung(env, l, l.seller, l.price, `Sold to ${clean(bname)}`, t),
    ]);
    if (r[0].meta.changes !== 1) return remember(env, rid, err("SOLD", "This offer is no longer available"));
    await trade(env, { kind: "shop", ref: l.id, buyer, buyer_name: bname, seller: l.seller, seller_name: l.seller_name,
      item_name: l.item_name, qty: l.qty, price: l.price, currency: preisItem(l).cls ? preisItem(l).name : "coins" }, t).run();
    ansage(env, "sale", `💰 **Vente n°${l.id}** sur ${DC(l.server)}: **${DC(l.item_name)}** x${l.qty} pour ${l.price} ${DC(waehrung(l))} - ${DC(l.seller_name)} → ${DC(bname)}`, l.server);
    return remember(env, rid, ok(l.id, l.price, l.seller, clean(l.seller_name), clean(l.item_name), l.qty, clean(preisItem(l).cls ? preisItem(l).name : "coins")));
  }

  if (path === "/bid") {
    const f = body.split("|");
    if (f.length < 5 || f.length > 6) return err("FORMAT", "Expected 5 or 6 fields");
    const [id, bidder, bname, amount, rid, pay = ""] = f;
    const old = await remembered(env, rid); if (old) return old;
    const a = await env.DB.prepare("SELECT * FROM listings WHERE id=?").bind(num(id)).first();
    if (!a || a.status !== "open" || a.kind !== "auction" || a.ends_at <= t) return remember(env, rid, err("CLOSED", "This auction is over"));
    if (a.seller === bidder) return err("OWN", "You can't bid on your own auction");
    const fwb = falscheWaehrung(a, pay);
    if (fwb) return remember(env, rid, err("CURRENCY", fwb.replace("This offer costs", "Bids are in")));
    const amt = num(amount);
    if (preisItem(a).cls && Math.floor(amt) !== amt) return remember(env, rid, err("LOW", "Bids in items must be whole numbers"));
    if (amt < a.price) return remember(env, rid, err("LOW", `The minimum bid is ${a.price}`));
    if (amt <= a.cur_bid) return remember(env, rid, err("LOW", `Bid more than ${a.cur_bid}`));
    const r = await env.DB.batch([
      env.DB.prepare("UPDATE listings SET cur_bid=?, bidder=?, bidder_name=? WHERE id=? AND status='open' AND ends_at>? AND cur_bid=? AND bidder=?")
        .bind(amt, bidder, clean(bname), a.id, t, a.cur_bid, a.bidder),
      zahlung(env, a, a.bidder, a.cur_bid, `You were outbid on auction #${a.id}`, t),
      notiz(env, a.bidder, ueberbotenText(a, `new highest bid ${amt} ${waehrung(a)} by ${clean(bname)}`), t),
    ]);
    if (r[0].meta.changes !== 1) return remember(env, rid, err("OUTBID", "Someone else bid at the same time, please try again"));
    await env.DB.prepare("INSERT INTO bids(listing,player,name,amount,source,created) VALUES(?,?,?,?, 'game', ?)").bind(a.id, bidder, clean(bname), amt, t).run().catch(() => null);
    ansage(env, "new_bid", `📈 **Nouvelle meilleure enchère** sur **${DC(a.item_name)}**: ${amt} ${DC(waehrung(a))} par ${DC(bname)} - fin <t:${a.ends_at}:R>`, a.server);
    return remember(env, rid, ok(amt, a.id, a.seller, clean(a.seller_name), clean(a.item_name), clean(preisItem(a).cls ? preisItem(a).name : "coins")));
  }

  if (path === "/want") {   // create a buy request (the game already took the coins)
    const f = body.split("|").length >= 10 ? fields(body, 10) : fields(body, 9);   // version 8u: optional 10th field = requirement (L<level> / Q<quality>)
    if (!f) return err("FORMAT", "Expected 9 fields");
    const [player, pname, server, cls, iname, cat, qty, price, rid, reqRoh = ""] = f;
    const req = wantReq(reqRoh);
    const old = await remembered(env, rid); if (old) return old;
    if (!player || !String(cls).startsWith("/")) return remember(env, rid, err("FORMAT", "player and item class are required"));
    const n = num(qty), p = num(price);
    if (n < 1 || n > 100000 || Math.floor(n) !== n) return remember(env, rid, err("QTY", "The amount must be a whole number from 1 to 100000"));
    if (p <= 0) return remember(env, rid, err("PRICE", "The price must be above 0"));
    if (req && n !== 1) return remember(env, rid, err("QTY", "A buy request with a quality or level is for exactly 1 item or creature"));   // version 8v
    const b = await env.DB.prepare("SELECT name FROM blacklist WHERE path=?").bind(cls).first();
    if (b) return remember(env, rid, err("BLOCKED", `${clean(b.name)} is on the cluster's trade blacklist`));
    const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM wants WHERE player=? AND status='open'").bind(player).first();
    if (num(c.n) >= WANT_MAX) return remember(env, rid, err("LIMIT", `You can have at most ${WANT_MAX} open buy requests`));
    const r = await env.DB.prepare("INSERT INTO wants(player,player_name,server,item_cls,item_name,category,qty,price,created,ends_at,req) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .bind(player, clean(pname), clean(server), clean(cls), clean(iname), clean(cat), n, round2(p), t, t + WANT_DAYS * 86400, req).run();
    ansage(env, "new_want", `📢 **Demande d'achat** sur ${DC(server)}: ${DC(pname)} recherche **${DC(iname)}** x${n}${req ? " (" + wantReqText(req) + ")" : ""} pour ${round2(p)} coins`, server);
    return remember(env, rid, ok(r.meta.last_row_id));
  }
  if (path === "/want/fill") {   // fill a buy request (the game already took the items from the filler)
    const f = body.split("|").length >= 6 ? fields(body, 6) : fields(body, 5);   // version 8u: optional 6th field = the real item (blob, e.g. armor, cryopod)
    if (!f) return err("FORMAT", "Expected 5 fields");
    const [id, filler, fname, server, rid, blob = ""] = f;
    const old = await remembered(env, rid); if (old) return old;
    const w = await env.DB.prepare("SELECT * FROM wants WHERE id=?").bind(num(id)).first();
    if (!w || w.status !== "open" || w.ends_at <= t) return remember(env, rid, err("GONE", "This buy request is no longer open"));
    if (w.player === filler) return remember(env, rid, err("OWN", "You can't fill your own buy request"));
    if (w.req) return remember(env, rid, err("WANTKIND", `This buy request needs the real item (${wantReqText(w.req)}) - choose it from your inventory`));   // version 8v
    const r = await env.DB.batch([
      env.DB.prepare("UPDATE wants SET status='filled', filler=?, filler_name=? WHERE id=? AND status='open'").bind(filler, clean(fname), w.id),
      blob ? env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,item_blob,note,created) SELECT ?, 'item', 0, ?, ?, ?, ? WHERE changes()=1")
        .bind(w.player, w.item_name, blob, `Buy request #${w.id} filled by ${clean(fname)}`, t)
        : env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,item_blob,note,created) SELECT ?, 'items', ?, ?, ?, ?, ? WHERE changes()=1")
        .bind(w.player, w.qty, w.item_name, w.item_cls, `Buy request #${w.id} filled by ${clean(fname)}`, t),
      env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,note,created) SELECT ?, 'coins', ?, ?, ?, ? WHERE changes()=1")
        .bind(filler, w.price, w.item_name, `Sold to ${clean(w.player_name)} (buy request #${w.id})`, t),
    ]);
    if (r[0].meta.changes !== 1) return remember(env, rid, err("GONE", "Someone else filled this buy request first"));
    await trade(env, { kind: "want", ref: w.id, buyer: w.player, buyer_name: w.player_name, seller: filler, seller_name: fname,
      item_name: w.item_name, qty: w.qty, price: w.price, currency: "coins" }, t).run();
    ansage(env, "sale", `💰 **Vente** (demande d'achat n°${w.id} sur ${DC(w.server)}): **${DC(w.item_name)}** x${w.qty} pour ${w.price} coins - ${DC(fname)} → ${DC(w.player_name)}`, w.server);
    return remember(env, rid, ok(w.id, w.price, w.player, clean(w.player_name), clean(w.item_name), w.qty));
  }
  if (path === "/want/cancel") {
    const f = fields(body, 3);
    if (!f) return err("FORMAT", "Expected 3 fields");
    const [id, player, rid] = f;
    const old = await remembered(env, rid); if (old) return old;
    const r = await env.DB.batch([
      env.DB.prepare("UPDATE wants SET status='cancelled' WHERE id=? AND player=? AND status='open'").bind(num(id), player),
      env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,note,created) SELECT player, 'coins', price, 'coins', ?, ? FROM wants WHERE id=? AND changes()=1")
        .bind(`Buy request #${num(id)} cancelled`, t, num(id)),
    ]);
    if (r[0].meta.changes !== 1) return remember(env, rid, err("NOCANCEL", "Not possible (not yours or no longer open)"));
    return remember(env, rid, ok());
  }

  if (path === "/withdraw") {
    const f = fields(body, 3);
    if (!f) return err("FORMAT", "Expected 3 fields");
    const [id, seller, rid] = f;
    const old = await remembered(env, rid); if (old) return old;
    const r = await env.DB.batch([
      env.DB.prepare("UPDATE listings SET status='withdrawn' WHERE id=? AND seller=? AND status='open' AND (kind='shop' OR bidder='')")
        .bind(num(id), seller),
      env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,item_blob,note,created) SELECT seller, 'item', CASE WHEN per_unit=1 THEN qty ELSE 0 END, item_name, item_blob, ?, ? FROM listings WHERE id=? AND changes()=1")
        .bind("Withdrawn offer", t, num(id)),
    ]);
    if (r[0].meta.changes !== 1) return remember(env, rid, err("NOWITHDRAW", "Not possible (not yours, already sold, or the auction has bids)"));
    return remember(env, rid, ok());
  }

  if (path === "/blacklist") {
    const f = fields(body, 3);
    if (!f || !f[0]) return err("FORMAT", "Expected path|name|admin");
    const [bpath, bname, by] = f;
    const name = clean(bname) || clean(bpath);
    const del = await env.DB.prepare("DELETE FROM blacklist WHERE path=?").bind(bpath).run();
    if (del.meta.changes > 0) return ok(`Trading allowed again on every map of the cluster: ${name}`);
    await env.DB.prepare("INSERT INTO blacklist(path,name,added_by,created) VALUES(?,?,?,?)").bind(bpath, name, clean(by), t).run();
    return ok(`Blocked for trading on every map of the cluster: ${name}. Players can no longer put it up in a player shop or auction.`);
  }

  if (path === "/blacklist/clear") {
    const r = await env.DB.prepare("DELETE FROM blacklist").run();
    return ok(`Trade blacklist cleared (${r.meta.changes} entries) - everything can be traded again on the cluster.`);
  }

  if (path === "/claim") {
    const f = body.split("|");
    if (f.length < 3 || f.length > 4) return err("FORMAT", "Expected 3 or 4 fields");
    const [id, player, server, rid = ""] = f;
    const old = await remembered(env, rid); if (old) return old;
    const r = await env.DB.prepare("UPDATE mailbox SET claimed=1, claimed_at=?, claimed_on=? WHERE id=? AND player=? AND claimed=0")
      .bind(t, clean(server), num(id), player).run();
    if (r.meta.changes !== 1) {
      // Same server asks again (its first answer got lost): deliver the same entry once more. Other servers can't.
      const again = await env.DB.prepare("SELECT type, amount, item_name, item_blob FROM mailbox WHERE id=? AND player=? AND claimed=1 AND claimed_on=? AND claimed_at>?")
        .bind(num(id), player, clean(server), t - 600).first();
      if (!again) return err("CLAIMED", "Already claimed");
      return ok(again.type, again.amount, clean(again.item_name), again.item_blob);
    }
    const m = await env.DB.prepare("SELECT type, amount, item_name, item_blob FROM mailbox WHERE id=?").bind(num(id)).first();
    return remember(env, rid, ok(m.type, m.amount, clean(m.item_name), m.item_blob));
  }

  // ---------------------------------------------------------------- coins in the database
  if (path === "/coins/sync") {
    const f = fields(body, 4);
    if (!f || !f[0]) return err("FORMAT", "Expected player|name|cloud_balance|server");
    const [player, name, cloud, server] = f;
    // version 8w: an account that a game booking created before its first sync (fresh = creation time, e.g. a login
    // or playtime reward right after joining) takes over the game balance once - that balance already contains those
    // rewards and the start coins. Only adopt a higher cloud balance; a stale zero/lower snapshot must never erase confirmed bookings.
    // Only within 15 min and only if nothing but game bookings touched it (no Discord,
    // refund, ...). Every other account keeps the database balance (the database wins).
    const cl = Math.max(0, round2(num(cloud)));
    console.log("[COINS_SYNC_IN]", JSON.stringify({player: String(player).slice(0,8), cloud:cl, server:clean(server)}));
    // Decide and apply the one-time adoption inside the same transaction. No stale pre-read
    // may overwrite a reward or purchase booked by another request before the batch.
    const st = [
      env.DB.prepare("INSERT OR IGNORE INTO accounts(player,name,coins,updated) VALUES(?,?,?,?)")
        .bind(player, clean(name), cl, t),
      env.DB.prepare(`INSERT INTO ledger(player,delta,balance,reason,source,created)
        SELECT player, ROUND(?-coins,2), ?, 'first sync: game balance taken over', 'game', ?
        FROM accounts a WHERE player=? AND ABS(?-coins)>0.0001 AND
        ((fresh>? AND ?>coins AND NOT EXISTS (SELECT 1 FROM ledger l WHERE l.player=a.player AND l.source<>'game'))
        OR (coins=0 AND ?>0 AND NOT EXISTS (SELECT 1 FROM ledger l WHERE l.player=a.player)))`)
        .bind(cl, cl, t, player, cl, t - 900, cl, cl),
      env.DB.prepare("UPDATE accounts SET name=?, coins=CASE WHEN changes()=1 THEN ? ELSE coins END, fresh=0 WHERE player=?")
        .bind(clean(name), cl, player),
    ];
    const syncResult = await env.DB.batch(st);
    await env.DB.prepare("INSERT INTO online(player,server,seen) VALUES(?,?,?) ON CONFLICT(player) DO UPDATE SET server=excluded.server, seen=excluded.seen")
      .bind(player, clean(server), t).run();
    const cd = await env.DB.prepare("SELECT cd_key, free_at FROM cooldowns WHERE player=? AND free_at>?").bind(player, t).all();
    const finalCoins = await balance(env, player);
    console.log("[COINS_SYNC_OUT]", JSON.stringify({player:String(player).slice(0,8), cloud:cl, final:finalCoins, adopted:syncResult[1].meta.changes===1}));
    return ok(finalCoins, cd.results.map((c) => `${clean(c.cd_key).replace(/[,=]/g, " ")}=${c.free_at}`).join(","));
  }

  if (path === "/coins/delta") {
    const f = body.split("|");
    if (f.length < 5 || f.length > 7 || !f[0]) return err("FORMAT", "Expected player|name|delta|reason|request_id[|cd_key|cd_free_at]");
    const [player, name, delta, reason, rid, cdKey = "", cdFree = ""] = f;
    const old = await remembered(env, rid); if (old) return old;
    const d = round2(num(delta));
    // version 8p: one batch (one transaction): booking + ledger + wait time + request_id -> never twice, never half
    const r_ = rid || ("auto-" + t + "-" + zufall(1000000000));
    // version 8r: a negative delta must never bring the balance below 0. Chain inside ONE batch (changes() = rows of the
    // statement before): new request row -> booking (only if the balance allows it) -> request row marked 'BOOKED'
    // -> ledger row -> wait time; the last statement writes the final answer (OK|balance or ERR|NOCOINS|balance).
    const st = [
      env.DB.prepare("INSERT INTO accounts(player,name,coins,updated,fresh) VALUES(?,?,0,?,?) ON CONFLICT(player) DO NOTHING").bind(player, clean(name), t, t),   // 8w: fresh until the first sync
      env.DB.prepare("INSERT OR IGNORE INTO requests(request_id, answer, created) VALUES(?, 'OK', ?)").bind(r_, t),
      env.DB.prepare("UPDATE accounts SET coins=coins+?, updated=? WHERE player=? AND changes()=1 AND (? >= 0 OR coins + ? >= -0.0001)").bind(d, t, player, d, d),
      env.DB.prepare("UPDATE requests SET answer='BOOKED' WHERE request_id=? AND answer='OK' AND changes()=1").bind(r_),
      env.DB.prepare("INSERT INTO ledger(player,delta,balance,reason,source,created) SELECT ?, ?, coins, ?, 'game', ? FROM accounts WHERE player=? AND changes()=1")
        .bind(player, d, clean(reason), t, player),
    ];
    if (cdKey && num(cdFree) > t) {   // version 8r: only after a booking (changes() of the ledger insert)
      st.push(env.DB.prepare("INSERT INTO cooldowns(player,cd_key,free_at) SELECT ?, ?, ? WHERE changes()=1 ON CONFLICT(player,cd_key) DO UPDATE SET free_at=excluded.free_at")
        .bind(player, cdKey, num(cdFree)));
    }
    const fmt = "(SELECT CASE WHEN ROUND(coins, 2) = CAST(coins AS INTEGER) THEN CAST(CAST(coins AS INTEGER) AS TEXT) ELSE CAST(ROUND(coins, 2) AS TEXT) END FROM accounts WHERE player=?)";
    st.push(env.DB.prepare(`UPDATE requests SET answer=CASE WHEN answer='BOOKED' THEN 'OK|' ELSE 'ERR|NOCOINS|' END || ${fmt} WHERE request_id=? AND answer IN ('OK','BOOKED')`).bind(player, r_));
    await env.DB.batch(st);
    // version 8r: the stored answer is THE answer (also when a parallel request with the same request_id won)
    const a_ = await env.DB.prepare("SELECT answer FROM requests WHERE request_id=?").bind(r_).first();
    return new Response(a_ ? a_.answer : "OK|" + await balance(env, player), { headers: { "content-type": "text/plain; charset=utf-8" } });
  }

  if (path === "/online") {
    const f = body.split("|");
    if (f.length < 2) return err("FORMAT", "Expected server|id,id,…");
    const [server, list, mitMeldungen = "", radIhr = "", radNeu = "", cfgIhr = "", cfgNeu = "", verkauf = ""] = f;   // version 5: third field "1" = the game shows notices (kind "msg")
    // version 8e: 6th field = settings version of this server, 7th = its changed settings, 8th = weekly-limit sales
    // version 8t: a map that has not taken over the newest settings yet must not replace them with its old list
    // (an admin change there would otherwise wipe everything added since, e.g. hundreds of admin shop items) -
    // its upload is ignored, it gets the newest settings instead (its admin repeats the change afterwards).
    let cfgV = 0;
    if (cfgNeu) {
      const jetzt = await env.DB.prepare("SELECT version FROM cluster_cfg WHERE id=1").first().catch(() => null);
      if (cfgIhr !== "" && jetzt && num(cfgIhr) < num(jetzt.version)) {
        await env.DB.prepare("INSERT INTO server_cfg(server, cfg_version, at) VALUES(?,?,?) ON CONFLICT(server) DO UPDATE SET cfg_version=excluded.cfg_version, at=excluded.at")
          .bind(clean(server), -num(cfgIhr), t).run().catch(() => {});   // negative = refused upload (shown in db servers)
        CACHE.delete("srvv:" + clean(server));
      } else cfgV = await cfgSpeichern(env, cfgNeu.split("#~#").join("|").split("@@"), t);
    }
    if (cfgIhr !== "" && !cfgNeu) {   // version 8t: remember which settings version every map has (written only when it changes)
      const sk = "srvv:" + clean(server);
      if (!CACHE.has(sk) || CACHE.get(sk).v !== cfgIhr) {
        await env.DB.prepare("INSERT INTO server_cfg(server, cfg_version, at) VALUES(?,?,?) ON CONFLICT(server) DO UPDATE SET cfg_version=excluded.cfg_version, at=excluded.at")
          .bind(clean(server), Math.floor(num(cfgIhr)), t).run().catch(() => {});
        CACHE.set(sk, { v: cfgIhr, t: Date.now() });
      }
    }
    if (verkauf) await verkaeufeBuchen(env, verkauf, t);
    // version 8: 4th field = wheel version of this server, 5th field = its changed wheel (radKodiert) after an admin change
    const neuV = radNeu ? await radSpeichern(env, radDekodiert(radNeu), t) : 0;
    const lo = await zwischen("lotto", 15, () => lottoCfg(env).catch(() => null));   // version 6: 3rd header field = lottery on (1/0), the game hides the tab when off
    const w = neuV ? await env.DB.prepare("SELECT * FROM wheel WHERE id=1").first().catch(() => null)
      : await zwischen("wheel", 10, () => env.DB.prepare("SELECT * FROM wheel WHERE id=1").first().catch(() => null));   // version 8p: cache
    const rv = w ? num(w.version) : 0;   // version 8: 4th header field = wheel version, 5th = the wheel when the server's is older
    const kopf = [lo && lo.on_ ? "1" : "0", rv];
    const radRoh = w && !neuV && radIhr !== "" && num(radIhr) < rv ? radKodiert(w) : "";
    if (verkauf) CACHE.delete("cfgv");   // sales can change the settings version
    const cc = cfgV ? { version: cfgV } : await zwischen("cfgv", 10, () => env.DB.prepare("SELECT version FROM cluster_cfg WHERE id=1").first().catch(() => null));
    const cv = cc ? num(cc.version) : 0;
    const nach = [cv];   // version 8e: 6th header field = version of the cluster settings, 7th = the settings when the server's are older
    const cfgRoh = !cfgV && cfgIhr !== "" && num(cfgIhr) < cv ? await cfgText(env, t) : "";
    const ids = list.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 90);   // version 8q: D1 allows 100 values per query
    if (ids.length) {
      await env.DB.batch(ids.map((p) => env.DB.prepare("INSERT INTO online(player,server,seen) VALUES(?,?,?) ON CONFLICT(player) DO UPDATE SET server=excluded.server, seen=excluded.seen")
        .bind(p, clean(server), t)));
    }
    // version 8e: 8th header field = players online in the whole cluster "id^^name^^map" (only for game versions that send field 6)
    if (CACHE.has("onl") && list.split(",").some((x) => x.trim() && !CACHE.get("onl").v.some((y) => y.player === x.trim()))) CACHE.delete("onl");   // a new player came online
    const onl = cfgIhr === "" ? null : await zwischen("onl", 15, async () => (await env.DB.prepare("SELECT o.player, o.server, a.name FROM online o LEFT JOIN accounts a ON a.player=o.player WHERE o.seen>? ORDER BY a.name LIMIT 300")
      .bind(t - ONLINE_SECONDS).all()).results);
    const rohs = onl ? [cfgRoh, onl.map((x) => [x.player, clean(x.name || "?"), clean(x.server)].map((y) => String(y).replace(/\^\^|@@/g, " ")).join("^^")).join("@@")] : [];
    // version 8r: header field index 8 = database balances of the players in this request "id=balance,id=balance"
    // (same condition as index 7: only for game versions that send cfgIhr; always present then, empty without players)
    if (onl) {
      const kb = ids.length ? (await env.DB.prepare(`SELECT player, coins FROM accounts WHERE player IN (${ids.map(() => "?").join(",")}) AND (coins<>0 OR EXISTS (SELECT 1 FROM ledger l WHERE l.player=accounts.player))`).bind(...ids).all()).results : [];
      console.log("[COINS_HEARTBEAT]", JSON.stringify({server:clean(server),online:ids.length,balances:kb.length,positive:kb.filter(x=>num(x.coins)>0).length}));
      rohs.push(kb.map((x) => `${String(x.player).replace(/[=,]/g, " ")}=${round2(num(x.coins))}`).join(","));
    }
    const aufr = t - letztesAufraeumen > 60;   // version 8p: clean-up at most once a minute per worker instance
    if (aufr) {
      letztesAufraeumen = t;
      // version 8q: remove old (inactive) admin shop rows bit by bit - the sync bug before 8q left millions of them
      await env.DB.prepare("DELETE FROM adminshop WHERE id IN (SELECT id FROM adminshop WHERE active=0 AND id NOT IN (SELECT ref FROM orders WHERE kind='admin' AND status IN ('open','running')) LIMIT 20000)").run().catch(() => null);
      await env.DB.prepare("UPDATE orders SET status='failed', result='The game did not report back - please check in the game', done_at=? WHERE status='running' AND picked_at<?")
        .bind(t, t - ORDER_TIMEOUT).run();
    }
    if (!ids.length) return rows([], [], kopf, radRoh, nach, rohs);
    const r = await env.DB.prepare(`SELECT id AS order_id, player, kind, ref, amount FROM orders WHERE status='open' AND player IN (${ids.map(() => "?").join(",")}) ORDER BY id LIMIT 20`)
      .bind(...ids).all();
    const genommen = [];
    for (const o of r.results) {
      const pr = await pruefen(env, o.player, o.kind, o.ref, o.amount, t);
      if (pr.err) {   // no longer possible (sold, cooldown ...): report right away, the game does nothing
        await env.DB.prepare("UPDATE orders SET status='failed', result=?, done_at=? WHERE id=? AND status='open'").bind(clean(pr.msg), t, o.order_id).run();
        continue;
      }
      const u = await env.DB.prepare("UPDATE orders SET status='running', server=?, picked_at=? WHERE id=? AND status='open'").bind(clean(server), t, o.order_id).run();
      const text = pr.text || (o.kind === "bid" ? `bid ${pr.n} on ${pr.name}` : `${pr.name} x${pr.n}`);
      if (u.meta.changes === 1) genommen.push({ ...o, cost: pr.cost, text });
    }
    if (mitMeldungen === "1") {   // version 5: in-game notices (kind "msg", the game only shows the text)
      const m = await env.DB.prepare(`SELECT id, player, text FROM notices WHERE delivered=0 AND player IN (${ids.map(() => "?").join(",")}) ORDER BY id LIMIT 30`)
        .bind(...ids).all();
      if (m.results.length) {
        await env.DB.batch(m.results.map((x) => env.DB.prepare("UPDATE notices SET delivered=? WHERE id=?").bind(t, x.id)));
        for (const x of m.results) genommen.push({ order_id: 0, player: x.player, kind: "msg", ref: 0, amount: 0, cost: 0, text: x.text });
      }
      if (aufr) await env.DB.prepare("DELETE FROM notices WHERE created<?").bind(t - 30 * 86400).run();
    }
    return rows(genommen, ["order_id", "player", "kind", "ref", "amount", "cost", "text"], kopf, radRoh, nach, rohs);
  }

  if (path === "/wheel/spin") {   // version 8p: ONE lucky wheel for game + Discord; the backend checks the shared wait time and draws
    // body player|name|server|game_balance|request_id -> OK|<prize index>|<price>|<free at (0 = no wait)>|<wheel version>|<prize line, "|" -> "#~#">
    //   or ERR|COOLDOWN|text|seconds  /  ERR|OFF|text  /  ERR|COINS|text. The game then takes the price, delivers and reports /trade/log
    //   (that confirms the spin: trades.source 'game-open' -> 'game').
    const f = fields(body, 5);
    if (!f || !f[0]) return err("FORMAT", "Expected player|name|server|balance|request_id");
    const [player, pname, server, bal, rid] = f;
    const old = await remembered(env, rid); if (old) return old;
    const d = await radDrehen(env, player, num(bal, 0), t);
    if (d.err) return d.err === "COOLDOWN" ? new Response(["ERR", d.err, d.msg, d.rest].join("|"), { headers: { "content-type": "text/plain; charset=utf-8" } }) : err(d.err, d.msg);
    const antwort = ["OK", d.nr, d.preis, d.pause > 0 ? d.frei : 0, num(d.w.version), d.g.zeile.split("|").join("#~#")].join("|");
    const st = [trade(env, { kind: "wheel", ref: d.nr + 1, buyer: player, buyer_name: pname, seller_name: "LUCKY WHEEL", item_name: d.g.name, qty: 1, price: d.preis, source: "game-open" }, t)];
    if (d.pause > 0) st.push(env.DB.prepare("INSERT INTO cooldowns(player,cd_key,free_at) VALUES(?, 'WHEEL', ?) ON CONFLICT(player,cd_key) DO UPDATE SET free_at=excluded.free_at").bind(player, d.frei));
    st.push(env.DB.prepare("INSERT INTO online(player,server,seen) VALUES(?,?,?) ON CONFLICT(player) DO UPDATE SET server=excluded.server, seen=excluded.seen").bind(player, clean(server), t));
    if (rid) st.push(merkSt(env, rid, antwort));
    await env.DB.batch(st);
    return new Response(antwort, { headers: { "content-type": "text/plain; charset=utf-8" } });
  }

  if (path === "/trade/log") {   // version 5: the game reports admin shop purchases and lucky wheel wins (history + admin log)
    const f = fields(body, 8);
    if (!f) return err("FORMAT", "Expected kind|player|name|item_name|qty|price|currency|request_id");
    const [kind, player, pname, iname, qty, price, cur, rid] = f;
    if (!["admin", "wheel", "buyback", "contract"].includes(kind)) return err("KIND", "kind must be admin, wheel, buyback or contract");
    const old = await remembered(env, rid); if (old) return old;
    if (kind === "contract") return remember(env, rid, await auftragErster(env, iname, player, pname, num(price), t));   // version 9b
    const st = [];
    if (kind === "wheel") {   // version 8p: a spin drawn by /wheel/spin is already in the history -> the game confirms the delivery
      const offen = await env.DB.prepare("SELECT id FROM trades WHERE kind='wheel' AND buyer=? AND item_name=? AND source='game-open' AND created>? ORDER BY id LIMIT 1")
        .bind(player, clean(iname), t - 7 * 86400).first();
      if (offen) st.push(env.DB.prepare("UPDATE trades SET source='game' WHERE id=?").bind(offen.id));
    }
    if (!st.length) st.push(kind === "buyback"   // version 8r: a player sold items to the admin shop (buyback list of the game)
      ? trade(env, { kind, buyer: "", buyer_name: "ADMINSHOP", seller: player, seller_name: pname, item_name: iname, qty, price, currency: cur || "coins" }, t)
      : trade(env, { kind, buyer: player, buyer_name: pname, seller_name: kind === "admin" ? "ADMINSHOP" : "LUCKY WHEEL",
      item_name: iname, qty, price, currency: cur || "coins" }, t));
    if (rid) st.push(merkSt(env, rid, "OK"));
    await env.DB.batch(st);
    return ok();
  }

  if (path === "/orders/done") {
    const f = fields(body, 3);
    if (!f) return err("FORMAT", "Expected order_id|1 or 0|text");
    const [id, good, text] = f;
    await env.DB.prepare("UPDATE orders SET status=?, result=?, done_at=? WHERE id=? AND status IN ('running','open')")
      .bind(good === "1" ? "done" : "failed", clean(text), t, num(id)).run();
    return ok();
  }

  // ---------------------------------------------------------------- admin shop with fixed IDs
  if (path === "/adminshop/sync") {
    // first line: server name; then one line per entry: price|name|descr (descr = the game's description, contains "|")
    const zeilen = body.split("\n");
    const server = clean(zeilen.shift());
    if (!server) return err("FORMAT", "Expected the server name in the first line");
    // version 8q: one transaction, no long "NOT IN (...)" list (D1 allows only 100 values per query - with more items
    // the old clean-up failed, the old rows stayed active and every map's list grew with each sync).
    // All rows of the map off, the matching ones on again (ids stay the same), new ones inserted.
    // version 8w: only CHANGED rows are written (before: every sync switched all rows of the map off and on again -
    // about 5 million written rows per day on a big cluster, more than the paid plan includes).
    const da_ = new Map();
    for (const x of (await env.DB.prepare("SELECT id, descr, price, category FROM adminshop WHERE server=? AND active=1 ORDER BY id").bind(server).all()).results) {
      const k = x.descr + "\u0001" + round2(x.price);
      if (!da_.has(k)) da_.set(k, []);
      da_.get(k).push(x);
    }
    const katMap = new Map((await env.DB.prepare("SELECT descr, category FROM adminshop_cat").all()).results.map((x) => [x.descr, x.category]));   // version 8s
    const st = [];
    const bleibt = new Set();
    let n = 0;
    const gesehen = new Set();
    for (const z of zeilen.slice(0, 900)) {
      const p = z.split("|");
      if (p.length < 3) continue;
      const price = num(p[0]), name = clean(p[1]), descr = p.slice(2).join("|");
      const k = descr + "\u0001" + round2(price);
      if (gesehen.has(k)) continue;   // the same entry twice in one list: once is enough
      gesehen.add(k);
      n++;
      const alt = da_.get(k);
      if (alt && alt.length) {
        bleibt.add(alt[0].id);
        const kat = katMap.get(descr) || AS_KAT_STD(descr);
        if (alt[0].category !== kat) st.push(env.DB.prepare("UPDATE adminshop SET category=? WHERE id=?").bind(kat, alt[0].id));
        continue;
      }
      const d = descr.split("|");
      const cdm = Math.max(0, Math.floor(num(d[12])));
      const cdKey = d[1] ? `${d[1]}@${d[4] || ""}` : "";
      const cat = katMap.get(descr) || AS_KAT_STD(descr);   // version 8s: own category or Dinos/Items
      st.push(env.DB.prepare("INSERT INTO adminshop(name,category,descr,price,cooldown_min,cd_key,server,created) VALUES(?,?,?,?,?,?,?,?)")
        .bind(name, cat, descr, price, cdm, cdKey, server, t));
    }
    // rows that are not in the list any more (and duplicates) -> off, at most 90 ids per statement (D1 limit 100)
    const weg = [];
    for (const v of da_.values()) for (const x of v) if (!bleibt.has(x.id)) weg.push(x.id);
    for (let i = 0; i < weg.length; i += 90) {
      const teil = weg.slice(i, i + 90);
      st.push(env.DB.prepare(`UPDATE adminshop SET active=0 WHERE id IN (${teil.map(() => "?").join(",")})`).bind(...teil));
    }
    // version 8r: remember when this server synced last (lists hide servers that stopped syncing)
    st.push(env.DB.prepare("INSERT INTO adminshop_sync(server, synced) VALUES(?,?) ON CONFLICT(server) DO UPDATE SET synced=excluded.synced").bind(server, t));
    await env.DB.batch(st);
    let vorher = 0;
    for (const v of da_.values()) vorher += v.length;
    return ok(n, Math.max(0, vorher - n));
  }

  // ---------------------------------------------------------------- Discord orders run by the game (player online)
  if (path === "/contract/claim") {   // version 9a: contract|player|name|server|request_id - the first player on the whole cluster wins
    const f = body.split("|");
    if (f.length < 5 || !f[0] || !f[1] || !f[4]) return err("FORMAT", "Expected contract|player|name|server|request_id");
    const [id, player, name, server] = f;
    await env.DB.prepare("INSERT INTO contract_claims(contract,player,player_name,server,created) VALUES(?,?,?,?,?) ON CONFLICT(contract) DO NOTHING")
      .bind(clean(id), player, clean(name), clean(server), t).run();
    const c = await env.DB.prepare("SELECT player, player_name FROM contract_claims WHERE contract=?").bind(clean(id)).first();
    return c.player === player ? ok("WON", id) : err("TAKEN", `${c.player_name || "Another player"} finished this contract first`);
  }
  if (path === "/orders/paid") {
    // the game took the coins (order cost) from the player; now deliver. ERR -> the game refunds the coins.
    const f = fields(body, 2);
    if (!f) return err("FORMAT", "Expected order_id|request_id");
    const [id, rid] = f;
    const old = await remembered(env, rid); if (old) return old;
    const o = await env.DB.prepare("SELECT * FROM orders WHERE id=? AND status='running'").bind(num(id)).first();
    if (!o) return remember(env, rid, err("NOORDER", "This order is not running"));
    const acc = await env.DB.prepare("SELECT name FROM accounts WHERE player=?").bind(o.player).first();
    const pr = await pruefen(env, o.player, o.kind, o.ref, o.amount, t);
    const res = pr.err ? pr : await liefern(env, o.player, acc ? acc.name : "", pr, t, "discord");
    await env.DB.prepare("UPDATE orders SET status=?, result=?, done_at=? WHERE id=?")
      .bind(res.err ? "failed" : "done", clean(res.err ? res.msg : res.text), t, o.id).run();
    return remember(env, rid, res.err ? err(res.err, res.msg) : ok(res.text));
  }

  // ---------------------------------------------------------------- Discord bot
  if (path === "/admin/minprice/import") return mpImport(env, body, t);   // version 8r: bulk minimum prices (shop key, like /admin/cmd)
  if (path === "/admin/cmd") {   // version 8g: console/RCON admin command, body "sender|text" (the game checks that it comes from the console)
    const i = body.indexOf("|");
    return new Response(await rconBefehl(env, i > 0 ? body.slice(0, i) : "console", i >= 0 ? body.slice(i + 1) : body, t), { headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  if (path === "/bot/coins") {
    // ADMIN command (the bot must only allow it for its admins): player|give/take/set|amount|request_id
    const f = body.split("|");
    if (f.length !== 4 || !f[0]) return err("FORMAT", "Expected player|give/take/set|amount|request_id");
    const [player, mode, amount, rid] = f;
    const old = await remembered(env, rid); if (old) return old;
    if (!["give", "take", "set"].includes(mode)) return err("MODE", "mode must be give, take or set");
    const x = round2(num(amount, -1));
    if (x < 0) return err("AMOUNT", "Amount must be 0 or more");
    const acc = await env.DB.prepare("SELECT name FROM accounts WHERE player=?").bind(player).first();
    if (!acc) return remember(env, rid, err("NOACCOUNT", "This player has no coin account yet (log in once on a server with the cluster market)"));
    if (await istOnline(env, player, t)) {   // online: the game changes the coins (they live in the game right now)
      const o = await env.DB.prepare("INSERT INTO orders(player,kind,ref,amount,created) VALUES(?,?,0,?,?)").bind(player, "coins_" + mode, x, t).run();
      return remember(env, rid, ok("QUEUED", o.meta.last_row_id));
    }
    const sql = { give: "coins=coins+?", take: "coins=MAX(MIN(coins, 0), coins-?)", set: "coins=?" }[mode];   // version 8r: take clamps at 0 (an old negative balance stays, take never raises it)
    const vorher = await balance(env, player);
    await env.DB.prepare(`UPDATE accounts SET ${sql}, updated=? WHERE player=?`).bind(x, t, player).run();
    const nach = await balance(env, player);
    await env.DB.prepare("INSERT INTO ledger(player,delta,balance,reason,source,created) VALUES(?,?,?,?,'discord-admin',?)")
      .bind(player, round2(nach - vorher), nach, `Admin ${mode} ${x}`, t).run();
    return remember(env, rid, ok("DONE", `${clean(acc.name)} now has ${nach} coins${mode === "take" ? ` (took ${round2(Math.max(0, vorher - nach))})` : ""}`, nach));   // version 8r
  }

  if (path === "/bot/bid") {   // short form of /bot/buy with kind bid: player|auction_id|amount|request_id
    const f = body.split("|");
    if (f.length !== 4) return err("FORMAT", "Expected player|auction_id|amount|request_id");
    return handle(new Request(req.url.replace("/bot/bid", "/bot/buy"), { method: "POST", headers: req.headers,
      body: [f[0], "bid", f[1], f[2], f[3]].join("|") }), env);
  }

  if (path === "/bot/buy") {
    const f = body.split("|");
    if (f.length !== 5 || !f[0]) return err("FORMAT", "Expected player|kind|ref|amount|request_id");
    const [player, kind, ref, amount, rid] = f;
    const old = await remembered(env, rid); if (old) return old;
    if (!["admin", "shop", "bid", "buynow", "lotto"].includes(kind)) return err("KIND", "kind must be admin, shop, bid, buynow or lotto");
    const quelle = String(rid || "").startsWith("rcon-") ? "console" : "discord";   // version 8p
    const n = kind === "bid" ? round2(num(amount)) : Math.max(1, Math.floor(num(amount, 1)));
    const acc = await env.DB.prepare("SELECT name FROM accounts WHERE player=?").bind(player).first();
    if (!acc) return remember(env, rid, err("NOACCOUNT", "This player has no coin account yet (log in once on a server with the cluster market)"));
    const pr = await pruefen(env, player, kind, num(ref), n, t);
    if (pr.err) return remember(env, rid, err(pr.err, pr.msg));
    // Online: the game takes the coins (they live in the game while the player is online), then reports /orders/paid.
    if (await istOnline(env, player, t)) {
      const o = await env.DB.prepare("INSERT INTO orders(player,kind,ref,amount,created) VALUES(?,?,?,?,?)").bind(player, kind, num(ref), pr.n, t).run();
      return remember(env, rid, ok("QUEUED", o.meta.last_row_id));
    }
    const wo_ = quelle === "console" ? "Console" : "Discord";
    if (!(await abziehen(env, player, pr.cost, kind === "bid" ? `${wo_}: bid on auction #${ref}` : `${wo_}: ${pr.name}${kind === "lotto" ? "" : " x" + pr.n}`, quelle, t)))
      return remember(env, rid, err("COINS", `Not enough coins (${pr.cost} needed, you have ${await balance(env, player)})`));
    const res = await liefern(env, player, acc.name, pr, t, quelle);
    if (res.err) {
      await erstatten(env, player, pr.cost, `${wo_}: ${pr.name} - ${res.msg}`, t);
      return remember(env, rid, err(res.err, res.msg));
    }
    return remember(env, rid, ok("DONE", res.text, await balance(env, player)));
  }

  if (path === "/coins/send") {   // version 8e: from|from_name|target (name or ARK ID)|amount|request_id - the game already took the coins
    const f = body.split("|");
    if (f.length !== 5 || !f[0]) return err("FORMAT", "Expected from|from_name|target|amount|request_id");
    const [von, vonName, ziel, menge, rid] = f;
    const old = await remembered(env, rid); if (old) return old;
    const x = round2(num(menge));
    if (!(x > 0)) return remember(env, rid, err("AMOUNT", "The amount must be more than 0"));
    const z = String(ziel || "").trim();
    let liste = (await env.DB.prepare("SELECT player, name FROM accounts WHERE player=? LIMIT 2").bind(z).all()).results;
    if (!liste.length) liste = (await env.DB.prepare("SELECT player, name FROM accounts WHERE LOWER(name)=LOWER(?) LIMIT 5").bind(z).all()).results;
    if (!liste.length) return remember(env, rid, err("NOPLAYER", `No player "${clean(z)}" found in the cluster`));
    if (liste.length > 1) return remember(env, rid, err("AMBIGUOUS", `Several players are called "${clean(z)}" - please use the ARK ID`));
    const e = liste[0];
    if (e.player === von) return remember(env, rid, err("SELF", "You can't send coins to yourself"));
    await env.DB.batch([
      env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,note,created) VALUES(?, 'coins', ?, 'coins', ?, ?)")
        .bind(e.player, x, `Coins from ${clean(vonName)}`, t),
      notiz(env, e.player, `${clean(vonName)} sent you ${x} coins - they are in your mailbox.`, t),
      env.DB.prepare("INSERT INTO trades(kind,ref,buyer,buyer_name,seller,seller_name,item_name,qty,price,currency,source,created) VALUES('send',0,?,?,?,?,?,1,?,'coins','game',?)")
        .bind(e.player, clean(e.name), von, clean(vonName), `${x} coins sent`, x, t),
    ]);
    return remember(env, rid, ok(clean(e.name), x));
  }
  if (path === "/cfg/set") {   // version 8e: a game server sends the cluster settings after an admin change (all lines, replaces)
    const v = await cfgSpeichern(env, body.split("\n"), t);
    return v ? ok(v) : err("FORMAT", "Expected the settings lines (M|… first)");
  }
  if (path === "/cfg/sale") {   // version 8e: admin shop sale of an item with a weekly limit: week|amount|request_id|def (def contains "|")
    const f = body.split("|");
    if (f.length < 4) return err("FORMAT", "Expected week|amount|request_id|def");
    const [wo, n, rid] = f; const def = f.slice(3).join("|");
    const old = await remembered(env, rid); if (old) return old;
    await env.DB.prepare("INSERT INTO as_sold(def,week,n) VALUES(?,?,?) ON CONFLICT(def,week) DO UPDATE SET n=n+excluded.n")
      .bind(def, Math.floor(num(wo)), Math.max(1, Math.floor(num(n, 1)))).run();
    const alt = await env.DB.prepare("SELECT version FROM cluster_cfg WHERE id=1").first();
    await env.DB.prepare("UPDATE cluster_cfg SET version=? WHERE id=1").bind(Math.max(num(alt && alt.version) + 1, t)).run();
    await env.DB.prepare("DELETE FROM as_sold WHERE week<?").bind(Math.floor(num(wo)) - 4).run();
    const s_ = await env.DB.prepare("SELECT n FROM as_sold WHERE def=? AND week=?").bind(def, Math.floor(num(wo))).first();
    return remember(env, rid, ok(s_ ? s_.n : 0));
  }
  if (path === "/wheel/set") {   // version 8: a game server sends its wheel after an admin change
    const z = body.split("\n");
    const [an = "0", preis = "0", pause = "0"] = z[0].split("|");
    return ok(await radSpeichern(env, { an, preis, pause, zeilen: z.slice(1) }, t));
  }
  if (path === "/link/code") {   // version 7: the game asks for a Discord link code
    const f = fields(body, 2);
    if (!f || !f[0]) return err("FORMAT", "Expected player|name");
    const [player, name] = f;
    await env.DB.prepare("DELETE FROM link_codes WHERE player=? OR expires<?").bind(player, t).run();
    let code = "";
    const z = new Uint32Array(6); crypto.getRandomValues(z);
    for (const x of z) code += CODE_ZEICHEN[x % CODE_ZEICHEN.length];
    await env.DB.prepare("INSERT INTO link_codes(code,player,name,expires) VALUES(?,?,?,?)").bind(code, player, clean(name), t + 600).run();
    return ok(code);
  }
  if (path === "/discord/register") { const r = await discordBefehleEintragen(env, true); console.log("Discord commands (manual): " + r); return ok(clean(r)); }   // version 7 (shop key)

  if (path === "/lotto/buy") {   // version 6: the game already took count x ticket_price coins
    const f = fields(body, 6);
    if (!f) return err("FORMAT", "Expected player|name|server|count|ticket_price|request_id");
    const [player, pname, server, count, price, rid] = f;
    const old = await remembered(env, rid); if (old) return old;
    await lottoZiehen(env, t);
    const L = await lottoCfg(env);
    const n = num(count), p = round2(num(price));
    if (!player) return remember(env, rid, err("FORMAT", "player is required"));
    if (L.status !== "open") return remember(env, rid, err("OFF", "The lottery is closed right now"));
    if (L.ends_at <= t) return remember(env, rid, err("ENDED", "This round is being drawn, please try again in a moment"));
    if (n < 1 || n > LOTTO_MAX_BUY || Math.floor(n) !== n) return remember(env, rid, err("COUNT", `Buy 1 to ${LOTTO_MAX_BUY} tickets at once`));
    if (Math.abs(p - round2(L.price)) > 0.001) return remember(env, rid, err("PRICE", `The ticket price is now ${round2(L.price)} coins`));
    const kosten = round2(n * p);
    const r = await env.DB.batch([
      env.DB.prepare("UPDATE lotto SET pot=pot+? WHERE id=1 AND status='open' AND round=? AND ends_at>?").bind(kosten, L.round, t),
      env.DB.prepare("INSERT INTO lotto_tickets(round,player,player_name,server,n,paid) SELECT ?, ?, ?, ?, ?, ? WHERE changes()=1 ON CONFLICT(round, player) DO UPDATE SET n=n+excluded.n, paid=paid+excluded.paid, player_name=excluded.player_name, server=excluded.server")
        .bind(L.round, player, clean(pname), clean(server), n, kosten),
    ]);
    if (r[0].meta.changes !== 1) return remember(env, rid, err("ENDED", "This round just ended, please try again"));
    const m = await env.DB.prepare("SELECT n FROM lotto_tickets WHERE round=? AND player=?").bind(L.round, player).first();
    const s_ = await env.DB.prepare("SELECT COALESCE(SUM(n),0) AS a FROM lotto_tickets WHERE round=?").bind(L.round).first();
    const L2 = await lottoCfg(env);
    return remember(env, rid, ok(L.round, num(m && m.n), round2(L2.pot), num(s_.a)));
  }
  if (path === "/lotto/admin") {   // version 6 (the game checks that the player is an admin)
    const f = fields(body, 4);
    if (!f) return err("FORMAT", "Expected admin|op|value|request_id");
    const [admin, op, value, rid] = f;
    const old = await remembered(env, rid); if (old) return old;
    await lottoZiehen(env, t);
    let L = await lottoCfg(env);
    const v = num(value, NaN);
    const spaeter = L.status === "open" ? " (from the next round on)" : "";
    let msg;
    if (op === "hours") {
      if (!(v >= 1 && v <= 720)) return remember(env, rid, err("VALUE", "Hours must be 1 to 720"));
      await env.DB.prepare("UPDATE lotto SET hours=? WHERE id=1").bind(v).run(); msg = `Lottery duration set to ${v} h${spaeter}.`;
    } else if (op === "base") {
      if (!(v >= 0 && v <= 1e9)) return remember(env, rid, err("VALUE", "The jackpot must be 0 or more"));
      await env.DB.prepare("UPDATE lotto SET base=? WHERE id=1").bind(round2(v)).run(); msg = `Lottery start jackpot set to ${round2(v)} coins${spaeter}.`;
    } else if (op === "price") {
      if (!(v > 0 && v <= 1e9)) return remember(env, rid, err("VALUE", "The ticket price must be above 0"));
      await env.DB.prepare("UPDATE lotto SET price=? WHERE id=1").bind(round2(v)).run(); msg = `Lottery ticket price set to ${round2(v)} coins.`;
    } else if (op === "auto") {
      await env.DB.prepare("UPDATE lotto SET auto=? WHERE id=1").bind(v ? 1 : 0).run();
      msg = v ? "Lottery: a new round starts automatically after every draw." : "Lottery: after a draw the admin starts the next round.";
    } else if (op === "start") {
      if (L.status === "open") return remember(env, rid, err("OPEN", `The lottery is already on (round #${L.round} is running)`));
      const n = await lottoNeueRunde(env, L, t);
      msg = `Lottery round #${n.round} started: jackpot ${round2(n.pot)} coins, ticket ${round2(n.price)} coins, draw in ${dauer(n.ends_at - t)}.`;
    } else if (op === "stop") {
      if (L.status === "open") {
        const tk = (await env.DB.prepare("SELECT player, paid FROM lotto_tickets WHERE round=? AND paid>0").bind(L.round).all()).results;
        await env.DB.batch([
          env.DB.prepare("UPDATE lotto SET status='idle', on_=0 WHERE id=1"),
          ...tk.map((x) => env.DB.prepare("INSERT INTO mailbox(player,type,amount,item_name,note,created) VALUES(?, 'coins', ?, 'coins', ?, ?)")
            .bind(x.player, round2(x.paid), `Lottery round #${L.round} was cancelled - ticket refund`, t)),
          env.DB.prepare("DELETE FROM lotto_tickets WHERE round=?").bind(L.round),
        ]);
        msg = `Lottery round #${L.round} cancelled, ${tk.length} players got their tickets refunded to the mailbox. Lottery is off.`;
      } else {
        await env.DB.prepare("UPDATE lotto SET on_=0 WHERE id=1").run(); msg = "Lottery is off.";
      }
    } else if (op === "draw") {
      if (L.status !== "open") return remember(env, rid, err("IDLE", "No lottery round is running"));
      msg = await lottoZiehen(env, t, true);
    } else return remember(env, rid, err("OP", "Unknown lottery setting"));
    return remember(env, rid, ok(clean(msg)));
  }

  return err("PATH", "Unknown endpoint", 404);
}

// version 8s: bulk Discord links for a cluster's own bot (only active when the secret LINK_KEY is set, at least 16 characters -
// other clusters keep linking with the code / ShopLink exactly as before). POST /api/admin/link, header "Authorization: Bearer <LINK_KEY>",
// body = text, one line each: "<ARK ID> <Discord user ID>" | "remove <ARK ID>" (first line "dry=1" = only check, nothing saved).
// At most 5000 lines. Answer JSON { ok, dry, linked, removed, unchanged, without_account, errors: ["line 3: ..."] }.
const LINK_MAX = 5000;
async function linkApi(req, env) {
  const key = String(env.LINK_KEY || "");
  const json = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { "content-type": "application/json; charset=utf-8" } });
  if (key.length < 16) return json({ error: "link API is not enabled (set the secret LINK_KEY)" }, 404);
  if ((req.headers.get("Authorization") || "") !== "Bearer " + key) return json({ error: "wrong or missing link key" }, 401);
  if (req.method !== "POST") return json({ error: "use POST with one line per link: <ARK ID> <Discord user ID> | remove <ARK ID>" }, 405);
  await migrate(env);
  const t = now();
  const zeilen = String(await req.text()).split(/\r?\n/);
  let dry = false;
  const erste = zeilen.findIndex((z) => z.trim() !== "");
  if (erste >= 0 && /^dry=1$/i.test(zeilen[erste].trim())) { dry = true; zeilen[erste] = ""; }
  const echte = zeilen.map((z, i) => ({ z: z.trim(), nr: i + 1 })).filter((x) => x.z && !x.z.startsWith("#") && !x.z.startsWith("//"));
  if (echte.length > LINK_MAX) return json({ error: `at most ${LINK_MAX} lines per call (got ${echte.length})` }, 413);
  const alt = new Map((await env.DB.prepare("SELECT discord_id, player FROM discord_links").all()).results.map((x) => [x.player, String(x.discord_id)]));
  const konten = new Map((await env.DB.prepare("SELECT player, name FROM accounts").all()).results.map((x) => [x.player, x.name]));
  const errors = [], st = [];
  let linked = 0, removed = 0, unchanged = 0, ohne = 0;
  const vergeben = new Map();   // discord id -> line (same Discord user twice in one call)
  for (const x of echte) {
    const w = x.z.split(/[\s|;,]+/).filter(Boolean);
    if (String(w[0]).toLowerCase() === "remove") {
      const p = String(w[1] || "");
      if (!/^[0-9a-fA-F]{32}$/.test(p) || w.length !== 2) { errors.push(`line ${x.nr}: expected "remove <ARK ID>" (32 characters 0-9 a-f)`); continue; }
      if (!alt.has(p)) { unchanged++; continue; }
      alt.delete(p); removed++;
      st.push(env.DB.prepare("DELETE FROM discord_links WHERE player=?").bind(p));
      continue;
    }
    const p = String(w[0] || ""), did = String(w[1] || "");
    if (w.length !== 2 || !/^[0-9a-fA-F]{32}$/.test(p) || !/^\d{5,25}$/.test(did)) {
      errors.push(`line ${x.nr}: expected "<ARK ID> <Discord user ID>" (ARK ID = 32 characters 0-9 a-f, Discord ID = numbers): ${clean(x.z).slice(0, 80)}`); continue;
    }
    if (vergeben.has(did) && vergeben.get(did) !== p) { errors.push(`line ${x.nr}: Discord user ${did} was already given to another ARK ID in this call`); continue; }
    vergeben.set(did, p);
    if (alt.get(p) === did) { unchanged++; continue; }
    for (const [pp, dd] of alt) if (dd === did) alt.delete(pp);   // a Discord user belongs to one player only
    alt.set(p, did); linked++;
    if (!konten.has(p)) ohne++;
    st.push(env.DB.prepare("DELETE FROM discord_links WHERE player=? OR discord_id=?").bind(p, did));
    st.push(env.DB.prepare("INSERT INTO discord_links(discord_id,player,name,dname,created) VALUES(?,?,?,?,?)").bind(did, p, clean(konten.get(p) || ""), "", t));
  }
  if (!dry) for (let i = 0; i < st.length; i += 90) await env.DB.batch(st.slice(i, i + 90));
  return json({ ok: true, dry, linked, removed, unchanged, without_account: ohne, errors: errors.slice(0, 50) });
}

// version 8f: read-only admin API for a cluster's own tools (only active when the secret READ_KEY is set, at least 16 characters).
// GET /api/admin/<summary|players|offers|auctions|adminshop|wheel|lottery|transactions|mailbox>, header "Authorization: Bearer <READ_KEY>".
// Nothing here can change data. Answers are JSON.
async function leseApi(req, env, pfad) {
  const key = String(env.READ_KEY || "");
  const json = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { "content-type": "application/json; charset=utf-8" } });
  if (key.length < 16) return json({ error: "read API is not enabled (set the secret READ_KEY)" }, 404);
  if ((req.headers.get("Authorization") || "") !== "Bearer " + key) return json({ error: "wrong or missing read key" }, 401);
  if (req.method !== "GET") return json({ error: "read only - use GET" }, 405);
  await migrate(env);
  const t = now(), q = new URL(req.url).searchParams, was = pfad.slice("/api/admin/".length);
  const lim = Math.min(Math.max(num(q.get("limit"), 500), 1), 5000);
  const alle = async (sql, ...b) => (await env.DB.prepare(sql).bind(...b).all()).results;
  if (was === "summary") {
    const a = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(coins),0) AS c FROM accounts").first();
    const m = await env.DB.prepare("SELECT COALESCE(SUM(amount),0) AS c, COUNT(*) AS n FROM mailbox WHERE claimed=0 AND type='coins'").first();
    const per = async (sec) => env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN currency='coins' THEN price ELSE 0 END),0) AS coins FROM trades WHERE created>?").bind(t - sec).first();
    const o = await env.DB.prepare("SELECT SUM(CASE WHEN kind LIKE 'shop%' THEN 1 ELSE 0 END) AS offers, SUM(CASE WHEN kind='auction' THEN 1 ELSE 0 END) AS auctions FROM listings WHERE status='open'").first();
    const on = await env.DB.prepare("SELECT COUNT(*) AS n FROM online WHERE seen>?").bind(t - ONLINE_SECONDS).first();
    return json({ time: t, version: BUILD, players: num(a.n), players_online: num(on.n), coins_in_circulation: round2(a.c), coins_in_mailboxes: round2(m.c),
      trades_today: await per(86400), trades_7_days: await per(7 * 86400), open_offers: num(o.offers), open_auctions: num(o.auctions),
      open_wants: num(((await env.DB.prepare("SELECT COUNT(*) AS n FROM wants WHERE status='open' AND ends_at>?").bind(t).first()) || {}).n) });   // 8u
  }
  if (was === "players") return json(await alle(`SELECT a.player AS eos_id, a.name, a.coins, d.discord_id, o.server AS last_map, o.seen AS last_seen
      FROM accounts a LEFT JOIN discord_links d ON d.player=a.player LEFT JOIN online o ON o.player=a.player ORDER BY a.coins DESC LIMIT ?`, lim));
  if (was === "offers") return json(await alle(`SELECT id, item_name AS item, qty, price, price_item, per_unit, seller, seller_name, server AS map, created, status
      FROM listings WHERE kind LIKE 'shop%' AND status=? ORDER BY id DESC LIMIT ?`, q.get("status") || "open", lim));
  if (was === "auctions") return json(await alle(`SELECT id, item_name AS item, qty, price AS min_bid, price_item, buy_now, ends_at, cur_bid AS highest_bid,
      bidder AS highest_bidder, bidder_name AS highest_bidder_name, seller, seller_name, server AS map, created, status
      FROM listings WHERE kind='auction' AND status=? ORDER BY id DESC LIMIT ?`, q.get("status") || "open", lim));
  if (was === "adminshop") {
    const wo = woche(t);
    const so = await alle("SELECT def, n FROM as_sold WHERE week=?", wo);
    const verkauft = await alle("SELECT item_name, COUNT(*) AS purchases, COALESCE(SUM(qty),0) AS qty, COALESCE(SUM(price),0) AS coins FROM trades WHERE kind='admin' GROUP BY item_name");
    return json({ items: await alle(`SELECT MIN(id) AS id, name AS item, category, price, cooldown_min, COUNT(*) AS maps FROM adminshop WHERE active=1 AND ${AS_FRISCH_SQL} GROUP BY descr, price ORDER BY name`, t - ADMINSHOP_FRISCH),   // version 8r
      weekly_limit_sold_this_week: so, sold_total: verkauft });
  }
  if (was === "buyback") {   // version 8r: items players sold to the admin shop (newest first) + totals per item
    const seit = num(q.get("since"), t - 30 * 86400);
    return json({ since: seit,
      sales: await alle("SELECT id, seller AS eos_id, seller_name AS name, item_name AS item, qty, price AS coins, created FROM trades WHERE kind='buyback' AND created>=? ORDER BY id DESC LIMIT ?", seit, lim),
      totals: await alle("SELECT item_name AS item, COUNT(*) AS sales, COALESCE(SUM(qty),0) AS qty, COALESCE(SUM(price),0) AS coins FROM trades WHERE kind='buyback' AND created>=? GROUP BY item_name ORDER BY coins DESC", seit) });
  }
  if (was === "wheel") {
    const { w, gew, summe } = await radLesen(env);
    const sp = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(price),0) AS paid FROM trades WHERE kind='wheel'").first();
    return json({ on: !!w.on_, price_per_spin: round2(w.price), wait_minutes: w.pause, spins: num(sp.n), coins_paid_for_spins: round2(sp.paid),
      prizes: gew.map((g) => ({ name: g.name, kind: g.art === "C" ? "coins" : "item", value: g.art === "C" ? num(g.wert) : g.wert, chance_percent: summe > 0 ? round2((g.gewicht / summe) * 100) : 0 })) });
  }
  if (was === "lottery") {
    const L = await lottoCfg(env);
    return json({ on: !!L.on_, status: L.status, round: L.round, jackpot: round2(L.pot), ticket_price: round2(L.price), start_jackpot: round2(L.base), hours: L.hours,
      draw_at: L.ends_at, auto_restart: !!L.auto, last: { round: L.last_round, winner: L.last_name, jackpot: round2(L.last_pot), tickets: L.last_tickets, all_tickets: L.last_all, at: L.last_at },
      tickets: L.status === "open" ? await alle("SELECT player AS eos_id, player_name AS name, server AS map, n AS tickets, paid FROM lotto_tickets WHERE round=? AND n>0 ORDER BY n DESC", L.round) : [] });
  }
  if (was === "transactions") {
    const seit = num(q.get("since"), t - 86400);
    return json({ since: seit,
      coin_movements: await alle("SELECT l.id, l.player AS eos_id, a.name, l.delta, l.balance, l.reason, l.source, l.created FROM ledger l LEFT JOIN accounts a ON a.player=l.player WHERE l.created>=? ORDER BY l.id LIMIT ?", seit, lim),
      trades: await alle("SELECT id, kind, ref, buyer, buyer_name, seller, seller_name, item_name, qty, price, currency, source, created FROM trades WHERE created>=? ORDER BY id LIMIT ?", seit, lim) });
  }
  if (was === "wheel_spins") {   // version 8m: lucky wheel results (game + Discord), newest first; map = where the player was last seen
    // version 8p: delivered = false while the game has not confirmed the delivery of a spin drawn by the backend (source game-open)
    return json((await alle(`SELECT t.id, t.buyer AS eos_id, t.buyer_name AS name, t.item_name AS prize, t.price AS cost, t.source, t.created, o.server AS map
      FROM trades t LEFT JOIN online o ON o.player=t.buyer WHERE t.kind='wheel' AND t.created>=? ORDER BY t.id DESC LIMIT ?`, num(q.get("since"), t - 86400), lim))
      .map((x) => ({ ...x, delivered: x.source !== "game-open" })));
  }
  if (was === "wheel_next") {   // version 8p: next lucky wheel spin per player (shared by game and Discord)
    const { w } = await radLesen(env);
    const pause = Math.max(0, Math.round(num(w.pause) * 60));
    const pl = q.get("player");
    const z = await alle(`SELECT c.player AS eos_id, a.name, c.free_at FROM cooldowns c LEFT JOIN accounts a ON a.player=c.player WHERE c.cd_key='WHEEL' AND c.free_at>?${pl ? " AND c.player=?" : ""} ORDER BY c.free_at LIMIT ?`, ...(pl ? [t, pl, lim] : [t, lim]));
    return json({ wait_minutes: w.pause, waiting: z.map((x) => ({ ...x, next_spin_at: Math.min(x.free_at, t + pause), wait_seconds: Math.max(0, Math.min(x.free_at - t, pause)) })) });
  }
  if (was === "bids") {   // version 8p: bid history of an auction (recorded since 8p)
    return json(await alle("SELECT id, listing AS auction, player AS eos_id, name, amount, source, created FROM bids WHERE listing=? ORDER BY id DESC LIMIT ?", num(q.get("id"), 0), lim));
  }
  if (was === "item") {   // version 8p: details of one offer or auction
    const l = await env.DB.prepare(`SELECT id, kind, status, item_name AS item, item_info, item_cls, qty, price, price_item, per_unit, buy_now, cur_bid AS highest_bid,
      bidder AS highest_bidder, bidder_name AS highest_bidder_name, seller, seller_name, server AS map, created, ends_at FROM listings WHERE id=?`).bind(num(q.get("id"), 0)).first();
    return l ? json(l) : json({ error: "no such offer or auction" }, 404);
  }
  if (was === "rcon") {   // version 8h: results of console/RCON commands right away (the server log can be late)
    const id = q.get("id");
    if (id) return json(await alle("SELECT id, order_id, sender, command, answer, created FROM rcon_log WHERE order_id=? ORDER BY id DESC LIMIT 20", String(id).slice(0, 80)));
    return json(await alle("SELECT id, order_id, sender, command, answer, created FROM rcon_log WHERE created>=? ORDER BY id DESC LIMIT ?", num(q.get("since"), t - 86400), lim));
  }
  if (was === "minprice") {   // version 8o
    const R = await mpLesen(env);
    return json({ on: R.an, rules: R.liste.map((x) => ({ key: x.k, applies_to: mpText(x.k), coins: round2(x.coins),
      type: ["global", "adminshop"].includes(x.k) ? x.k : { bp: "blueprint", dino: "dino", dinoflat: "dino_flat", dinolvl: "dino_level", cat: "category" }[x.k.split("|")[0]],   // 8r/8s
      blueprint: /^(bp|dino|dinoflat|dinolvl)\|/.test(x.k) && x.k.split("|")[1] !== "*" ? x.k.split("|")[1] : undefined,
      from_level: x.k.startsWith("dinolvl|") ? num(x.k.split("|")[2]) : undefined, all_creatures: x.k.startsWith("dinolvl|*|") || undefined,
      category: x.k.startsWith("cat|") ? x.k.split("|")[1] : undefined, quality: x.k.includes("|q") ? num(x.k.split("|q")[1]) : undefined })), blueprints_tradeable: !R.bpAus });
  }
  if (was === "wants") {   // version 8u: open buy requests ("I am looking for X, I pay Y coins"), newest first
    const r = await alle(`SELECT id, player AS eos_id, player_name AS player, server AS map, item_name AS item, item_cls, category, qty, price, req, created, ends_at
      FROM wants WHERE status='open' AND ends_at>? ORDER BY id DESC LIMIT ?`, t, lim);
    return json(r.map((x) => ({ ...x, requirement: wantReqText(x.req), min_level: x.req && x.req[0] === "L" ? num(x.req.slice(1)) : null,
      min_quality: x.req && x.req[0] === "Q" ? WANT_Q[num(x.req.slice(1))] : null })));
  }
  if (was === "mailbox") return json(await alle(`SELECT m.id, m.player AS eos_id, a.name, m.type, m.amount, m.item_name, m.note, m.created FROM mailbox m
      LEFT JOIN accounts a ON a.player=m.player WHERE m.claimed=0 ORDER BY m.id DESC LIMIT ?`, lim));
  return json({ error: "unknown endpoint", endpoints: ["summary", "players", "offers", "wants", "auctions", "adminshop", "wheel", "wheel_spins", "wheel_next", "bids", "item", "lottery", "transactions", "mailbox", "rcon", "minprice"] }, 404);
}

export default {
  async fetch(req, env, ctx) {
    let r;
    try {
      const pfad = new URL(req.url).pathname.replace(/\/+$/, "");
      if (pfad === "/api/admin/link") return await linkApi(req, env);   // version 8s
      if (pfad.startsWith("/api/admin/")) return await leseApi(req, env, pfad);
      r = pfad === "/discord" && req.method === "POST" ? await discordHandle(req, env, ctx) : await handle(req, env);
    } catch (e) {
      let pf = ""; try { pf = new URL(req.url).pathname.replace(/\/+$/, ""); } catch (x) { /* */ }
      r = WIEDERHOLBAR.has(pf) ? new Response("BUSY|" + clean(e && e.message), { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } })
        : err("SERVER", clean(e && e.message), 500);
    }
    if (ANSAGEN.length) {
      if (ctx && ctx.waitUntil) ctx.waitUntil(ansagenSenden(env)); else await ansagenSenden(env);
    }
    return r;
  },
  async scheduled(event, env, ctx) {
    // New tables are created here too (the cron can run before any game server has called the backend).
    ctx.waitUntil((async () => { try { await migrate(env); await settle(env); try { const r = await discordBefehleEintragen(env); if (r !== "up to date") { console.log("Discord commands: " + r); await env.DB.prepare("INSERT INTO kv(k,v) VALUES('discord_cmds_result',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(new Date().toISOString().slice(0, 16) + " " + String(r).slice(0, 300)).run(); } } catch (e) { console.log("Discord commands error: " + e.message); } } finally { await ansagenSenden(env); } })());
  },
};