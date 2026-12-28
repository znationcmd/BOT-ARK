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

class SafeError(Exception):
    pass

def log(msg):
    print("BUILD " + msg, flush=True)

def request(url, token, payload=None):
    data = json.dumps(payload).encode() if payload is not None else None
    headers = {"Authorization": token, "User-Agent": "CMD-Extinction-Build/1.0",
               "Content-Type": "application/json"}
    req = urllib.request.Request(url, data=data, headers=headers)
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

def discord(path, payload=None):
    return request(DISCORD + path, "Bot " + os.environ["DISCORD_TOKEN"], payload)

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
        isinstance(v, str) and v for k, v in rows.items()):
        raise SafeError("invalid structure result")
    uncertain = value.get("uncertain", [])
    if not isinstance(uncertain, list) or not all(isinstance(k, str) and k for k in uncertain):
        raise SafeError("invalid uncertain identity list")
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

def payload(name, rows, baseline=False, excluded=0):
    if baseline:
        title = "🏗️ BUILD — Surveillance activée"
        description = (f"**Carte : {name}**\n"
                       f"{len(rows):,} structures enregistrées comme référence.\n"
                       "Les nouvelles constructions seront signalées après les sauvegardes du serveur.")
        color = 0x36B37E
    else:
        count = len(rows)
        title = "🏗️ Nouvelle construction" if count == 1 else f"🏗️ {count} nouvelles constructions"
        counter = collections.Counter(clean_name(cls) for cls in rows.values())
        items = sorted(counter.items(), key=lambda x: (-x[1], x[0]))
        listing = "\n".join(f"• {n} × {cls}" for cls, n in items[:25])
        if len(items) > 25:
            listing += f"\n… et {sum(n for _, n in items[25:])} autres structures."
        description = f"**Carte : {name}**\n{listing}\n\nDétection par sauvegarde ARK."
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
        conn.execute("""CREATE TABLE IF NOT EXISTS cmd_ark_build_outbox_v1 (
            id text PRIMARY KEY, payload jsonb NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now(),
            sent_at timestamptz, discord_id text)""")

def update_state(conn, service, name, stamp, size, rows, uncertain):
    from psycopg.types.json import Jsonb
    with conn.transaction():
        old = conn.execute("""SELECT map_name,save_stamp,save_size,seen,last_count
                   FROM cmd_ark_build_state_v1 WHERE service_id=%s FOR UPDATE""",
                   (service,)).fetchone()
        if old is not None and old[0] != name:
            raise SafeError("map identity changed; refusing comparison")
        if old is not None and stamp <= old[1]:
            log(f"{name}: old or unchanged save skipped")
            return
        seen = {normalize_seen(key) for key in old[3]} if old else set()
        added = diff_seen(seen, rows) if old else {}
        # A reset/rollback or a truncated save must not cause misleading alerts.
        if old and len(rows) < old[4] * 0.5:
            raise SafeError("structure count fell by over 50%; baseline retained")
        seen.update(rows)
        seen.update(uncertain)
        conn.execute("""INSERT INTO cmd_ark_build_state_v1 VALUES (%s,%s,%s,%s,%s,%s)
          ON CONFLICT(service_id) DO UPDATE SET save_stamp=EXCLUDED.save_stamp,
          save_size=EXCLUDED.save_size,seen=EXCLUDED.seen,last_count=EXCLUDED.last_count""",
          (service, name, stamp, size, Jsonb(sorted(seen)), len(rows)))
        if not old or added:
            key = hashlib.sha256(f"{service}:{stamp}:{size}".encode()).hexdigest()[:25]
            conn.execute("""INSERT INTO cmd_ark_build_outbox_v1(id,payload)
              VALUES (%s,%s) ON CONFLICT DO NOTHING""",
              (key, Jsonb(payload(name, rows if not old else added, baseline=not old, excluded=len(uncertain)))))
        log(f"{name}: structures={len(rows)} new={len(added)} baseline={not bool(old)} excluded={len(uncertain)}")

def poll(conn, service):
    gs = api(service)
    name = map_name(gs)
    previous = conn.execute("""SELECT save_stamp,save_size FROM cmd_ark_build_state_v1
                               WHERE service_id=%s""", (service,)).fetchone()
    f = gs["credentials"]["ftp"]
    with ftplib.FTP() as ftp:
        ftp.connect(f["hostname"], int(f.get("port") or 21), timeout=60)
        ftp.login(f["username"], f["password"])
        remote, size, stamp = identify_save(ftp, name)
        if previous and stamp <= previous[0]:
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
    update_state(conn, service, name, stamp, size, value["structures"], value.get("uncertain", []))

def flush(conn):
    # Check that the configured channel belongs to the intended community.
    channel = discord(f"/channels/{CHANNEL}")
    if str(channel.get("guild_id")) != GUILD:
        raise SafeError("Discord channel guild mismatch")
    for key, message in conn.execute("""SELECT id,payload FROM cmd_ark_build_outbox_v1
                   WHERE sent_at IS NULL ORDER BY created_at,id LIMIT 20""").fetchall():
        message = dict(message, nonce=key, enforce_nonce=True)
        sent = discord(f"/channels/{CHANNEL}/messages", message)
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
    run()
