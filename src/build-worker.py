"""Read-only ARK ASA save surveillance. No RCON writes or server changes."""
import collections
import ftplib
import hashlib
import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import uuid

MAPS = ("Astraeos", "Ragnarok", "Dragontopia")
IDS = (20298043, 20289553, 20289430)
POLL_SECONDS = max(120, int(os.getenv("BUILD_POLL_SECONDS", "300")))
CHANNEL = os.getenv("BUILD_CHANNEL_ID", "1520552620702302249")
GUILD = os.getenv("BUILD_GUILD_ID", "1413520544657313904")
DISCORD = "https://discord.com/api/v10"
FILTER_VERSION = 2

class SafeError(Exception):
    pass

def log(msg):
    print("BUILD " + msg, flush=True)

def request(url, token, payload=None, method=None):
    data = json.dumps(payload).encode() if payload is not None else None
    headers = {"Authorization": token, "User-Agent": "CMD-Extinction-Build/1.0",
               "Content-Type": "application/json"}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.load(resp)
    except urllib.error.HTTPError as exc:
        # Never log request credentials or provider response contents.
        if exc.code == 429:
            try:
                delay = min(60, max(1, float(json.load(exc).get("retry_after", 5))))
                time.sleep(delay)
            except Exception:
                pass
        raise SafeError(f"HTTP {exc.code}") from None

def api(service):
    return request(f"https://api.nitrado.net/services/{service}/gameservers",
                   "Bearer " + os.environ["NITRADO_TOKEN"])["data"]["gameserver"]

def discord(path, payload=None, method=None):
    return request(DISCORD + path, "Bot " + os.environ["DISCORD_TOKEN"], payload, method)

def map_name(gs):
    values = (gs.get("settings", {}).get("config", {}).get("map", ""),
              gs.get("game_specific", {}).get("map", ""))
    for value in values:
        name = str(value).lower().replace("dragotopia", "dragontopia")
        for m in MAPS:
            if m.lower() in name:
                return m
    raise SafeError("map not matched")

def identify_save(ftp, name):
    root = "arksa/ShooterGame/Saved/SavedArks"
    names = [name]
    if name == "Dragontopia":
        names.append("Dragotopia")
    for m in names:
        remote = f"{root}/{m}_WP/{m}_WP.ark"
        try:
            ftp.voidcmd("TYPE I")
            size = ftp.size(remote)
            stamp = ftp.sendcmd("MDTM " + remote)
            if size is None or not 1024 < size < 800000000:
                raise SafeError("save size out of range")
            if not re.fullmatch(r"213 \d{14}(?:\.\d+)?", stamp):
                raise SafeError("invalid modification time")
            return remote, size, stamp
        except ftplib.error_perm:
            continue
    raise SafeError("world save not found")

def parse_file(local):
    result = subprocess.run([sys.executable, "/app/build-save-parser.py", str(local)],
                            capture_output=True, timeout=300)
    # Only the parser's JSON output is inspected; never log raw game data.
    try:
        value = json.loads(result.stdout.splitlines()[-1])
    except (ValueError, IndexError):
        raise SafeError(f"parser exit={result.returncode} no result") from None
    if result.returncode or "error" in value:
        reason = re.sub(r"[^a-zA-Z0-9_]", "", str(value.get("error", "unknown")))[:80]
        counts = " ".join(f"{key}={value[key]}" for key in
                          ("parse_errors", "missing_ids", "conflicts", "unknown_errors", "structures")
                          if isinstance(value.get(key), int))
        raise SafeError(f"parser exit={result.returncode} {reason} {counts}")
    rows = value.get("structures")
    if not isinstance(rows, dict) or not all(isinstance(k, str) and k and
        isinstance(v, dict) and isinstance(v.get("class"), str) and
        isinstance(v.get("team"), int) and 50000 <= v["team"] < 2000000000
        and (v.get("owner") is None or isinstance(v["owner"], str))
        for k, v in rows.items()):
        raise SafeError("invalid structure result")
    for field in ("uncertain", "candidates"):
        ids = value.get(field)
        if not isinstance(ids, list) or not all(isinstance(k, str) and k for k in ids):
            raise SafeError("invalid identity list")
    if not set(rows).issubset(set(value["candidates"])):
        raise SafeError("structure identities missing from candidate set")
    return value

def clean_name(cls):
    # Keep the actual game class for mod structures; avoid Markdown injection.
    name = cls.rsplit(".", 1)[-1].removesuffix("_C")
    return re.sub(r"[^\w /-]", " ", name).strip()[:100] or "Structure"

