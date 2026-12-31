#!/usr/bin/env python3
"""Bumper FRC veri setini derler.
Girdi: 1) kazinmis TBA etkinlik sayfalari + FIRST etkinlik listeleri (JSON, --kazinti)
       2) the-blue-alliance/the-blue-alliance-data dokumu (--tba)   3) reponun api/_data dosyalari
Odul alan kisilerin adlari, e-posta ve telefonlar bilerek yazilmaz (odul alan ogrenciler resit olmayabilir)."""
import json,glob,re,html,csv,gzip,sys,os,unicodedata,argparse
from collections import defaultdict,Counter
ap=argparse.ArgumentParser();ap.add_argument('--kazinti');ap.add_argument('--tba');ap.add_argument('--cd');A=ap.parse_args()
OUT='veri-seti/';T=lambda s:re.sub(r'\s+',' ',html.unescape(re.sub('<[^>]+>',' ',s))).strip()
SAY={}
def yaz(p,h,rows):
    EP=re.compile(r'\S*[\w.+-]+@[\w-]+\.\w{2,}\S*')
    rows=[[EP.sub('',c).strip() if isinstance(c,str) and '@' in c else c for c in r] for r in rows];f=OUT+p
    if p.endswith('.gz'):
        import io;b=io.StringIO();w=csv.writer(b,lineterminator='\n');w.writerow(h);w.writerows(rows)
        with open(f,'wb') as r,gzip.GzipFile(fileobj=r,mode='wb',mtime=0) as g:g.write(b.getvalue().encode())
    else:
        with open(f,'w',newline='',encoding='utf-8') as g:w=csv.writer(g,lineterminator='\n');w.writerow(h);w.writerows(rows)
    SAY[p]=len(rows)
n=lambda k:int(re.sub(r'\D','',str(k)))
# ---------- Turkiye ----------
META={};EV={};KADRO=defaultdict(set);AD={}
P=[json.load(open(f)) for f in sorted(glob.glob(A.kazinti+'/*/*.json'))]
for d in P:
    u=d.get('metadata',{}).get('url','');h=d.get('rawHtml') or ''
    m=re.search(r'/(20\d\d)/events/eventlist',u)
    if m:
        for r in re.findall(r'<tr.*?</tr>',h,re.S):
            c=[T(x) for x in re.findall(r'<td.*?</td>',r,re.S)]
            if len(c)>3 and re.search(r'T(ü|u)rk',c[2]):
                q=re.search(r'(\d+) (\d+)/(\d+) to (\d+)/(\d+)',c[1]);nm=re.match(r'(.*?Regional)\s*(.*)',c[2]);y=m[1]
                META[y+c[0].lower()]=(nm[1],f'{y}-{int(q[2]):02}-{int(q[3]):02}',f'{y}-{int(q[4]):02}-{int(q[5]):02}',q[1])
