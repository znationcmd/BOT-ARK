import os, json, urllib.request, ftplib, tempfile, pathlib, time, subprocess, sys
MAPS = ("Astraeos","Ragnarok","Dragontopia")
IDS = (20298043,20289553,20289430)
def api(i):
    req=urllib.request.Request(f"https://api.nitrado.net/services/{i}/gameservers",headers={"Authorization":"Bearer "+os.environ["NITRADO_TOKEN"]})
    with urllib.request.urlopen(req,timeout=30) as r:
        return json.load(r)["data"]["gameserver"]
def probe(i):
    gs=api(i)
    logs=gs.get("game_specific",{}).get("log_files",[])
    for m in MAPS:
        if m.lower() not in str(gs.get("settings",{}).get("config",{}).get("map","")).lower() and m.lower() not in str(gs.get("game_specific",{}).get("map","")).lower(): continue
        f=gs["credentials"]["ftp"]
        with ftplib.FTP() as ftp:
            ftp.connect(f["hostname"],int(f.get("port") or 21),timeout=60)
            ftp.login(f["username"],f["password"])
            remote=f"arksa/ShooterGame/Saved/SavedArks/{m}_WP/{m}_WP.ark"
            ftp.voidcmd("TYPE I")
            size=ftp.size(remote)
            stamp=ftp.sendcmd("MDTM "+remote)
            if not 1024<size<500000000: raise ValueError("size")
            with tempfile.TemporaryDirectory() as d:
                local=pathlib.Path(d)/"world.ark"
                with local.open("wb") as out: ftp.retrbinary("RETR "+remote,out.write)
                if local.stat().st_size!=size or ftp.size(remote)!=size or ftp.sendcmd("MDTM "+remote)!=stamp: raise ValueError("changed")
                result=subprocess.run([sys.executable,"/app/build-save-parser.py",str(local)],capture_output=True,timeout=240,check=True)
                rows=json.loads(result.stdout)
                print(f"BUILD probe {m}: objects={rows['objects']} structures={len(rows['structures'])}",flush=True)
        return
    print(f"BUILD probe service {i}: map not matched",flush=True)
for i in IDS:
    try: probe(i)
    except Exception as e: print(f"BUILD probe service {i}: {type(e).__name__}",flush=True)