def normalize_seen(value):
    try:
        return str(uuid.UUID(value))
    except (ValueError, TypeError, AttributeError):
        return value

def diff_seen(seen, rows):
    return {key: cls for key, cls in rows.items() if key not in seen}

def label_owner(row):
    name = row.get("owner") or ("ID " + str(row["team"]))
    return re.sub(r"[^\w . /-]", " ", name).strip()[:80] or ("ID " + str(row["team"]))

def team_counts(rows):
    counts = collections.Counter(row["team"] for row in rows.values())
    names = {}
    for row in rows.values():
        if row.get("owner"):
            names[row["team"]] = label_owner(row)
    return counts, names

def payload(name, rows, baseline=False, excluded=0, all_rows=None):
    counts, names = team_counts(all_rows if all_rows is not None else rows)
    if baseline:
        title = "🏗️ BUILD — Surveillance activée"
        description = (f"**Carte : {name}**\n"
                       "Surveillance des constructions appartenant aux joueurs et tribus. "
                       "Les objets du décor et les objets non attribués ne sont pas comptés.\n")
        if len(counts) == 1:
            team, count = next(iter(counts.items()))
            description += f"**Propriétaire : {names.get(team, 'ID ' + str(team))}**\n"
            description += f"Structures attribuées dans la sauvegarde : **{count}**\n"
        elif not counts:
            description += "Aucune structure attribuée à une tribu ou un joueur détectée.\n"
        else:
            description += f"Structures attribuées sur la carte : **{sum(counts.values())}** ({len(counts)} propriétaires)\n"
        description += "Les nouvelles constructions sont signalées après les sauvegardes."
        color = 0x36B37E
    else:
        count = len(rows)
        title = "🏗️ Nouvelle construction" if count == 1 else f"🏗️ {count} nouvelles constructions"
        counter = collections.Counter((row["team"], clean_name(row["class"])) for row in rows.values())
        items = sorted(counter.items(), key=lambda x: (x[0][0], -x[1], x[0][1]))
        blocks = []
        current_team = None
        shown = 0
        for (team, cls), n in items[:25]:
            if current_team != team:
                blocks.append(f"**Tribu / propriétaire : {names.get(team, 'ID ' + str(team))}**")
                blocks.append(f"Structures attribuées : {counts.get(team, 0)}")
                current_team = team
            blocks.append(f"• {n} × {cls}")
            shown += n
        listing = "\n".join(blocks)
        if len(listing) > 3500:
            listing = listing[:3500] + "…"
        if shown < count:
            listing += f"\n… et {count - shown} autres structures."
        description = f"**Carte : {name}**\n{listing}\n\nDétection par sauvegarde ARK ; constructeur exact non vérifié."
        color = 0xF5A623
    if excluded:
        description += f"\n{excluded} objet(s) illisible(s) exclu(s) de la détection."
    return {"embeds": [{"title": title, "description": description,
                       "color": color, "footer": {"text": "CMD EXTINCTION • BOT ARK"}}],
            "allowed_mentions": {"parse": []}}

def init_db(conn):
    with conn.transaction():
        conn.execute("""CREATE TABLE IF NOT EXISTS cmd_ark_build_state_v1 (
            service_id bigint PRIMARY KEY, map_name text NOT NULL,
            save_stamp text NOT NULL, save_size bigint NOT NULL, seen jsonb NOT NULL,
            last_count integer NOT NULL)""")
        conn.execute("ALTER TABLE cmd_ark_build_state_v1 ADD COLUMN IF NOT EXISTS filter_version integer NOT NULL DEFAULT 1")
        conn.execute("""CREATE TABLE IF NOT EXISTS cmd_ark_build_outbox_v1 (
            id text PRIMARY KEY, payload jsonb NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now(),
            sent_at timestamptz, discord_id text)""")