for d in P:
    u=d.get('metadata',{}).get('url','');h=d.get('rawHtml') or ''
    m=re.search(r'thebluealliance.com/event/(20\d\d\w+)$',u)
    if m:
        k=m[1];e=EV.setdefault(k,dict(m={},r=[],al=[],aw=[],c={}));e['ad']=T(re.search(r'<title>(.*?)</title>',h,re.S)[1]).split(' (')[0]
        q=re.search(r'"startDate":\s*"(\d{4}-\d\d-\d\d).*?"endDate":\s*"(\d{4}-\d\d-\d\d)',h,re.S);e['t']=q.groups() if q else ('','')
        for r in re.findall(r'<tr class="visible-lg.*?</tr>',h,re.S):
            q=re.search(r'/match/\w+?_(qm|ef|qf|sf|f)(\d+)(?:m(\d+))?"',r)
            if not q:continue
            R=[];B=[];S=[]
            for c,b in re.findall(r'<td[^>]*class="([^"]*)"[^>]*>(.*?)</td>',r,re.S):
                t=re.search(r'/team/(\d+\w?)/',b)
                if t:(R if 'red' in c else B).append(n(t[1]))
                elif 'core' in c:S.append(T(b))
            e['m'][q[1],int(q[2]),int(q[3] or 0)]=(R,B,S)
        i=h.find('id="rankingsTable"')
        if i>0:
            j=h.find('</table>',i);hd=[T(x) for x in re.findall(r'<th.*?</th>',h[i:j],re.S)]
            for r in re.findall(r'<tr.*?</tr>',h[h.find('<tbody',i):j],re.S):
                c=[T(x) for x in re.findall(r'<td.*?</td>',r,re.S)]
                if len(c)>3:e['r'].append(dict(zip(hd,c)))
        for kk,rx in(('al','id="event-alliances"'),('aw','id="awards"')):
            i=h.find(rx);j=h.find('</table>',i)
            if i<0:continue
            for r in re.findall(r'<tr>.*?</tr>',h[i:j],re.S):
                t=[int(x) for x in re.findall(r'/team/(\d+)',r)]
                if kk=='al' and t:e['al'].append(t)
                if kk=='aw':
                    td=re.findall(r'<td>(.*?)</td>',r,re.S)
                    if len(td)==2 and t:e['aw'].append((T(td[0]),t))
        i=h.find('id="teams"');j=h.find('id="awards"')
        for r in re.findall(r'/team/(\d+)/\d{4}">\d+<br>(.*?)</a>.*?</td>\s*<td>(.*?)</td>',h[i:j if j>i else None],re.S):
            KADRO[k].add(int(r[0]));AD.setdefault(int(r[0]),{})[k]=(T(r[1]),T(r[2]))
        q=re.search(r"JSON.parse\('(.*?)'\)",h)
        if q:
            try:e['c']=json.loads(q[1].replace("\\'","'"))
            except Exception as x:print('copr',k,x)
    m=re.search(r'frc-events.firstinspires.org/2027/(TU\w+)$',u)
    if m:
        k='2027'+m[1].lower();i=h.find('Competing Teams')
        for a in re.findall(r'/2027/team/(\d+)">',h[i:]):KADRO[k].add(int(a))
dump=A.tba+'/events/';EK={'2018tuis':('Istanbul Regional',),'2019tuis':('Istanbul Regional',),'2019tuis2':('Bosphorus Regional',)}
KEYS=sorted(set(META)|set(EV));oynanan=lambda k:sum(len(v[2])>1 and all(x.isdigit() for x in v[2]) for v in EV.get(k,{}).get('m',{}).values())
bugun='2026-12-31'
def durum(k):
    if k[:4]=='2027':return 'planlandi'
    return 'oynandi' if oynanan(k) else 'iptal_veya_verisiz'
yaz('turkiye/etkinlikler.csv',['etkinlik','yil','ad','baslangic','bitis','hafta','durum','takim_sayisi','oynanan_mac'],
 [(k,k[:4],*(META[k] if k in META else (EV[k]['ad'],*EV[k]['t'],'')),durum(k),len(KADRO[k]),oynanan(k)) for k in KEYS])
LV={'qm':0,'ef':1,'qf':2,'sf':3,'f':4};SV={'qm':'siralama','ef':'son16','qf':'ceyrek','sf':'yari_veya_cift_eleme','f':'final'}
M=[]
for k in KEYS:
    for (l,s,g),(R,B,S) in sorted(EV.get(k,{}).get('m',{}).items(),key=lambda x:(LV[x[0][0]],x[0][1:])):
        if len(R)<3 or len(B)<3 or len(S)<2 or not all(x.isdigit() for x in S):continue
        r,b=map(int,S[:2]);M.append((k,l+str(s)+(f'm{g}' if g else ''),SV[l],*R[:3],*B[:3],r,b,'kirmizi' if r>b else 'mavi' if b>r else 'berabere'))
yaz('turkiye/maclar.csv','etkinlik mac seviye kirmizi1 kirmizi2 kirmizi3 mavi1 mavi2 mavi3 kirmizi_skor mavi_skor kazanan'.split(),M)
def rk(e):
    for x in EV[e]['r']:
        q={k.lower():v for k,v in x.items()};rec=next((v for k,v in q.items() if 'record' in k),'')
        yield (e,q.get('rank',''),n(q.get('team',0)),rec,next((v for k,v in q.items() if 'played' in k),''),json.dumps({a:b for a,b in x.items() if a not in('Rank','Team')},ensure_ascii=False))
