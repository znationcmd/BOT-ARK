"""Format the existing Awesome ARK Tools admin webhook in place.
No game commands, no deletes, no other Discord channels.
"""
import collections
import json
import os
import re
import time
import urllib.error
import urllib.request
import uuid
import admin_card

API = "https://discord.com/api/v10"
GUILD = os.getenv("ADMIN_LOG_GUILD_ID", "1413520544657313904")
CHANNEL = os.getenv("ADMIN_LOG_CHANNEL_ID", "1520552617573482556")
WEBHOOK = os.getenv("ADMIN_LOG_WEBHOOK_ID", "1587049163550367765")
MARKER = "CMD EXTINCTION • LOG ADMIN"
INTERVAL = 15
CARD_PREFIX = "cmd-admin-card-v1-"
MAPS = {
    "astraeos": ("ASTRAEOS • OMEGA", 0x9B59B6, "🟣"),
    "ragnarok": ("RAGNAROK • PRIMAL CHAOS", 0xE67E22, "🔥"),
    "dragontopia": ("DRAGONTOPIA • SHINY / RUNIC", 0x16A8A2, "🐉"),
}
HEADER = re.compile(r"\[\s*CMD\s*Extinction\s*\|\s*([^|\]]+)\s*\|[^\]]*\]", re.I)
WEBHOOK_URL = re.compile(r"(?:https?://)?(?:canary\.|ptb\.)?discord(?:app)?\.com/api(?:/v\d+)?/webhooks/\d+/[^\s<>\"']+", re.I)
URL = re.compile(r"https?://[^\s<>\"']+", re.I)
SECRET = re.compile(r"(?i)(\b(?:token|secret|password|passwd|authorization|apikey|api[_ -]?key|webhook|rconpassword|serveradminpassword)\b\s*[:=]\s*)(?:Bearer\s+)?[^\s,;]+")
SECRET_COMMAND = re.compile(r"(?i)\b(?:enablecheats|serveradminpassword|rconpassword|setpassword|setadminpassword|login|settoken|setapikey)\b")
TEXT_KEYS = {"welcomemessage": "Message de bienvenue", "discordinvitebuttonname": "Nom du bouton Discord"}
CONFIG_LABELS = {
    "adminloggingwebhook": "Webhook des commandes administrateur",
    "dc_invitelink": "Lien d’invitation Discord",
    "welcomemessage": "Message de bienvenue",
    "discordinvitebuttonname": "Nom du bouton Discord",
}

class ApiError(Exception):
    def __init__(self, status):
        self.status = status
        super().__init__(f"HTTP {status}")

def log(text):
    print("ADMIN FORMAT " + text, flush=True)