def update_state(conn, service, name, stamp, size, rows, uncertain, candidates):
    from psycopg.types.json import Jsonb
    with conn.transaction():
        old = conn.execute("""SELECT map_name,save_stamp,save_size,seen,last_count,filter_version
                   FROM cmd_ark_build_state_v1 WHERE service_id=%s FOR UPDATE""",
                   (service,)).fetchone()
        if old is not None and old[0] != name:
            raise SafeError("map identity changed; refusing comparison")
        upgrade = old is not None and old[5] < FILTER_VERSION
        if old is not None and (stamp < old[1] or (stamp == old[1] and not upgrade)):
            log(f"{name}: old or unchanged save skipped")
            return
        seen = {normalize_seen(key) for key in old[3]} if old else set()
        added = diff_seen(seen, rows) if old else {}
        # A filter change legitimately lowers the count; preserve the
        # previous GUID history and establish the refined count once.
        if old and not upgrade and old[4] > 0 and len(rows) < old[4] * 0.5:
            raise SafeError("structure count fell by over 50%; baseline retained")
        seen.update(candidates)
        seen.update(uncertain)
        conn.execute("""INSERT INTO cmd_ark_build_state_v1
          (service_id,map_name,save_stamp,save_size,seen,last_count,filter_version)
          VALUES (%s,%s,%s,%s,%s,%s,%s)
          ON CONFLICT(service_id) DO UPDATE SET save_stamp=EXCLUDED.save_stamp,
          save_size=EXCLUDED.save_size,seen=EXCLUDED.seen,last_count=EXCLUDED.last_count,
          filter_version=EXCLUDED.filter_version""",
          (service, name, stamp, size, Jsonb(sorted(seen)), len(rows), FILTER_VERSION))
        if not old or upgrade:
            message = payload(name, rows, baseline=True, excluded=len(uncertain))
            if upgrade:
                previous = conn.execute("""SELECT id,discord_id FROM cmd_ark_build_outbox_v1
                   WHERE payload->'embeds'->0->>'title' = %s
                     AND payload->'embeds'->0->>'description' LIKE %s
                   ORDER BY created_at DESC LIMIT 1""",
                   ("🏗️ BUILD — Surveillance activée", f"**Carte : {name}**%")).fetchone()
                if previous and previous[1]:
                    message["_edit_message_id"] = previous[1]
                elif previous:
                    # An unsent obsolete baseline must not be sent.
                    conn.execute("UPDATE cmd_ark_build_outbox_v1 SET payload=%s WHERE id=%s",
                                 (Jsonb(message), previous[0]))
                    message = None
            if message:
                key = hashlib.sha256(f"{service}:filter:{FILTER_VERSION}".encode()).hexdigest()[:25]
                conn.execute("""INSERT INTO cmd_ark_build_outbox_v1(id,payload)
                  VALUES (%s,%s) ON CONFLICT DO NOTHING""", (key, Jsonb(message)))
        if upgrade:
            # Previously emitted broad-classifier alerts are not reliable.
            # Amend only old notifications for this map, never delete history.
            prior_events = conn.execute("""SELECT id,discord_id FROM cmd_ark_build_outbox_v1
                WHERE payload->'embeds'->0->>'description' LIKE %s
                  AND payload->'embeds'->0->>'title' LIKE %s
                  AND discord_id IS NOT NULL AND payload->'embeds'->0->>'description' NOT LIKE %s
                LIMIT 20""",
                (f"**Carte : {name}**%", "🏗️ %construction%", "%constructeur exact non vérifié%")).fetchall()
            for old_id, discord_id in prior_events:
                correction = {"_edit_message_id": discord_id,
                  "embeds": [{"title":"🛠️ BUILD — Ancienne détection corrigée",
                  "description":f"**Carte : {name}**\nLe premier filtre comptait aussi des objets qui ne sont pas des constructions de joueurs. Cette ancienne alerte n'est pas un nombre fiable de nouvelles constructions.",
                  "color":0x808080,"footer":{"text":"CMD EXTINCTION • BOT ARK"}}],
                  "allowed_mentions":{"parse":[]}}
                key = hashlib.sha256(f"{old_id}:filter-correction".encode()).hexdigest()[:25]
                conn.execute("""INSERT INTO cmd_ark_build_outbox_v1(id,payload)
                  VALUES (%s,%s) ON CONFLICT DO NOTHING""", (key, Jsonb(correction)))
        if added:
            key = hashlib.sha256(f"{service}:{stamp}:{size}:events".encode()).hexdigest()[:25]
            conn.execute("""INSERT INTO cmd_ark_build_outbox_v1(id,payload)
              VALUES (%s,%s) ON CONFLICT DO NOTHING""",
              (key, Jsonb(payload(name, added, excluded=len(uncertain), all_rows=rows))))
        counts, names = team_counts(rows)
        reference = [counts[t] for t, n in names.items() if n.casefold() == "les impossibles"]
        log(f"{name}: owned={len(rows)} broad_candidates={len(candidates)} teams={len(counts)} new={len(added)} filter={FILTER_VERSION} excluded={len(uncertain)}")
        if len(reference) == 1:
            log(f"{name}: reference tribe Les Impossibles structures={reference[0]}")