yaz('turkiye/siralamalar.csv',['etkinlik','sira','takim','galibiyet_maglubiyet_beraberlik','mac','tum_sutunlar_json'],[r for k in KEYS if k in EV for r in rk(k)])
yaz('turkiye/ittifaklar.csv',['etkinlik','ittifak','rol','takim'],[(k,i+1,'kaptan' if j==0 else f'secim{j}',t) for k in KEYS if k in EV for i,a in enumerate(EV[k]['al']) for j,t in enumerate(a)])
yaz('turkiye/oduller.csv',['etkinlik','odul','takim'],[(k,re.split(r' sponsored| in honor',a)[0],t) for k in KEYS if k in EV for a,ts in EV[k]['aw'] for t in dict.fromkeys(ts)])
yaz('turkiye/kadrolar.csv',['etkinlik','takim'],[(k,t) for k in KEYS for t in sorted(KADRO[k])])
yaz('turkiye/bilesen_istatistikleri.csv.gz',['etkinlik','takim','olcu','deger'],[(k,int(t),o,round(v,3)) for k in KEYS if k in EV for o,L in EV[k]['c'].items() if isinstance(L,list) for t,v in L if str(t).isdigit()])
# ---------- Dunya (TBA dokumu 1992-2019) ----------
ATLA=Counter();wm=[];wa=[];wo=[];wt=[]
for f in sorted(glob.glob(dump+'*/*/*.csv')):
    k=os.path.basename(f).rsplit('_',1);L=[r for r in csv.reader(open(f,encoding='utf-8',errors='replace')) if r]
    if k[1]=='matches.csv':
        for r in L:
            tk=[x[3:] for x in r[1:] if x.startswith('frc')];pu=[x for x in r[1:] if not x.startswith('frc')]
            if len(tk) in(4,6) and len(pu)==2:   # 2005 oncesi ittifaklar 2 robotlu olabiliyordu
                y=len(tk)//2;wm.append((k[0],r[0].split('_',1)[1],*(tk[:y]+[''])[:3],*(tk[y:]+[''])[:3],*pu))
            else:ATLA[k[0][:4]]+=1
    elif k[1]=='awards.csv':
        for r in L:
            q=next((x for x in r[2:] if re.fullmatch(r'frc\d+\w?',x)),None)
            if q:wo.append((k[0],r[0].rsplit('_',1)[1],r[1],q[3:]))
    elif k[1]=='alliances.csv':
        wa+=[(k[0],i+1,j,x[3:]) for i,r in enumerate(L) for j,x in enumerate(r) if x.startswith('frc')]
    elif k[1]=='teams.csv':wt+=[(k[0],x[3:]) for r in L for x in r if x.startswith('frc')]
yaz('dunya/maclar_2002_2019.csv.gz','etkinlik mac kirmizi1 kirmizi2 kirmizi3 mavi1 mavi2 mavi3 kirmizi_skor mavi_skor'.split(),wm)
yaz('dunya/ittifaklar_2009_2019.csv.gz',['etkinlik','ittifak','secim_sirasi','takim'],wa)
yaz('dunya/oduller_1992_2019.csv.gz',['etkinlik','odul_kodu','odul','takim'],wo)
yaz('dunya/kadrolar_1992_2019.csv.gz',['etkinlik','takim'],wt)
TT=[r for r in csv.reader(open(A.tba+'/teams/teams.csv',encoding='utf-8'))]
yaz('dunya/takimlar_2019.csv.gz',['takim','ad','resmi_ad_sponsorlar','sehir','eyalet','ulke','site','ilk_yil'],[(r[0][3:],*(r[1:8]+['']*7)[:7]) for r in TT if r and r[0].startswith('frc')])
# ---------- Site verisi ----------
J=lambda f:json.load(open('api/_data/'+f,encoding='utf-8'))
osint={t['number']:t for t in J('osint-teams.json')['teams']};seed={t['number']:t for t in J('world-seed.json')['teams']}
geo=J('world-geo.json')['teams'];okul=J('school-seed.json')['teams'];web=J('world-site.json')
def norm(s):
    s=unicodedata.normalize('NFKD',str(s).replace('ı','i').replace('İ','I')).encode('ascii','ignore').decode().lower();return re.sub(r'[^a-z0-9]+',' ',s).strip()
