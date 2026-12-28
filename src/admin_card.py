"""Generate legible branded administrative log cards from sanitized embeds."""
from datetime import datetime
from functools import lru_cache
from io import BytesIO
from pathlib import Path
import re
from zoneinfo import ZoneInfo
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parent
WIDTH = 880
PAD = 42
PALETTES = {
    "astraeos": ((25, 12, 49), (65, 27, 105), "#C8A1FF", "#F5E9FF", "#30164F", "OMEGA"),
    "ragnarok": ((43, 16, 11), (102, 42, 19), "#FFB36C", "#FFF0DE", "#512314", "PRIMAL CHAOS"),
    "dragontopia": ((8, 39, 43), (16, 75, 76), "#67E7D5", "#DAFFF7", "#103D3F", "SHINY / RUNIC"),
}
FONT_DIR = Path("/usr/share/fonts/truetype/dejavu")

@lru_cache(maxsize=32)
def font(size, bold=False):
    return ImageFont.truetype(str(FONT_DIR / ("DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf")), size)

@lru_cache(maxsize=2)
def logo(name):
    source = Image.open(ROOT / f"admin-{name}-logo.webp").convert("RGB")
    return ImageOps.fit(source, (132,132), method=Image.Resampling.LANCZOS)

def plain(text):
    return re.sub(r"\\([*_~`|\\])", r"\1", str(text or "")).strip()

def readable_title(text):
    text = plain(text)
    return re.sub(r"^[^\w]+", "", text, flags=re.UNICODE) or "Action administrative"

def map_key(embed):
    a = str(embed.get("author", {}).get("name", "")).casefold()
    return next((k for k in PALETTES if k in a), None)

def wrap(draw, text, fnt, width):
    result = []
    for para in str(text).split("\n"):
        line = ""
        for word in para.split():
            test = (line + " " + word).strip()
            if draw.textlength(test, font=fnt) <= width:
                line = test
                continue
            if line:
                result.append(line)
                line = ""
            # Long class names or IDs are broken without dropping characters.
            part = ""
            for char in word:
                if part and draw.textlength(part + char, font=fnt) > width:
                    result.append(part)
                    part = ""
                part += char
            line = part
        result.append(line)
    return result or ["—"]

def local_time(value):
    if not value:
        return ""
    try:
        dt = datetime.fromisoformat(value.replace("Z","+00:00")).astimezone(ZoneInfo("Europe/Paris"))
        return dt.strftime("%d/%m/%Y  •  %H:%M")
    except (ValueError,TypeError):
        return ""

def render(embed):
    key = map_key(embed)
    if not key:
        raise ValueError("unrecognized map")
    dark, bright, accent, white, panel, mod = PALETTES[key]
    # Pre-layout all text to prevent clipping on long commands.
    measure = ImageDraw.Draw(Image.new("RGB",(WIDTH,100)))
    area = WIDTH - 2*PAD
    title = wrap(measure,readable_title(embed.get("title")),font(42,True),area)
    groups = []
    fields = embed.get("fields") or []
    i = 0
    while i < len(fields):
        group = [fields[i]]
        if fields[i].get("inline") and i+1 < len(fields) and fields[i+1].get("inline"):
            group.append(fields[i+1])
        i += len(group)
        cols = len(group)
        cell = (area - 22*(cols-1)) // cols
        cells = []
        heights = []
        for field in group:
            labs = wrap(measure,plain(field.get("name")),font(25,True),cell)
            vals = wrap(measure,plain(field.get("value")),font(36),cell)
            h = len(labs)*34 + 9 + len(vals)*46 + 18
            cells.append((labs,vals))
            heights.append(h)
        groups.append((cell,cells,max(heights)))
    desc = plain(embed.get("description"))
    details = wrap(measure,desc,font(32),area) if desc else []
    content_h = 58*len(title)+20 + sum(g[2]+10 for g in groups) + (len(details)*43 + 22 if details else 0)
    height = 220 + content_h + 78
    if height > 3600:
        raise ValueError("card too long")
    im = Image.new("RGB",(WIDTH,height))
    d = ImageDraw.Draw(im)
    for y in range(height):
        t = y/max(1,height-1)
        # Glow behind the header; make the body consistently dark and legible.
        mix = (0.65*(1-t) + .13)
        c = tuple(round(dark[j]*(1-mix)+bright[j]*mix) for j in range(3))
        d.line((0,y,WIDTH,y),fill=c)
    d.rounded_rectangle((7,7,WIDTH-8,height-8),radius=30,outline=accent,width=3)
    d.rectangle((15,40,22,height-40),fill=accent)
    # Subtle angled details are kept outside the reading area.
    d.line((WIDTH-110,13,WIDTH-13,110),fill=accent,width=2)
    for n,x in (("server",PAD),("bot",WIDTH-PAD-132)):
        d.rounded_rectangle((x-3,35,x+135,173),radius=18,fill="#090B12",outline=accent,width=2)
        mark = Image.new("L",(132,132),0)
        ImageDraw.Draw(mark).rounded_rectangle((0,0,131,131),radius=15,fill=255)
        im.paste(logo(n),(x,38),mark)
    center=WIDTH//2
    d.text((center,49),"CMD EXTINCTION",font=font(23,True),fill=accent,anchor="mt")
    d.text((center,87),key.upper(),font=font(44,True),fill="#FFFFFF",anchor="mt")
    d.text((center,147),mod,font=font(27,True),fill=white,anchor="mt")
    d.line((PAD,195,WIDTH-PAD,195),fill=accent,width=2)
    y=220
    for line in title:
        d.text((PAD,y),line,font=font(42,True),fill="#FFFFFF")
        y+=58
    y+=18
    for cell,cells,h in groups:
        for index,(labs,vals) in enumerate(cells):
            x=PAD+index*(cell+22)
            yy=y
            for line in labs:
                d.text((x,yy),line.upper(),font=font(25,True),fill=accent); yy+=34
            yy+=9
            for line in vals:
                d.text((x,yy),line,font=font(36),fill=white); yy+=46
        y+=h+10
    for line in details:
        d.text((PAD,y),line,font=font(32),fill=white); y+=43
    d.line((PAD,height-72,WIDTH-PAD,height-72),fill=accent,width=1)
    d.text((PAD,height-47),"BOT ARK  •  LOG ADMIN",font=font(21,True),fill=accent)
    ts=local_time(embed.get("timestamp"))
    if ts:
        d.text((WIDTH-PAD,height-47),ts,font=font(20),fill=white,anchor="ra")
    b=BytesIO(); im.save(b,format="PNG",optimize=True)
    data=b.getvalue()
    if len(data)>4_000_000:
        raise ValueError("card exceeds size")
    return data
