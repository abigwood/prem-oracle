#!/bin/zsh
# Every alert type and the invite link, from a terminated and a backgrounded
# app, on the iOS Simulator. Payloads are the worker's own shapes (v1.10).
D=${0:A:h}
# v1.10 F: refuse to run on an install iOS hasn't authorized — otherwise every
# closed-app push silently shows no banner (it happened once: see the F report).
python3 $D/authorized.py ${SIM_UDID:-14EFCD15-CC71-46C3-A760-D87616401EE6} || { echo "ABORT: notifications not authorized for this install — run testAllow"; exit 2; }
SC=$(curl -s http://127.0.0.1:8787/__scenario)
F1=$(echo $SC | python3 -c "import json,sys; print(json.load(sys.stdin)['md23'][0][0])")
F2=$(echo $SC | python3 -c "import json,sys; print(json.load(sys.stdin)['md23'][1][0])")
T23=$(echo $SC | python3 -c "import json,sys,datetime; print(int(datetime.datetime.fromisoformat(json.load(sys.stdin)['md23'][0][1].replace('Z','+00:00')).timestamp()*1000))")
T22=$(echo $SC | python3 -c "import json,sys,datetime; print(int(datetime.datetime.fromisoformat(json.load(sys.stdin)['md22'][0][1].replace('Z','+00:00')).timestamp()*1000))")
D22=$(echo $SC | python3 -c "import json,sys,datetime,zoneinfo; t=datetime.datetime.fromisoformat(json.load(sys.stdin)['md22'][0][1].replace('Z','+00:00')); print(t.astimezone(zoneinfo.ZoneInfo('Europe/London')).date())")
for MODE in cold bg; do
  $D/case.sh push $MODE games-in-$MODE '{"v":1,"l":"BBBBBB"}' "Your league"
  $D/case.sh push $MODE lock1-$MODE "{\"v\":2,\"k\":\"lock\",\"t\":$T23,\"r\":\"match\",\"f\":\"$F1\",\"l\":\"BBBBBB\",\"m\":[{\"f\":\"$F1\",\"h\":\"CHE\",\"a\":\"LEE\"}]}" "Locks in 1 hour"
  $D/case.sh push $MODE lock2-$MODE "{\"v\":2,\"k\":\"lock\",\"t\":$T23,\"r\":\"mypicks\",\"l\":\"BBBBBB\",\"m\":[{\"f\":\"$F1\"},{\"f\":\"$F2\"}]}" "2 games lock in 1 hour"
  $D/case.sh push $MODE reveal-$MODE "{\"v\":2,\"k\":\"reveal\",\"t\":$T22}" "1 match kicked off"
  $D/case.sh push $MODE results-$MODE "{\"v\":2,\"k\":\"results\",\"d\":\"$D22\"}" "Results are in"
  $D/case.sh push $MODE round-$MODE '{"v":2,"k":"round","r":"round-complete","s":"r2027-02-05-we","places":[{"l":"BBBBBB","place":1,"of":2,"pts":5}]}' "Round complete"
  $D/case.sh push $MODE admin-$MODE '{"v":1,"l":"BBBBBB","r":"picker","p":"24"}' "Your league"
  $D/case.sh push $MODE succession-$MODE '{"v":1,"l":"BBBBBB","r":"league"}' "Your league"
  $D/case.sh link $MODE invite-new-$MODE "https://abigwood.github.io/prem-oracle/?league=CCCCCC"
  $D/case.sh link $MODE invite-member-$MODE "https://abigwood.github.io/prem-oracle/?league=BBBBBB"
done