dogal=lambda k:n(k) if str(k).isdigit() else 0
odul=defaultdict(int)
for k in KEYS:
    for a,ts in EV.get(k,{}).get('aw',[]):
        for t in set(ts):odul[t]+=1
tt={int(r[0][3:]):r for r in TT if r and r[0][3:].isdigit()}
rows=[]
for t in sorted(set(osint)|set(seed)|set(AD)|{x for v in KADRO.values() for x in v}):
    o=osint.get(t,{});s=seed.get(t,{});a=AD.get(t,{});l=a[max(a)] if a else ('','');soc={**(s.get('social') or {}),**{k:v for k,v in (o.get('social') or {}).items() if v}}
    loc=[x.strip() for x in l[1].split(',')];g=geo.get(str(t)) or ['','']
    ulke=o.get('country') or s.get('country') or (loc[-1] if len(loc)>1 else '')
    if re.fullmatch(r'(?i)turkey|t[uü]rkiye',ulke or ''):ulke='Türkiye'
    ev=sorted(k for k in KEYS if t in KADRO[k])
    rows.append((t,o.get('name') or s.get('name') or l[0],o.get('school') or s.get('school') or '',o.get('city') or s.get('city') or loc[0],o.get('province') or s.get('state') or (loc[-2] if len(loc)>2 else ''),ulke,o.get('rookieYear') or s.get('rookieYear') or '',
      o.get('website') or s.get('website') or '',*[soc.get(x,'') if isinstance(soc.get(x,''),str) else '' for x in('instagram','youtube','x','facebook','linkedin','github','tiktok')],*g[:2],len(ev),' '.join(ev),odul[t]))
yaz('site/takimlar.csv','takim ad okul sehir il_eyalet ulke ilk_yil site instagram youtube x facebook linkedin github tiktok enlem boylam tr_regional_sayisi tr_regionaller tr_odul'.split(),rows)
# okul eslesmeleri: bekleyen 756 kaydi kuralla karara bagla
KIS={'reg':'regional','hs':'high school','sch':'school','schs':'schools','sr':'senior','jr':'junior','co':'county','tech':'technology','technical':'technology','acad':'academy','voc':'vocational','st':'saint','mt':'mount','ctr':'center','prep':'preparatory','ft':'fort','sci':'science','math':'mathematics','twp':'township','isd':'independent school district'}
GEN=set('high school schools senior junior the of and at for academy district independent public center charter secondary education educational institute a area community city county regional technology vocational career college preparatory science mathematics arts program robotics team club unified consolidated campus township north south east west northeast northwest southeast southwest early magnet foundation learning comprehensive international university youth'.split())
def tok(s):
    s=re.sub(r'\bh s\b','high school',norm(s));return set(' '.join(KIS.get(w,w) for w in s.split()).split())
def karar(a,b):
    x,y=tok(a),tok(b)
    if not a or not b:return 'elle_bak','ad eksik'
    X,Y=x-GEN,y-GEN
    ZAR={'high','school','schools','senior','the','of','and','at','for'}
    if x-ZAR and x-ZAR==y-ZAR:return 'onay','ayni ad'
    if X and X==Y and ('district' in y)!=('district' in x):return 'elle_bak','okul yerine egitim bolgesi yazilmis'
    if X and X==Y and (x^y)<=ZAR|{'regional','county','comprehensive'} and 'schools' not in x^y:return 'onay','ayirt edici kelimeler ayni'
    if not X&Y:return 'supheli','ortak ayirt edici kelime yok'
    return 'elle_bak','kismi benzerlik'
FIPS=dict(zip("01 02 04 05 06 08 09 10 11 12 13 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 44 45 46 47 48 49 50 51 53 54 55 56 72".split(),"Alabama Alaska Arizona Arkansas California Colorado Connecticut Delaware District_of_Columbia Florida Georgia Hawaii Idaho Illinois Indiana Iowa Kansas Kentucky Louisiana Maine Maryland Massachusetts Michigan Minnesota Mississippi Missouri Montana Nebraska Nevada New_Hampshire New_Jersey New_Mexico New_York North_Carolina North_Dakota Ohio Oklahoma Oregon Pennsylvania Rhode_Island South_Carolina South_Dakota Tennessee Texas Utah Vermont Virginia Washington West_Virginia Wisconsin Wyoming Puerto_Rico".split()))
KOD=dict(zip("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR".split(),FIPS.values()))
def eyalet(x):
    x=str(x or '').strip().replace(' ','_');return KOD.get(x.upper(),x if x in FIPS.values() else '')
