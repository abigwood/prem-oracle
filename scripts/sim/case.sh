#!/bin/zsh
# One native deep-link case on the iOS Simulator.
#   case.sh push cold|bg NAME 'PO-JSON' 'TITLE'
#   case.sh link cold|bg NAME 'URL'
# Writes $OUT/NAME/{payload.json,test.txt,after.png,ocr.txt,requests.txt}.
# Needs: scripts/sim/server.mjs running; the app installed and allowed to
# notify; the XCUITest runner (Taps) — testTapToken waits on the home screen
# for the banner carrying this run's token and taps it; testTapAt taps a point.
KIND=$1; MODE=$2; NAME=$3; ARG=$4; TITLE=${5:-Prem Oracle}
U=${SIM_UDID:-14EFCD15-CC71-46C3-A760-D87616401EE6}
B=com.abigwood.premoracle
OUT=${SIM_OUT:?}/$NAME; mkdir -p $OUT
R=${TAPS_XCTESTRUN:?}; TOKFILE=${TAPS_TOKEN_FILE:?}; TAPFILE=${TAPS_TAP_FILE:?}
runner() { xcodebuild test-without-building -xctestrun $R -destination "platform=iOS Simulator,id=$U" -only-testing:Taps/Taps/$1 >> $OUT/test.txt 2>&1; }
# Start every case from the SAME place: Sunday Six (AAAAAA) selected, via the
# member link — so an alert that lands on Burtons Premier visibly switched.
xcrun simctl terminate $U $B 2>/dev/null; sleep 1
xcrun simctl openurl $U "https://abigwood.github.io/prem-oracle/?league=AAAAAA"; sleep 10
before=$(curl -s http://127.0.0.1:8787/__log | python3 -c "import json,sys; print(len(json.load(sys.stdin)))")
if [ $MODE = cold ]; then
  xcrun simctl terminate $U $B 2>/dev/null; sleep 2            # fully closed
else
  # Running, and somewhere ELSE: the Rules tab. Then home (suspended, not killed).
  echo "0.865 0.955" > $TAPFILE; runner testTapAt; sleep 2
fi
if [ $KIND = push ]; then
  TOK="tok$RANDOM$RANDOM"; echo $TOK > $TOKFILE
  cat > $OUT/payload.json <<J
{"Simulator Target Bundle":"$B","aps":{"alert":{"title":"$TITLE","body":"Prem Oracle test $TOK"},"sound":"default"},"po":$ARG}
J
  ( runner testTapToken ) &
  sleep 22; xcrun simctl push $U $B $OUT/payload.json >> $OUT/test.txt 2>&1
  wait
else
  if [ $MODE = bg ]; then runner testHome; fi
  xcrun simctl openurl $U "$ARG" >> $OUT/test.txt 2>&1
  sleep 12
fi
sleep 6
xcrun simctl io $U screenshot $OUT/after.png >/dev/null 2>&1
swift ${0:A:h}/ocr.swift $OUT/after.png > $OUT/ocr.txt 2>&1
curl -s http://127.0.0.1:8787/__log | python3 -c "import json,sys; [print(e['method'], e['path']) for e in json.load(sys.stdin)[$before:]]" > $OUT/requests.txt
xcrun simctl spawn $U launchctl list 2>/dev/null | grep -q "UIKitApplication:$B" && echo running > $OUT/state.txt || echo not-running > $OUT/state.txt
grep -E "Test Case.*(passed|failed)|BANNER" $OUT/test.txt | tail -2
head -6 $OUT/ocr.txt
