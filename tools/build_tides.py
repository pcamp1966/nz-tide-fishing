import re,json,subprocess,urllib.parse,unicodedata,os,csv,io
os_ready = __import__("os").makedirs("raw", exist_ok=True)
from concurrent.futures import ThreadPoolExecutor
B="https://static.charts.linz.govt.nz/tide-tables/"
M="""Akaroa|Anakakata Bay|Anawhata|Auckland|Ben Gunn Wharf|Bluff|Castlepoint|Charleston|Dargaville|Deep Cove|Dog Island|Dunedin|Elaine Bay|Elie Bay|Flour Cask Bay|Fresh Water Basin|Gisborne|Green Island|Halfmoon Bay / Oban|Havelock|Helensville|Huruhi Harbour|Jackson Bay|Kaikōura|Kaiteriteri|Kaituna River Entrance|Kawhia|Korotiti Bay|Leigh|Long Island|Lottin Point / Wakatiri|Lyttelton|Man o'War Bay|Mana Marina|Manu Bay|Māpua|Marsden Point|Mātiatia Bay|Motuara Island|Moturiki Island|Napier|Nelson|New Brighton Pier|North Cape / Otou|Oamaru|Ōkukari Bay|Omaha Bridge|Ōmokoroa|Onehunga|Opononi|Ōpōtiki Wharf|Opua|Paratutae Island|Picton|Port Chalmers|Port Ōhope Wharf|Port Taranaki|Pouto Point|Raglan|Rangatira Point|Rangitaiki River Entrance|Richmond Bay|Riverton / Aparima|Spit Wharf|Sumner Head|Tāmaki River|Tarakohe|Tauranga|Te Weka Bay|Thames|Timaru|Town Basin|Waihopai River Entrance|Weiti River Entrance|Welcombe Bay|Wellington|Westport|Whakatāne|Whanganui River Entrance|Whangārei|Whangaroa|Whitianga|Wilson Bay""".split("|")
S="port-taranaki marsden-point napier westport bluff timaru nelson auckland tauranga wellington picton onehunga lyttelton gisborne".split()
strip=lambda s:"".join(c for c in unicodedata.normalize("NFD",s) if not unicodedata.combining(c))
slug=lambda s:re.sub(r"[^a-z0-9]+","-",strip(s).lower()).strip("-")
def get(u,f):
    if os.path.exists(f) and os.path.getsize(f)>500: return True
    subprocess.run(["curl","-sS","-f","-m","40","-o",f,u],capture_output=True); return os.path.exists(f) and os.path.getsize(f)>500
def major(n):
    vs=[]
    for v in(n,strip(n),n.replace(" / ","-"),n.replace(" / "," "),n.replace(" / ","_"),n.replace(" / "," - "),n.replace(" / "," _ "),n.replace(" / ","  "),n.split(" / ")[-1],n.split(" / ")[0],n.replace("'","’"),n.replace("'",""),n.replace(" ","-"),n.replace("'","-"),n.replace("o'","O'"),n.replace("o'","-o-").replace(" -","-")):
        if v not in vs: vs.append(v)
    ok={}
    for y in(2026,2027,2028):
        f=f"raw/{slug(n)}_{y}.csv"
        for v in vs:
            if get(B+"maj-ports/csv/"+urllib.parse.quote(f"{v} {y}.csv"),f): ok[y]=f;break
    return n,ok
with ThreadPoolExecutor(8) as ex:
    R=list(ex.map(major,M)); list(ex.map(lambda s:get(B+f"sec-ports/{s}.pdf",f"raw/sec_{s}.pdf"),S))
ports=[];fail=[]
for n,ok in R:
    if len(ok)<3: fail.append((n,sorted(ok)))
    if 2027 not in ok: continue
    out={}
    for y,f in ok.items():
        L=open(f,encoding="utf-8-sig").read().splitlines()
        m=re.search(r"(\d+)°\s*([\d.]+).?S,\s*(\d+)°\s*([\d.]+).?([EW])",L[0])
        lat,lon=-(int(m[1])+float(m[2])/60),int(m[3])+float(m[4])/60
        if m[5]=="W": lon=-lon
        for r in csv.reader(L[3:]):
            if len(r)<6 or (y==2026 and int(r[2])<12): continue
            t=[[r[i],float(r[i+1])] for i in range(4,len(r)-1,2) if r[i].strip()]
            out[f"{r[3]}-{int(r[2]):02d}-{int(r[0]):02d}"]=t
    ports.append(dict(id=slug(n),name=n,lat=round(lat,4),lon=round(lon,4)))
    json.dump(out,open(f"./data/tides/{slug(n)}.json","w"),separators=(",",":"))
