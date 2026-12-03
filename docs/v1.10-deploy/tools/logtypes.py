# python3 -I logtypes.py tail.jsonl  -> counts of event kinds, outcomes, error types
import json,sys,collections,re
buf=open(sys.argv[1]).read()
dec=json.JSONDecoder(); i=0; evs=[]
while i<len(buf):
    while i<len(buf) and buf[i].isspace(): i+=1
    if i>=len(buf): break
    try: o,j=dec.raw_decode(buf,i); evs.append(o); i=j
    except ValueError: i=buf.find("\n{",i+1); i=len(buf) if i<0 else i+1
kinds=collections.Counter(); outs=collections.Counter(); errs=collections.Counter(); status=collections.Counter()
norm=lambda s: re.sub(r"[0-9a-f-]{8,}|\d+","#",str(s))[:140]
for e in evs:
    ev=e.get("event") or {}
    k="cron" if "cron" in ev else "queue" if "queue" in ev or "batchSize" in ev else "fetch" if "request" in ev else "other"
    kinds[k]+=1; outs[(k,e.get("outcome"))]+=1
    if k=="fetch" and ev.get("response"): status[(ev["response"].get("status")//100)*100]+=1
    for x in e.get("exceptions",[]): errs["EXC "+norm(x.get("name"))+": "+norm(x.get("message"))]+=1
    for l in e.get("logs",[]):
        if l.get("level") in ("error","warn"): errs[l["level"].upper()+" "+norm(" ".join(map(str,l.get("message",[]))))]+=1
print("events",len(evs),dict(kinds)); print("outcomes",dict(outs)); print("http",dict(status))
for k,v in errs.most_common(): print(f"{v:5} {k}")
