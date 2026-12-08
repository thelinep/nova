import json,re,datetime
from curated import DATES,COORDS,DROP
LIPI=set(["Beng","Bhks","Brah","Diak","Dogr","Gran","Gujr","Guru","Kawi","Knda","Kthi","Mlym","Modi","Nand","Newa","Orya","Shrd","Sidd","Sind","Takr","Telu","Tirh","Tutg","Deva","Khar","Taml","Sinh","Tibt","x-tbrh","x-gupt","x-kush"])
uni=set()
for l in open('Scripts.txt'):
    l=l.split('#')[0].strip()
    if ';' in l: uni.add(l.split(';')[1].strip())
iso={}
for l in open('iso15924.txt',encoding='utf-8-sig'):
    if l.startswith('#') or not l.strip(): continue
    p=l.strip().split(';'); iso[p[0]]=p[4]
q1=json.load(open('q1.json'))['results']['bindings']
ALIAS={'Hant':'Hani','Hans':'Hani','Jpan':'Hani','Hanb':'Hani','Latf':'Latn','Latg':'Latn','Syre':'Syrc','Syrj':'Syrc','Syrn':'Syrc','Cyrs':'Cyrl','Kore':'Hang','Hrkt':'Hira','Jamo':'Hang','Hntl':'Hani'}
wd={};qcode={}
for x in q1:
    c=ALIAS.get(x['code']['value'],x['code']['value']); q=x['s']['value'].split('/')[-1]
    qcode[q]=c; d=wd.setdefault(c,dict(q=set(),years=set()))
    d['q'].add(q)
    for k in ('inception','start'):
        if k in x:
            m=re.match(r'(-?\d+)',x[k]['value']); d['years'].add(int(m.group(1)))
EXTRA={'Q1073942':'Psin','Q1113155':'x-iber','Q1113698':'x-iber','Q111605609':'x-voyn','Q112887344':'Aran','Q1147857':'Hani','Q116451':'x-jawi','Q118780073':'Bali','Q11932':'Armn','Q11981875':'Runr','Q1271335':'Arab','Q133800':'Aran','Q135873371':'Kawi','Q150':'Latn','Q1510113':'Palm','Q15104320':'x-pall','Q1510712':'Arab','Q1519562':'Arab','Q15214915':'Hang','Q161428':'Geok','Q1860':'Latn','Q1937113':'Runr','Q19745515':'Sund','Q2493875':'x-phai','Q25704993':'Cyrl','Q260780':'Arab','Q2673515':'Latn','Q278446':'Latn','Q2866751':'Geok','Q29647':'Arab','Q30894934':'Latn','Q3138753':'Egyp','Q32063':'Phlv','Q33247835':'Latn','Q33247994':'Latn','Q33259746':'Latn','Q33262074':'Grek','Q3611036':'Grek','Q397':'Latn','Q4120479':'Arab','Q41670':'Latn','Q4338006':'Ital','Q440608':'x-pheb','Q472586':'Narb','Q49341':'Kawi','Q570411':'Cyrl','Q69523795':'Latn','Q744068':'Aran','Q7476695':'Hani','Q756802':'Beng','Q784235':'Latn','Q785729':'Latn','Q82772':'Hani','Q829464':'Cyrl','Q83942':'x-jawi','Q862803':'x-many','Q875344':'x-nom','Q894350':'Cyrl','Q9129':'Grek'}
qcode.update(EXTRA)
twd=json.load(open('titles_wd.json'))
ALT=json.load(open('alt.json'))
PLACE=re.compile(r'city|district|state|country|province|region|county|settlement|mountain|island|village|town|prefecture|municipal|lake|atoll|şəhər|commune|capital|park|range|ethnic|dynasty|paleocontinent|subprefecture|territorial',re.I)
OBJ=re.compile(r'inscription|manuscript|stele|tablet|papyr|codex|gospel|artefact|artifact|find|seal|sword|palette|obelisk|runestone|plate|pillar|scroll|letters|text|work|literature|periodical|axe|cup|ring|comb|calendar|code of law|missal|sarcophagus|collection|library|archive',re.I)
scripts=[];places={};
def pid(t): return re.sub(r'[^a-z0-9]+','-',t.lower()).strip('-')[:60]
for l in open('scripts.tsv'):
    if l.startswith('#') or not l.strip(): continue
    p=l.rstrip('\n').split('\t')+['']
    code,name,fam,par,fr,to,st,reg,att=p[:9]
    d=wd.get(code,dict(q=set(),years=set()))
    s=dict(code=code,name=name,family=fam,parent=None if par=='-' else par,from_=int(fr),to=None if to=='-' else int(to),status=st,region=reg,
           unicode=bool(iso.get(code) and iso[code] in uni),iso15924=code if not code.startswith('x-') else None,lipiOS=code in LIPI,
           wikidata=sorted(d['q']),wikidataYears=sorted(d['years']),attest=[])
    for t in [a.strip() for a in att.split(';') if a.strip()]:
        if t in DROP: continue
        w=twd.get(t); i=pid(t)
        if i not in places:
            lat=lon=None; src=None; note=''
            if t in COORDS: lat,lon,note=COORDS[t]; src='editorial'
            elif w and w.get('coord'):
                m=re.match(r'Point\(([-\d.]+) ([-\d.]+)\)',w['coord']); lon,lat=float(m.group(1)),float(m.group(2)); src='wikidata'; note=w.get('via','')
            if lat is None: print('NO COORD',t); continue
            types=w['types'] if w else []
            isobj=bool(types and any(OBJ.search(x) for x in types)) or (t in DATES and not (types and all(PLACE.search(x) for x in types)))
            kind='object' if isobj else ('site' if any('archaeological' in x or 'ancient city' in x or 'temple' in x.lower() or 'monaster' in x.lower() for x in types) else 'place')
            yr=DATES.get(t)
            alt=ALT.get(t);nm=(w['label'] if w and not re.match(r'^Q\d+$',w['label']) and not any('disambiguation' in x for x in w['types']) and src=='wikidata' else (alt or t))
            places[i]=dict(id=i,name=nm,title=t,kind=kind,year=yr,yearSrc='editorial' if yr is not None else None,lat=round(lat,4),lon=round(lon,4),
                           coordSrc=src,coordNote=note,wikidata=w['q'] if w and not any('disambiguation' in x for x in w['types']) else None,scripts=[])
        if code not in places[i]['scripts']: places[i]['scripts'].append(code)
        s['attest'].append(i)
    s['from']=s.pop('from_')
    scripts.append(s)
