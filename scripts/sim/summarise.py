#!/usr/bin/env python3
"""Reads a matrix run (one folder per case) and prints the evidence table:
what the XCUITest did, whether the app was running, the tab title and league
read off the header by OCR, the screen-specific text found, and the requests
the app made after the tap (which name the league and screen it asked for)."""
import os, re, sys, json

root = sys.argv[1]
TITLES = ("My Picks", "My League", "Results", "Rules")
rows = []
for name in sorted(os.listdir(root), key=lambda n: (n.rsplit("-", 1)[-1], n)):
    d = os.path.join(root, name)
    if not os.path.isdir(d): continue
    read = lambda f: open(os.path.join(d, f)).read() if os.path.exists(os.path.join(d, f)) else ""
    ocr = [(float(l.split("\t")[0]), l.split("\t", 1)[1]) for l in read("ocr.txt").splitlines() if "\t" in l]
    text = " | ".join(t for _, t in ocr)
    title = next((t for y, t in ocr if y < 0.115 and t in TITLES), "")
    league = next((re.sub(r"\s*[v⌄]\s*\d*$", "", t).strip() for y, t in ocr if 0.112 <= y <= 0.145 and t not in ("PO",) and not re.fullmatch(r"\d+", t)), "")
    test = read("test.txt")
    tapped = "banner tapped" if "BANNER" in test and "passed" in test else ("link opened" if "openurl" in name or "invite" in name else ("NO BANNER" if "no banner" in test else ""))
    reqs = read("requests.txt").splitlines()
    asked = sorted({re.sub(r"&uid=[^&]+|uid=[^&]+&?|&appVersion=[^&]+", "", r.split(" ", 1)[1]) for r in reqs if "/state?code=" in r or "/reveal-slot" in r})
    markers = [m for m in ("Join ", "make my picks", "Mates' picks", "kicked off", "results", "Pick fixtures", "Publish", "Your results", "Prediction", "Save") if m.lower() in text.lower()]
    rows.append({"case": name, "tap": tapped, "running": read("state.txt").strip(), "title": title, "league": league, "markers": markers, "asked": asked[:6], "text": text[:400]})
json.dump(rows, sys.stdout, indent=1, ensure_ascii=False)