def poll(conn, service):
    gs = api(service)
    name = map_name(gs)
    previous = conn.execute("""SELECT save_stamp,save_size,filter_version FROM cmd_ark_build_state_v1
                               WHERE service_id=%s""", (service,)).fetchone()
    f = gs["credentials"]["ftp"]
    with ftplib.FTP() as ftp:
        ftp.connect(f["hostname"], int(f.get("port") or 21), timeout=60)
        ftp.login(f["username"], f["password"])
        remote, size, stamp = identify_save(ftp, name)
        if previous and (stamp < previous[0] or (stamp == previous[0] and previous[2] >= FILTER_VERSION)):
            log(f"{name}: no newer save")
            return
        with tempfile.TemporaryDirectory() as d:
            local = pathlib.Path(d) / "world.ark"
            with local.open("wb") as out:
                def write(chunk):
                    if out.tell() + len(chunk) > size:
                        raise SafeError("save grew during download")
                    out.write(chunk)
                ftp.retrbinary("RETR " + remote, write, blocksize=256*1024)
            if local.stat().st_size != size or ftp.size(remote) != size or ftp.sendcmd("MDTM " + remote) != stamp:
                raise SafeError("save changed during download; retry next cycle")
            value = parse_file(local)
    update_state(conn, service, name, stamp, size, value["structures"], value["uncertain"], value["candidates"])

def flush(conn):
    # Check that the configured channel belongs to the intended community.
    channel = discord(f"/channels/{CHANNEL}")
    if str(channel.get("guild_id")) != GUILD:
        raise SafeError("Discord channel guild mismatch")
    for key, message in conn.execute("""SELECT id,payload FROM cmd_ark_build_outbox_v1
                   WHERE sent_at IS NULL ORDER BY created_at,id LIMIT 20""").fetchall():
        message = dict(message)
        edit_id = message.pop("_edit_message_id", None)
        if edit_id:
            try:
                sent = discord(f"/channels/{CHANNEL}/messages/{edit_id}", message, "PATCH")
            except SafeError as exc:
                if str(exc) != "HTTP 404":
                    raise
                sent = discord(f"/channels/{CHANNEL}/messages", dict(message, nonce=key, enforce_nonce=True))
        else:
            sent = discord(f"/channels/{CHANNEL}/messages", dict(message, nonce=key, enforce_nonce=True))
        if str(sent.get("channel_id")) != CHANNEL or not sent.get("id"):
            raise SafeError("Discord receipt invalid")
        conn.execute("UPDATE cmd_ark_build_outbox_v1 SET sent_at=now(),discord_id=%s WHERE id=%s",
                     (str(sent["id"]), key))
        log(f"Discord sent channel={CHANNEL} message={sent['id']}")
    conn.execute("DELETE FROM cmd_ark_build_outbox_v1 WHERE sent_at < now() - interval '30 days'")

def try_flush(conn):
    try:
        flush(conn)
    except Exception as exc:
        log("Discord send failed: " + (str(exc) if isinstance(exc, SafeError) else type(exc).__name__))

def run():
    import psycopg
    for key in ("DATABASE_URL", "DISCORD_TOKEN", "NITRADO_TOKEN"):
        if not os.getenv(key):
            raise SafeError("missing environment variable " + key)
    log("continuous worker starting")
    while True:
        try:
            with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True, connect_timeout=15) as conn:
                # Single worker at a time (also during a Railway deployment overlap).
                if not conn.execute("SELECT pg_try_advisory_lock(6046032801)").fetchone()[0]:
                    log("another BUILD worker active; waiting")
                else:
                    init_db(conn)
                    while True:
                        started = time.monotonic()
                        try_flush(conn)
                        for service in IDS:
                            try:
                                for attempt in range(2):
                                    try:
                                        poll(conn, service)
                                        break
                                    except SafeError as exc:
                                        if attempt or "during download" not in str(exc):
                                            raise
                                        log(f"service={service} save changing; retrying shortly")
                                        time.sleep(8)
                            except Exception as exc:
                                log(f"service={service} " + (str(exc) if isinstance(exc, SafeError) else type(exc).__name__))
                            try_flush(conn)
                        if conn.closed or conn.broken:
                            raise SafeError("database connection closed")
                        time.sleep(max(15, POLL_SECONDS - (time.monotonic() - started)))
        except Exception as exc:
            log("worker retry: " + (str(exc) if isinstance(exc, SafeError) else type(exc).__name__))
        time.sleep(30)

if __name__ == "__main__":
    import threading
    import admin_log_formatter
    threading.Thread(target=admin_log_formatter.run, name="admin-log-formatter", daemon=True).start()
    run()