TUR={'catholic','christian','lutheran','middle','elementary','jesuit','friends','montessori','juvenile','detention'}
def temiz(x):
    x=re.sub(r'(?i)\b(?:(?:jr\.?|junior)[ /-]*(?:sr\.?|senior)|middle[ /-]*(?:sr\.?|senior|high))\b( high\b)?(?! middle)','high',x or '');x=re.sub(r'(?i)\b(9-12|grades? .*)$','',x);x=re.sub(r'(?i)\bshs\b','senior high school',x);x=re.sub(r'(?i)\bclg\b','college',x);x=re.sub(r'(?i)\bcntrl\b','central',x);x=re.sub(r'(?i)\balt\b','alternative',x);return re.sub(r'(?i)\bmi\b(?= christian)','',x)
def karar2(t,v):
    """(durum, gerekce, bakilan ad): once eyalet, sonra takimin yazdigi ad, sonra site/TBA kaydindaki okul adlari"""
    a=temiz(v['name']);tn=n(t);q=tt.get(tn);sd=seed.get(tn,{});ad=[v.get('sourceName'),sd.get('school')]
    if q and len(q)>2 and '&' in q[2]:ad.append(q[2].split('&',1)[1])
    e1=FIPS.get(str(v.get('id',''))[:2]) if v['source']=='nces' and len(str(v.get('id','')))==12 else ''
    e2={x for x in(eyalet(sd.get('state')),eyalet(q[4] if q and len(q)>4 else '')) if x}
    if e1 and e2 and e1 not in e2:return 'supheli','okul baska eyalette ('+e1.replace('_',' ')+' / takim '+'-'.join(sorted(e2)).replace('_',' ')+')',''
    if v['match']['status']=='auto':return 'onay','otomatik',''
    ilk=None
    for x in ad:
        if not x:continue
        P=[y for y in re.split(r'\s*&\s*',x) if y.strip()]
        for y in dict.fromkeys([x]+P):
            k,g=karar(a,temiz(y))
            if k=='onay':return k,g if y==x else 'takimin okullarindan biri ayni',y.strip()
            if (tok(a)^tok(temiz(y)))&TUR and k=='elle_bak' and g=='kismi benzerlik':k,g='supheli','okul turu farkli'
            if ilk is None or (ilk[0]=='supheli' and k=='elle_bak'):ilk=(k,g,y.strip())
    return ilk or ('elle_bak','ad eksik','')
kr=[];ro=[]
for k,v in sorted(okul.items(),key=lambda x:dogal(x[0])):
    st=v['match']['status'];kk,ne,bk=karar2(k,v) if st in('auto','review') else (st,'','')
    ro.append((k,v['name'],v.get('sourceName') or bk,v['country'],v['source'],v.get('id',''),v.get('type',''),v.get('enrollment',''),st,v['match'].get('confidence',''),kk,ne))
    kr.append((st,kk,ne.split(' (')[0]))
KEY=sorted({i['key'] for v in okul.values() for i in v['indicators']})
ro=[r+tuple(next((i['value'] for i in okul[r[0]]['indicators'] if i['key']==q),'') for q in KEY) for r in ro]
yaz('site/okullar.csv','takim okul takimin_yazdigi_ad ulke kaynak kaynak_id tur ogrenci_sayisi eski_durum guven yeni_durum gerekce'.split()+KEY,ro)
# yapay zeka bekleyen takimlar
KOT=re.compile(r"(?i)couldn.?t find|page not found|\b404\b|error in the url|enable javascript|cookies? (policy|to)|under construction|domain (is )?for sale|access denied|coming soon|we use (cookies|technologies)|skip to content|lorem ipsum")
MENU=re.compile(r"(?i)^(our |past |current |all |the |20\d\d )*(sponsors?|partners?|supporters?|donors?|home|about( us)?|contact( us)?|website|menu|view (full ?size|all)|read more|learn more|more|donate|join( us)?|media|gallery|photos?|news|blog|students?|parents?( &)?|mentors?|team|logo|image|login|search|platinum|gold|silver|bronze|diamond|titanium|copper|iron|steel|garden|special|title|in.?kind|levels?|tiers?|sponsorship.*|become a.*|download.*|why .*|thank.*|why sponsor.*|\d+|20\d\d.*|\$.*|.*sponsors( &.*)?|.*sponsor levels?)[ :!.&+]*$")
FIIL=re.compile(r"(?i)\b(we|our|us|your|you|is|are|was|were|will|have|has|help|support|contact|click|please|email|can|their|they|thanks?)\b|[!?@]|https?:|www\.|\$\d")
def spons(t,L):
    out=[];gor=set()
    for x in L:
        x=re.sub(r'\s+',' ',str(x)).strip(' •-–,;:|*');z=norm(x)
        if len(z)<2 or len(x)>70 or len(x.split())>9 or MENU.match(x) or FIIL.search(x) or z in gor or z in(norm(seed[t].get('name','')),norm(seed[t].get('school',''))):continue
        gor.add(z);out.append(x)
    return out
