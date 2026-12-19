# Reads the games installed on your iPhone into data/phone.json.
#
# 1. Plug the iPhone into this PC with a USB cable and unlock it.
# 2. Open the "Apple Devices" app once and tap Trust on the phone if asked.
# 3. python scripts/sync-phone.py [country]      (country defaults to au)
#
# Needs: pip install pymobiledevice3
import asyncio
import json
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
COUNTRY = (sys.argv[1] if len(sys.argv) > 1 else "au").lower()

# Game-related apps the App Store files under something other than Games.
EXTRA = {
    "com.valvesoftware.SteamLink17",
    "com.libretro.dist.RetroArch",
    "org.ppsspp.ppsspp-free",
    "com.moonlight-stream.Moonlight",
    "com.nvidia.geforcenow",
}
# Sign-in callback schemes that SDKs add to every app; a game's own link is better.
SDK_PREFIXES = ("fb", "com.googleusercontent", "twitterkit", "line3rdp", "vk", "wx", "tencent", "qq",
                "db-", "amzn", "msauth", "kakao", "pin", "gcm", "google", "com.facebook", "weixin")


def pick_scheme(info):
    schemes = []
    for url_type in info.get("CFBundleURLTypes") or []:
        schemes += [s for s in url_type.get("CFBundleURLSchemes") or [] if isinstance(s, str) and s]
    if not schemes:
        return None
    own = [s for s in schemes if not s.lower().startswith(SDK_PREFIXES)]
    best = min(own or schemes, key=len)
    return best + "://"


def lookup(bundle_ids):
    found = {}
    for i in range(0, len(bundle_ids), 50):
        chunk = ",".join(bundle_ids[i:i + 50])
        url = f"https://itunes.apple.com/lookup?bundleId={urllib.parse.quote(chunk)}&country={COUNTRY}&limit=200"
        with urllib.request.urlopen(url, timeout=30) as res:
            for item in json.load(res).get("results", []):
                if item.get("bundleId"):
                    found[item["bundleId"]] = item
    return found


async def read_apps():
    from pymobiledevice3 import usbmux
    from pymobiledevice3.lockdown import create_using_usbmux
    from pymobiledevice3.services.installation_proxy import InstallationProxyService

    try:
        devices = await usbmux.list_devices()
    except Exception as err:
        sys.exit(f"Could not talk to Apple's device service ({err}).\nOpen the Apple Devices app, then try again.")
    if not devices:
        sys.exit("No iPhone found. Plug it in with a cable, unlock it, open the Apple Devices app and tap Trust.")
    lockdown = await create_using_usbmux(serial=devices[0].serial)
    name = lockdown.all_values.get("DeviceName", "iPhone")
    apps = await InstallationProxyService(lockdown=lockdown).get_apps(application_type="User")
    return name, apps


def main():
    try:
        import pymobiledevice3  # noqa: F401
    except ImportError:
        sys.exit("Missing dependency. Run: python -m pip install --user pymobiledevice3")

    device, apps = asyncio.run(read_apps())
    print(f"{device}: {len(apps)} apps installed")
    store = lookup(sorted(apps))

    games = []
    for bundle_id, info in apps.items():
        item = store.get(bundle_id)
        if not item:
            continue
        if "Games" not in (item.get("genres") or []) and bundle_id not in EXTRA:
            continue
        title = info.get("CFBundleDisplayName") or info.get("CFBundleName") or item["trackName"]
        games.append({
            "id": f"phone:{item['trackId']}",
            "trackId": item["trackId"],
            "bundleId": bundle_id,
            "title": " ".join(str(title).split()),
            "art": item.get("artworkUrl512") or item.get("artworkUrl100"),
            "shape": "square",
            "genre": next((g for g in item.get("genres") or [] if g != "Games"), item.get("primaryGenreName")),
            "dev": item.get("artistName"),
            "scheme": pick_scheme(info),
        })

    games.sort(key=lambda g: g["title"].lower())
    out = ROOT / "data" / "phone.json"
    out.write_text(json.dumps({
        "syncedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "device": device,
        "games": games,
    }, ensure_ascii=False), encoding="utf-8")
    linked = sum(1 for g in games if g["scheme"])
    print(f"Wrote {len(games)} games to data/phone.json ({linked} with a one-press launch link)")


if __name__ == "__main__":
    main()