ids={p["id"] for p in ports}
mins=lambda s:(-1 if s[0]=="-" else 1)*(int(s[-4:-2])*60+int(s[-2:]))
bad=[];sec={};val=[]
for s in S:
    txt=subprocess.run(["pdftotext","-layout",f"raw/sec_{s}.pdf","-"],capture_output=True,text=True).stdout
    refmsl=ref=None
    for l in txt.splitlines():
        m=re.match(r"\s*(\d{4}[a-z]*)\s+(.+?)\s{2,}(\d\d)\s+(\d\d)\s+(\d{3})\s+(\d\d)\s+(.*)$",l)
        if not m: continue
        rest=m[7]
        if "hhmm" in rest:
            v=re.findall(r"\d\.\d+",rest); refmsl=float(v[-1]) if v else refmsl; ref=slug(m[2].replace("continued","")); continue
        t=re.match(r"([+-]?\d{4})\s+(?:-|[+-]?\s?\d{4} t?o [+-]?\s?\d{4})\s+([+-]?\d{4})\s+(?:-|[+-]?\s?\d{4} t?o [+-]?\s?\d{4})\s+(.*)$",rest)
        if not t: bad.append((s,l.strip()[:150])); continue
        h=re.findall(r"\d+\.\d+",t[3]); full=len(h)>=6
        n=m[2].strip(); i=slug(n)
        if i in ids:
            if i!=ref: val.append((i,ref,mins(t[1]),mins(t[2]),h,refmsl))
            continue
        sec[i]=dict(id=i,name=n,lat=round(-(int(m[3])+int(m[4])/60),4),lon=round(int(m[5])+int(m[6])/60,4),ref=ref,hw=mins(t[1]),lw=mins(t[2]),**({"ratio":float(h[5]),"msl":float(h[4]),"refMsl":refmsl} if full else {}),**({"approx":1} if "*" in t[3] else {}))
ports+=sec.values()
ports.append(dict(id="takahoa-bay",name="Takahoa Bay (estimate)",lat=-36.18,lon=174.38,ref="pouto-point",hw=43,lw=30,ratio=1.23,msl=2.1,refMsl=1.9,approx=1))
json.dump(ports,open("./data/ports.json","w"),ensure_ascii=False,separators=(",",":"))
print(len(ports),"ports",len(sec),"secondary; incomplete:",fail); print("unparsed",len(bad)); [print(b) for b in bad[:25]]
print([p for p in ports if p["id"] in("mangawhai-heads","whakapirau","auckland","tinopai")])

from datetime import datetime as D
import statistics as st
def ev(i,k):
    d=json.load(open(f"./data/tides/{i}.json")); o=[(D.fromisoformat(a+"T"+t),h) for a,l in d.items() if a[:4]=="2027" for t,h in l]
    return [o[j][0] for j in range(1,len(o)-1) if (o[j][1]>o[j-1][1])==(k=="hw")]
from datetime import timedelta as T
w=[]
for i,ref,hw,lw,h,rm in val:
    for k,off in(("hw",hw),("lw",lw)):
        a,b=ev(i,k),ev(ref,k); e=[]
        j=0
        for x in b:
            y=x+T(minutes=off); n=min(a[max(0,j-3):j+4],key=lambda z:abs(z-y),default=None); j+=1
            if n and abs(n-y)<T(hours=4): e.append((n-y).total_seconds()/60)
        w.append((round(abs(st.median(e)),1),i,ref,k,round(max(map(abs,e)))))
w.sort(reverse=True); print("checked",len(w),"median abs err: top",w[:8],"median",st.median(x[0] for x in w))
from collections import Counter; print(Counter(p.get("ref") for p in ports))