def cumle(txt,ad,t):
    best=(0,'')
    for p in re.split(r'\n+',txt):
        p=re.sub(r'\s+',' ',p).strip()
        if not 80<=len(p)<=900 or KOT.search(p) or p.count('|')>2 or re.search(r'(?i)privacy|copyright|©|all rights|lead mentor|head coach|@|\d{3}[-. )]\d{3}',p):continue
        l=p.lower();s=sum(w in l for w in('robot','first','team','students','founded','engineering','stem','community','compete','school'))+2*(str(t) in p)+2*(norm(ad) in norm(p) if len(ad)>3 else 0)+bool(re.search(r'\b(is|are|was|has)\b',l))-(p[-1] not in '.!')*2
        if s>best[0]:best=(s,p)
    return best if best[0]>=4 else (0,'')
b=[];JB=[]
ody=defaultdict(int);
for r in wo:
    if r[3].isdigit():ody[int(r[3])]+=1
for t,s in sorted(seed.items()):
    if not s.get('aiPending'):continue
    txt=(web.get(str(t)) or {}).get('text','');ab=s.get('about','') or '';kirli=bool(KOT.search(ab[:400]))
    sk,c=cumle((ab if not kirli else '')+'\n'+txt,s.get('name',''),t)
    ham=s.get('sponsors') or [];sp=spons(t,ham);q=tt.get(t);
    if q and len(sp)<2:
        r=spons(t,re.split(r'/|&',q[2]));sp=sp+[x for x in r if norm(x) not in map(norm,sp)]
    d='tamam' if c and sp else 'kismi' if c or sp or s.get('social') else 'veri_yok'
    b.append((t,s.get('name',''),s.get('country') or '',d,c,'web sitesi' if c else '','; '.join(sp),len(ham),len(sp),ody[t],s.get('website',''),'evet' if kirli else ''))
yaz('site/bekleyen_takimlar.csv','takim ad ulke durum hakkinda hakkinda_kaynak sponsorlar ham_sponsor_satiri temiz_sponsor odul_1992_2019 site eski_hakkinda_bozuktu'.split(),b)
if A.cd:
    c=json.load(open(A.cd));yaz('site/chiefdelphi_konulari.csv',['takim','konu_id','baslik','tarih','mesaj','adres'],[(t,x['id'],x['title'],x['created'][:10],x['posts'],f"https://www.chiefdelphi.com/t/{x['slug']}/{x['id']}") for t,L in sorted(c['teams'].items(),key=lambda z:dogal(z[0])) for x in L])
yaz('site/sezon_oyunlari.csv',*(lambda L:(sorted({k for x in L for k in x if not isinstance(x[k],(list,dict))}),[[x.get(k,'') for k in sorted({k for y in L for k in y if not isinstance(y[k],(list,dict))})] for x in L]))(J('../_seeds_games.json') if isinstance(J('../_seeds_games.json'),list) else list(J('../_seeds_games.json').values())))
json.dump(SAY,open('/tmp/say.json','w'));print(json.dumps(SAY,indent=1));print('atlanan',dict(ATLA));print('okul karar',Counter(kr),KEY);print('bekleyen',Counter(x[3] for x in b),'hakkinda',sum(bool(x[4]) for x in b),'spons satir',sum(x[7] for x in b),'->',sum(x[8] for x in b))