codes={s['code'] for s in scripts}
# wikidata objects layer
objs=json.load(open('objs.json'))
wobj=[]
for o in objs:
    cs=sorted({qcode.get(w) for w in o['ws'] if qcode.get(w) in codes})
    if not cs: continue
    c=o['coords'].get('self') or o['coords'].get('found') or o['coords'].get('location')
    via='self' if 'self' in o['coords'] else ('found' if 'found' in o['coords'] else 'location')
    m=re.match(r'Point\(([-\d.]+) ([-\d.]+)\)',c)
    if not m: continue
    yr=None
    for v in o['inc']:
        mm=re.match(r'(-?\d+)',v)
        if mm: yr=int(mm.group(1)); break
    wobj.append([o['id'],o['label'] or o['id'],cs,yr,round(float(m.group(2)),4),round(float(m.group(1)),4),via,(o['types'] or [''])[0]])
fams=['proto','cuneiform','egyptian','aegean','anatolian','semitic','europe','caucasus','africa','central-asia','south-asia','himalaya','se-asia','east-asia','americas','pacific','notation','constructed','other']
out=dict(version=1,generated=datetime.date.today().isoformat(),
  note='Years are approximate; negative = BCE. "to" null = still in use. Script dates are editorial ranges for first and last attestation; wikidataYears lists what Wikidata gives, for comparison. Each place says where its coordinates came from (wikidata = item coordinates, or its findspot/place of making; editorial = set by hand, to check).',
  sources=[dict(id='iso15924',label='ISO 15924 code list (Unicode, Inc.)',url='https://www.unicode.org/iso15924/iso15924.txt'),
           dict(id='ucd',label='Unicode Character Database, Scripts.txt 18.0.0',url='https://www.unicode.org/Public/UCD/latest/ucd/Scripts.txt'),
           dict(id='wikidata',label='Wikidata (CC0), queried '+datetime.date.today().isoformat(),url='https://query.wikidata.org/'),
           dict(id='naturalearth',label='Natural Earth 1:110m land (public domain)',url='https://www.naturalearthdata.com/')],
  families=fams,scripts=scripts,places=sorted(places.values(),key=lambda p:(p['year'] if p['year'] is not None else 9999)),
  wikidataObjects=dict(fields=['wikidata','label','scripts','year','lat','lon','coordVia','type'],rows=wobj))
assert all(s['family'] in fams for s in scripts),[s['family'] for s in scripts if s['family'] not in fams]
json.dump(out,open('lipi-timeline.json','w'),ensure_ascii=False,separators=(',',':'))
print(len(scripts),len(places),len(wobj),sum(1 for p in places.values() if p['coordSrc']=='editorial'))