def request(path, token=None, payload=None, method=None, files=None):
    headers = {"User-Agent": "CMD-Extinction-Admin-Formatter/1.0", "Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bot " + token
    data = json.dumps(payload).encode() if payload is not None else None
    if files:
        boundary = "cmd-" + uuid.uuid4().hex
        chunks = [f"--{boundary}\r\nContent-Disposition: form-data; name=\"payload_json\"\r\nContent-Type: application/json\r\n\r\n".encode(), data, b"\r\n"]
        for index,(filename,raw) in enumerate(files):
            chunks.extend([f"--{boundary}\r\nContent-Disposition: form-data; name=\"files[{index}]\"; filename=\"{filename}\"\r\nContent-Type: image/png\r\n\r\n".encode(), raw, b"\r\n"])
        chunks.append(f"--{boundary}--\r\n".encode())
        data = b"".join(chunks)
        headers["Content-Type"] = "multipart/form-data; boundary=" + boundary
    for attempt in range(3):
        try:
            req = urllib.request.Request(API + path, data=data, headers=headers, method=method)
            with urllib.request.urlopen(req, timeout=20) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            status = error.code
            if status != 429 or attempt == 2:
                raise ApiError(status) from None
            try:
                delay = float(json.load(error).get("retry_after", 2))
            except Exception:
                delay = 2
            time.sleep(min(60, max(1, delay)))
    raise ApiError(429)

def normalize_map(value):
    name = value.strip().casefold().replace("dragotopia", "dragontopia")
    return name if name in MAPS else None

def redact(value):
    value = WEBHOOK_URL.sub("[WEBHOOK MASQUÉ]", value)
    value = URL.sub("[LIEN MASQUÉ]", value)
    return SECRET.sub(r"\1[MASQUÉ]", value)

def safe(value, limit=900):
    value = redact(str(value)).replace("@", "＠")
    value = re.sub(r"[\x00-\x08\x0b-\x1f\x7f]", "", value).strip()
    # Do not let untrusted game/player names create Discord formatting.
    value = re.sub(r"([*_~`|\\])", r"\\\1", value)
    return value[:limit] or "—"

def identify(body):
    body = body.strip()
    m = re.fullmatch(r"(.+?) changed configuration ['\"](.+?)['\"] to\s*(.*?)\.?$", body, re.I | re.S)
    if m:
        actor, key, value = m.groups()
        k = key.casefold()
        label = CONFIG_LABELS.get(k, key)
        # Only known non-sensitive settings show their value.
        value = value if k in TEXT_KEYS else "Valeur masquée"
        return ("⚙️ Configuration modifiée", actor,
                [("Paramètre", label), ("Nouvelle valeur", value or "Vide")])
    m = re.fullmatch(r"(.+?) executed console command ['\"](.*?)['\"]\.?$", body, re.I | re.S)
    if m:
        actor, command = m.groups()
        if SECRET_COMMAND.search(command):
            command = "Commande sensible (arguments masqués)"
        return ("⌨️ Commande administrative", actor, [("Commande", command)])
    m = re.fullmatch(r"(.+?) spawned (\d+) (tamed|wild)\s+(.*?)\s+([\w./-]+) of (?:lvl|level) (\d+) for ([^\s.]+)\.?$", body, re.I | re.S)
    if m:
        actor, qty, status, gender, creature, lvl, target = m.groups()
        cls = creature.rsplit("/", 1)[-1].removeprefix("BlueprintGeneratedClass.")
        cls = re.sub(r"_Character_BP(?:_C)?$", "", cls, flags=re.I)
        nature = "Apprivoisé" if status.casefold() == "tamed" else "Sauvage"
        sexe = {"random gender": "Aléatoire", "male": "Mâle", "female": "Femelle"}.get(gender.casefold(), gender)
        return ("🦖 Apparition d’une créature", actor,
                [("Créature", cls), ("Quantité", qty), ("Niveau", lvl),
                 ("État", nature), ("Sexe", sexe), ("Joueur ciblé (ID)", target)])
    m = re.fullmatch(r"(.+?) spawned ([\d,]+) (.+?) of quality (\d+) for ([^\s.]+)\.?$", body, re.I | re.S)
    if m:
        actor, qty, item, quality, target = m.groups()
        return ("📦 Objet attribué", actor, [("Objet",item), ("Quantité",qty.replace(","," ")),
                ("Qualité",quality), ("Joueur ciblé (ID)",target)])
    patterns = [
        (r"(.+?) teleported (.+)", "📍 Téléportation", "Cible / destination"),
        (r"(.+?) (?:gave|granted) (.+)", "🎁 Objet ou récompense attribué", "Détails"),
        (r"(.+?) destroyed (.+)", "🧱 Destruction", "Élément"),
        (r"(.+?) kicked (.+)", "🚪 Joueur expulsé", "Joueur / motif"),
        (r"(.+?) banned (.+)", "⛔ Joueur banni", "Joueur / motif"),
        (r"(.+?) unbanned (.+)", "✅ Bannissement levé", "Joueur"),
        (r"(.+?) spawned (.+)", "🦖 Apparition", "Détails"),
    ]
    for pattern, title, field in patterns:
        m = re.fullmatch(pattern, body, re.I | re.S)
        if m:
            return (title, m[1], [(field, m[2])])
    # Preserve unrecognised event text; never invent an actor or a command.
    # Sensible commands that weren't parsed are still masked.
    detail = "Action sensible (détails masqués)" if SECRET_COMMAND.search(body) else body
    return ("🛡️ Action administrative", None, [("Événement", detail)])

def format_message(content, timestamp=None):
    matches = list(HEADER.finditer(content))
    if not matches or content[:matches[0].start()].strip():
        return None
    events = []
    for i, match in enumerate(matches):
        name = normalize_map(match[1])
        if not name:
            return None  # Unknown map: do not rewrite or misattribute it.
        end = matches[i+1].start() if i + 1 < len(matches) else len(content)
        body = content[match.end():end].strip()
        if not body:
            return None
        title, actor, fields = identify(body)
        events.append((name, title, actor, fields))
    embeds = []
    if len(events) == 1:
        name, title, actor, details = events[0]
        map_label, color, emoji = MAPS[name]
        embed = {"author": {"name": emoji + " " + map_label}, "title": title,
                 "color": color, "footer": {"text": MARKER},
                 "fields": ([{"name": "Administrateur", "value": safe(actor), "inline": False}] if actor else []) +
                    [{"name": safe(k, 120), "value": safe(v), "inline": len(details) > 2 and len(str(v)) < 45}
                     for k,v in details]}
        if timestamp:
            embed["timestamp"] = timestamp
        embeds.append(embed)
    else:
        # AAT may batch several entries. Group by map without dropping events.
        grouped = collections.OrderedDict()
        for name, title, actor, details in events:
            lines = [f"**{title}**"]
            if actor:
                lines.append(f"Administrateur : {safe(actor, 180)}")
            lines.extend(f"{safe(k, 100)} : {safe(v, 600)}" for k,v in details)
            grouped.setdefault(name, []).append("\n".join(lines))
        for name, values in grouped.items():
            label, color, emoji = MAPS[name]
            description = "\n\n".join(values)
            if len(description) > 4000:
                return None  # Preserve original rather than silently truncate a batch.
            embed = {"author":{"name":emoji+" "+label}, "title":"🛡️ Journal administratif",
                     "description":description, "color":color, "footer":{"text":MARKER}}
            if timestamp:
                embed["timestamp"]=timestamp
            embeds.append(embed)
    total = sum(len(json.dumps(e, ensure_ascii=False)) for e in embeds)
    if len(embeds) > 10 or total > 5800:
        return None
    return {"content": "", "embeds": embeds, "allowed_mentions":{"parse":[]}}

def formatted(message):
    return any(e.get("footer", {}).get("text") == MARKER for e in message.get("embeds", []))

def rendered_image(message):
    for e in message.get("embeds",[]):
        image=e.get("image") or {}
        for key in ("url","proxy_url"):
            url=str(image.get(key,""))
            if url.startswith("https://") and CARD_PREFIX in url.split("?")[0]:
                return True
    return False

def themed(message):
    return rendered_image(message) or any(str(a.get("filename","")).startswith(CARD_PREFIX)
               for a in message.get("attachments",[]))

def restore_text_payload(message):
    """Recover the text alternative of an earlier image-only edit if needed."""
    content=message.get("content") or ""
    if not content.startswith("📋 **Détails en texte**") or "||" not in content:
        return None
    content=content.split("||",1)[1].rsplit("||",1)[0]
    embeds=[]
    for block in content.split("\n\n"):
        lines=block.splitlines()
        if len(lines)<2:
            return None
        name=next((k for k in MAPS if k in lines[0].casefold()),None)
        if not name:
            return None
        label,color,emoji=MAPS[name]
        fields=[]
        for line in lines[2:]:
            if " : " in line:
                key,value=line.split(" : ",1)
                fields.append({"name":safe(key,120),"value":safe(value),"inline":False})
            elif fields:
                fields[-1]["value"]+="\n"+safe(line)
            elif line:
                fields.append({"name":"Détails","value":safe(line),"inline":False})
        embeds.append({"author":{"name":emoji+" "+label},"title":safe(lines[1],200),
          "color":color,"fields":fields,"footer":{"text":MARKER},"timestamp":message.get("timestamp")})
    return {"content":"","embeds":embeds,"allowed_mentions":{"parse":[]}} if embeds else None

def legacy_bot_payload(message):
    """Recognize only the bot's own old command embeds, not other notices."""
    out=[]
    for e in message.get("embeds", []):
        if not re.search(r"commande\s+administrateur",str(e.get("title","")),re.I):
            return None
        fields={str(f.get("name","")).casefold():str(f.get("value","")) for f in e.get("fields",[])}
        name=normalize_map(fields.get("carte",""))
        detail=fields.get("événement") or fields.get("evenement")
        if not name or not detail:
            return None
        label,color,emoji=MAPS[name]
        title="Commande administrative"
        values=[]
        if re.match(r"GiveCreativeMode\b",detail,re.I):
            title="Mode créatif"
            target=re.search(r"PlayerName:\s*(.*?)(?:,\s*ARKID:|\))",detail,re.I)
            if target:
                values.append({"name":"Joueur ciblé","value":safe(target[1]),"inline":False})
        if SECRET_COMMAND.search(detail):
            detail="Commande sensible (arguments masqués)"
        values.append({"name":"Événement","value":safe(detail),"inline":False})
        out.append({"author":{"name":emoji+" "+label},"title":title,"fields":values,
                    "color":color,"footer":{"text":MARKER},
                    "timestamp":e.get("timestamp") or message.get("timestamp")})
    return {"content":"","embeds":out,"allowed_mentions":{"parse":[]}} if out else None

def graphic_payload(payload):
    """Keep the original searchable content under a spoiler; attach full-color cards.
    If details are too long, keep all native fields visible instead of dropping them.
    """
    files=[]
    attachments=[]
    images=[]
    text_parts=[]
    source=payload.get("embeds") or []
    sanitized=[]
    for i, original in enumerate(source):
        # Do not publish raw secrets, including data in already-formatted embeds.
        e=json.loads(json.dumps(original))
        e["title"]=redact(e.get("title","Action administrative"))
        if e.get("description"):
            e["description"]=redact(e["description"])
        for f in e.get("fields",[]):
            f["name"]=redact(f.get("name",""))
            f["value"]=redact(f.get("value",""))
        sanitized.append(e)
        key=admin_card.map_key(e)
        if not key:
            return None
        raw=admin_card.render(e)
        filename=f"{CARD_PREFIX}{key}-{i}.png"
        text=[e.get("author",{}).get("name",""),e["title"]]
        text.extend(f'{f["name"]} : {f["value"]}' for f in e.get("fields",[]))
        if e.get("description"):
            text.append(e["description"])
        if e.get("timestamp"):
            text.append(admin_card.local_time(e["timestamp"]))
        detail="\n".join(text).replace("||","¦¦")
        text_parts.append(detail)
        files.append((filename,raw))
        attachments.append({"id":i,"filename":filename,"description":admin_card.plain(detail)[:1000]})
        images.append({"color":e.get("color",0),"image":{"url":"attachment://"+filename},
                       "footer":{"text":MARKER}})
    alt="\n\n".join(text_parts)
    prefix="📋 **Détails en texte** (toucher pour afficher)\n"
    if len(alt)+len(prefix)+4 <= 1950:
        content=prefix+"||"+alt+"||"
    else:
        content=""
        # Preserve *every* existing field for unusually long batch entries.
        images=[]
        for i,e in enumerate(sanitized):
            copy={key:e[key] for key in ("author","title","color","description","fields","footer","timestamp") if key in e}
            copy["image"]={"url":"attachment://"+files[i][0]}
            images.append(copy)
    return ({"content":content,"embeds":images,"attachments":attachments,
             "allowed_mentions":{"parse":[]}},files)

def verify(bot_token):
    channel = request("/channels/" + CHANNEL, bot_token)
    if str(channel.get("guild_id")) != GUILD:
        raise RuntimeError("admin channel guild mismatch")
    webhook = request("/webhooks/" + WEBHOOK, bot_token)
    if (str(webhook.get("guild_id")) != GUILD or str(webhook.get("channel_id")) != CHANNEL
            or webhook.get("type") != 1):
        raise RuntimeError("admin webhook identity mismatch")
    token = webhook.get("token")
    if not isinstance(token, str) or not re.fullmatch(r"[A-Za-z0-9._-]{20,200}", token):
        raise RuntimeError("webhook edit token unavailable")
    return token

def process_page(messages, webhook_token, seen, bot_token, bot_id):
    edited = 0
    for message in messages:
        mid = str(message.get("id", ""))
        is_webhook = str(message.get("webhook_id")) == WEBHOOK
        is_bot = not message.get("webhook_id") and str(message.get("author",{}).get("id")) == bot_id
        if not mid.isdigit() or not (is_webhook or is_bot) or mid in seen:
            continue
        if themed(message):
            seen[mid] = True
            continue
        if is_webhook:
            path = f"/webhooks/{WEBHOOK}/{webhook_token}/messages/{mid}"
            auth = None
            if not message.get("content") and not message.get("embeds"):
                message = request(path)
        else:
            path = f"/channels/{CHANNEL}/messages/{mid}"
            auth = bot_token
        if themed(message) or message.get("attachments"):
            seen[mid] = True
            continue
        if formatted(message):
            # Old plain embeds are already sanitized and can be themed in place.
            payload = {"content":"","embeds":message.get("embeds",[]),"allowed_mentions":{"parse":[]}}
            if not any(admin_card.map_key(e) for e in payload["embeds"]):
                payload = restore_text_payload(message)
        elif is_webhook and not message.get("embeds"):
            payload = format_message(message.get("content") or "", message.get("timestamp"))
        elif is_bot:
            payload = legacy_bot_payload(message)
        else:
            payload = None
        if payload is None:
            seen[mid] = True
            continue
        try:
            card = graphic_payload(payload)
        except Exception as exc:
            log("card fallback " + type(exc).__name__)
            card = None
        if card is None:
            # Preserve an existing rich message, but sanitize newly received raw logs.
            if not formatted(message) and is_webhook:
                result = request(path, token=auth, payload=payload, method="PATCH")
                if str(result.get("id")) != mid or not formatted(result):
                    raise RuntimeError("admin edit confirmation invalid")
            seen[mid] = True
            continue
        body, files = card
        result = request(path, token=auth, payload=body, method="PATCH", files=files)
        if str(result.get("id")) != mid or not themed(result):
            # Some Discord PATCH responses do not include freshly processed
            # attachment metadata immediately. Re-fetch the actual message.
            log(f"card receipt id_match={str(result.get('id'))==mid} attachments={len(result.get('attachments',[]))} embeds={len(result.get('embeds',[]))} marker={formatted(result)} integrated_image={rendered_image(result)}")
            time.sleep(1)
            confirmed = request(path, token=auth)
            if str(confirmed.get("id")) != mid or not themed(confirmed):
                log(f"card recheck id_match={str(confirmed.get('id'))==mid} attachments={len(confirmed.get('attachments',[]))} embeds={len(confirmed.get('embeds',[]))} marker={formatted(confirmed)} integrated_image={rendered_image(confirmed)}")
                # Discord may suppress a referenced attachment in its response.
                # Try retaining the image as a normal visible attachment,
                # with the same searchable text and no image reference.
                if str(confirmed.get("id")) == mid and not confirmed.get("attachments"):
                    standalone = dict(body)
                    standalone["embeds"] = [{"color":e.get("color",0),"footer":{"text":MARKER}} for e in body["embeds"]]
                    result = request(path, token=auth, payload=standalone, method="PATCH", files=files)
                    log(f"standalone receipt id_match={str(result.get('id'))==mid} attachments={len(result.get('attachments',[]))} integrated_image={rendered_image(result)}")
                    if str(result.get("id"))==mid and themed(result):
                        edited += 1
                        seen[mid] = True
                        time.sleep(.35)
                        continue
                    # If neither mode works, preserve the complete native card.
                    restored = request(path, token=auth, payload=payload, method="PATCH")
                    log(f"native fallback restored={str(restored.get('id'))==mid and formatted(restored)}")
                    seen[mid] = True
                    continue
                raise RuntimeError("admin card confirmation invalid")
        edited += 1
        seen[mid] = True
        time.sleep(0.35)
    while len(seen) > 1000:
        seen.popitem(last=False)
    return edited

def run():
    bot_token = os.environ.get("DISCORD_TOKEN")
    if not bot_token:
        log("not started: missing Bot token")
        return
    seen = collections.OrderedDict()
    webhook_token = None
    backfill = True
    bot_id = None
    while True:
        try:
            if not webhook_token:
                webhook_token = verify(bot_token)
                bot_id = str(request("/users/@me", bot_token).get("id", ""))
                log("verified admin channel and edit permission")
            page = request(f"/channels/{CHANNEL}/messages?limit=100", bot_token)
            if not isinstance(page, list):
                raise RuntimeError("invalid admin message result")
            n = process_page(page, webhook_token, seen, bot_token, bot_id)
            # Backfill up to 200 recent messages once; never post duplicates.
            if backfill and len(page) == 100:
                earlier = request(f"/channels/{CHANNEL}/messages?limit=100&before={page[-1]['id']}", bot_token)
                n += process_page(earlier, webhook_token, seen, bot_token, bot_id)
            backfill = False
            if n:
                log(f"graphic_cards_edited_in_place={n} channel={CHANNEL}")
        except ApiError as exc:
            log(f"Discord HTTP {exc.status}; retry")
            if exc.status in (401, 403, 404):
                webhook_token = None
            time.sleep(45)
        except Exception as exc:
            # Never log an exception with a webhook credential or message body.
            log("retry " + type(exc).__name__)
            webhook_token = None
            time.sleep(45)
        time.sleep(INTERVAL)
