#!/usr/bin/env python3
"""v1.10 F: is the app authorized for notifications, as iOS itself records it?
Reads the Simulator's BulletinBoard section info (the store SpringBoard uses).
Exit 0 and print 'authorized' only when authorizationStatus == 2 (Authorized)."""
import plistlib, sys, os
udid, bundle = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "com.abigwood.premoracle"
path = os.path.expanduser(f"~/Library/Developer/CoreSimulator/Devices/{udid}/data/Library/BulletinBoard/VersionedSectionInfo.plist")
try:
    raw = plistlib.load(open(path, "rb"))["sectionInfo"][bundle]
except (OSError, KeyError):
    print("no record"); sys.exit(1)
objs = plistlib.loads(raw)["$objects"]
status = next((o["authorizationStatus"] for o in objs if isinstance(o, dict) and "authorizationStatus" in o), None)
names = {0: "not determined", 1: "denied", 2: "authorized", 3: "provisional", 4: "ephemeral"}
print(names.get(status, f"unknown {status}"))
sys.exit(0 if status == 2 else 1)
