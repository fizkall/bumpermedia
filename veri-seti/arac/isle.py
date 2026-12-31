#!/usr/bin/env python3
"""derle.py ciktilarindan turetilmis tablolari uretir (veri-seti/islenmis). numpy + scipy ister."""
import csv,gzip,io,re,json,glob,argparse,html
from collections import defaultdict,Counter
import numpy as np, scipy.sparse as sp
from scipy.sparse.linalg import spsolve
ap=argparse.ArgumentParser();ap.add_argument('--kazinti');A=ap.parse_args()
K='veri-seti/';O=K+'islenmis/';SAY={}
import os;os.makedirs(O,exist_ok=True)
def oku(p):
    return list(csv.DictReader(gzip.open(K+p,'rt',encoding='utf-8',newline='') if p.endswith('.gz') else open(K+p,encoding='utf-8',newline='')))
def yaz(p,h,rows):
    b=io.StringIO();w=csv.writer(b,lineterminator='\n');w.writerow(h);rows=list(rows);w.writerows(rows);d=b.getvalue().encode()
    if p.endswith('.gz'):
        with open(O+p,'wb') as r,gzip.GzipFile(fileobj=r,mode='wb',mtime=0) as g:g.write(d)
    else:open(O+p,'wb').write(d)
    SAY[p]=len(rows);print(p,len(rows))
# ---- maclar: (etkinlik, seviye, set, no, kirmizi[], mavi[], ks, ms)
def al(L,kes=None):
    for x in L:
        if kes and x['etkinlik']<kes:continue
        k,m=x['kirmizi_skor'],x['mavi_skor']
        if not(k.isdigit() and m.isdigit()):continue
        q=re.match(r'(qm|ef|qf|sf|f)(\d+)(?:m(\d+))?',x['mac'])
        if not q:continue
        R=[x[f'kirmizi{i}'] for i in(1,2,3) if x[f'kirmizi{i}']];B=[x[f'mavi{i}'] for i in(1,2,3) if x[f'mavi{i}']]
        yield x['etkinlik'],q[1],int(q[2]),int(q[3] or 0),R,B,int(k),int(m)
MD=list(al(oku('dunya/maclar_2002_2019.csv.gz')));MT=list(al(oku('turkiye/maclar.csv')))
KAP={'dunya':MD,'turkiye':[m for m in MT if m[0]>='2020']}
def coz(L,lam):
    """ridge: puan = taban + ittifaktaki robotlarin katkisi. Doner: taban, {takim:katki}, artik sapma"""
    T=sorted({t for m in L for t in m[4]+m[5]});ix={t:i for i,t in enumerate(T)};r=[];c=[];y=[];sz=[]
    for m in L:
        for S,p in((m[4],m[6]),(m[5],m[7])):
            for t in S:r.append(len(y));c.append(ix[t])
            y.append(p);sz.append(len(S))
    y=np.array(y,float);mu=y.mean();X=sp.csr_matrix((np.ones(len(r)),(r,c)),shape=(len(y),len(T)));b=mu/np.mean(sz)
    e=y-b*np.array(sz);g=(X.T@X+lam*sp.eye(len(T))).tocsc();s=spsolve(g,X.T@e) if len(T)>1 else np.zeros(1)
    return b,dict(zip(T,b+s)),float(np.std(e-X@s))
# ---- 1) etkinlik OPR / DPR (yalniz siralama maclari)
ev=defaultdict(list)
for kp in KAP.values():
    for m in kp:ev[m[0]].append(m)
opr={};eo=[];sinav=defaultdict(lambda:[0,0,0,0])
for k,L in sorted(ev.items()):
    Q=[m for m in L if m[1]=='qm']
    if len(Q)<12:continue
    b,s,_=coz(Q,1.0);_,d,_=coz([(m[0],m[1],m[2],m[3],m[4],m[5],m[7],m[6]) for m in Q],1.0)
    n=Counter(t for m in Q for t in m[4]+m[5]);ort=defaultdict(float)
    for m in Q:
        for S,p in((m[4],m[6]),(m[5],m[7])):
            for t in S:ort[t]+=p/n[t]
    opr[k]=s;sr={t:i+1 for i,t in enumerate(sorted(s,key=lambda t:-s[t]))}
    eo+=[(k,t,n[t],round(s[t],2),round(d[t],2),round(s[t]-d[t],2),sr[t],round(ort[t],2)) for t in sorted(s,key=lambda t:sr[t])]
    for m in L:     # sinav: siralama maclarindan hesaplanan guc, gormedigi elemeleri biliyor mu
        if m[1]=='qm' or m[6]==m[7] or not all(t in s for t in m[4]+m[5]):continue
        z=sinav[k[:4]];a=sum(s[t] for t in m[4])-sum(s[t] for t in m[5]);o=sum(ort[t] for t in m[4])-sum(ort[t] for t in m[5]);g=m[6]>m[7]
        z[0]+=1;z[1]+=(a>0)==g;z[2]+=(o>0)==g;z[3]+=g
yaz('etkinlik_opr.csv.gz','etkinlik takim siralama_maci opr dpr ccwm opr_sirasi ort_ittifak_puani'.split(),eo)
# ---- 2) sampiyonlar ve oduller
samp={}
for k,L in ev.items():
    F=[m for m in L if m[1]=='f' and m[2]==1]
    kz=Counter('k' if m[6]>m[7] else 'm' for m in F if m[6]!=m[7])
    if not kz:continue
    a=max(kz,key=kz.get)
    if len(kz)==2 and kz['k']==kz['m']:continue
    samp[k]={t for m in F for t in(m[4] if a=='k' else m[5])}
od=Counter()
for x in oku('dunya/oduller_1992_2019.csv.gz'):od[x['takim'],x['etkinlik'][:4]]+=1
for x in oku('turkiye/oduller.csv'):
    if x['etkinlik']>='2020':od[x['takim'],x['etkinlik'][:4]]+=1
# ---- 3) takim-yil
ad={x['takim']:x['ad'] for x in oku('dunya/takimlar_2019.csv.gz')};ST={x['takim']:x for x in oku('site/takimlar.csv')};ad.update({t:x['ad'] for t,x in ST.items() if x['ad']})
ty=[];G={};yo=[]
for kp,L in KAP.items():
    Y=defaultdict(list)
    for m in L:Y[m[0][:4]].append(m)
    for y,M in sorted(Y.items()):
        b,s,sd=coz(M,2.0);st=defaultdict(lambda:[0,0,0,0,0,set()])
        for m in M:
            for S,p,q in((m[4],m[6],m[7]),(m[5],m[7],m[6])):
                for t in S:
                    z=st[t];z[0 if p>q else 1 if p<q else 2]+=1;z[3]+=p;z[4]+=m[1]!='qm' and p>q;z[5].add(m[0])
        v=np.array([s[t] for t in s]);mu,sg=v.mean(),v.std();sir=sorted(s,key=lambda t:-s[t]);N=len(sir)
        for i,t in enumerate(sir):
            z=st[t];n=sum(z[:3]);G[kp,y,t]=(s[t]-mu)/sg
            ty.append((t,y,kp,len(z[5]),n,z[0],z[1],z[2],round((z[0]+z[2]/2)/n,3),round(z[3]/n,1),round(s[t],2),round((s[t]-mu)/sg,2),i+1,N,round(100*(N-i-.5)/N,1),z[4],sum(t in samp.get(e,()) for e in z[5]),od[t,y]))
        p=np.array([x for m in M for x in m[6:8]]);ka=np.array([m[6]-m[7] for m in M])
        yo.append((y,kp,len({m[0] for m in M}),len(M),N,round(p.mean(),1),int(np.median(p)),int(p.max()),round(np.abs(ka).mean(),1),round((ka>0).mean(),3),round((ka==0).mean(),3),round(b,2),round(sd,1)))
ty.sort(key=lambda r:(int(re.sub(r'\D','',r[0]) or 0),r[0],r[1]))
yaz('takim_yil.csv.gz','takim yil kapsam etkinlik mac galibiyet maglubiyet beraberlik kazanma_orani ort_ittifak_puani guc_puani guc_z sira takim_sayisi yuzdelik eleme_galibiyeti sampiyonluk odul'.split(),ty)
yaz('yil_ozeti.csv','yil kapsam etkinlik mac takim ort_puan ortanca_puan en_yuksek_puan ort_fark kirmizi_kazanma beraberlik ort_robot_katkisi tahmin_sapmasi'.split(),sorted(yo))
# ---- 4) kariyer
kr=defaultdict(list)
for r in ty:kr[r[0]].append(r)
def kar(t,R):
    n=sum(r[4] for r in R);w=sum(r[5] for r in R);e=max(R,key=lambda r:r[11]);return(t,ad.get(t,''),(ST.get(t) or {}).get('ulke',''),R[0][1],R[-1][1],len(R),sum(r[3] for r in R),n,w,sum(r[6] for r in R),sum(r[7] for r in R),round(w/n,3),sum(r[15] for r in R),sum(r[16] for r in R),sum(v for (a,_),v in od.items() if a==t) if 0 else OT[t],e[1],e[11],round(np.mean([r[11] for r in R]),2))
OT=Counter()
for(t,_),v in od.items():OT[t]+=v
yaz('takim_kariyer.csv','takim ad ulke ilk_veri_yili son_veri_yili sezon etkinlik mac galibiyet maglubiyet beraberlik galibiyet_orani eleme_galibiyeti sampiyonluk odul en_iyi_yil en_iyi_guc_z ort_guc_z'.split(),[kar(t,R) for t,R in kr.items()])
# ---- 5) ittifak sirasina gore sampiyonluk (2009-2019 dunya + 2020+ TR)
it=defaultdict(dict)
for x in oku('dunya/ittifaklar_2009_2019.csv.gz'):it[x['etkinlik']].setdefault(int(x['ittifak']),set()).add(x['takim'])
for x in oku('turkiye/ittifaklar.csv'):
    if x['etkinlik']>='2020':it[x['etkinlik']].setdefault(int(x['ittifak']),set()).add(x['takim'])
sa=defaultdict(Counter)
for k,D in it.items():
    if k not in samp or len(D)!=8:continue
    i=max(D,key=lambda i:len(D[i]&samp[k]))
    if len(D[i]&samp[k])>=2:sa[(k[:4],'dunya' if k<'2020' else 'turkiye')][i]+=1
yaz('ittifak_sirasi_sampiyonluk.csv',['yil','kapsam','etkinlik']+[f'ittifak{i}_oran' for i in range(1,9)],[(y,q,sum(c.values()),*[round(c[i]/sum(c.values()),3) for i in range(1,9)]) for (y,q),c in sorted(sa.items())])
# ---- 6) Turkiye: ikili gecmis
tk=defaultdict(lambda:[0,0,0,0])
for m in MT:
    for S,p,q in((m[4],m[6],m[7]),(m[5],m[7],m[6])):
        for i,a in enumerate(S):
            for b in S[i+1:]:
                a1,b1=sorted((a,b),key=int);z=tk[a1,b1];z[0]+=1;z[1]+=p>q
    for a in m[4]:
        for b in m[5]:
            if a==b:continue
            a1,b1=sorted((a,b),key=int);z=tk[a1,b1];z[2]+=1;z[3]+=(m[6]>m[7]) if a1==a else (m[7]>m[6])
yaz('turkiye_ikili_gecmis.csv.gz','takim_a takim_b ayni_ittifak ayni_ittifakta_galibiyet rakip a_kazandi'.split(),[(a,b,*z) for (a,b),z in sorted(tk.items(),key=lambda q:(int(q[0][0]),int(q[0][1])))])
# ---- 7) 2027 regional on gorunumu
kd=defaultdict(list)
for x in oku('turkiye/kadrolar.csv'):kd[x['etkinlik']].append(x['takim'])
E={x['etkinlik']:x for x in oku('turkiye/etkinlikler.csv')};on=[];oz=[]
for k in sorted(kd):
    if k[:4]!='2027':continue
    H=[]
    for t in kd[k]:
        g=[(y,G.get(('turkiye',str(y),t))) for y in(2026,2025,2024)];g=[(y,v) for y,v in g if v is not None];w={2026:.6,2025:.3,2024:.1}
        H.append((t,sum(w[y]*v for y,v in g)/sum(w[y] for y,_ in g) if g else None,[y for y,_ in g]))
    H.sort(key=lambda r:-(r[1] if r[1] is not None else -9));gv=[r[1] for r in H if r[1] is not None]
    for i,(t,v,g) in enumerate(H):on.append((k,E[k]['ad'],t,ad.get(t,''),'' if v is None else round(v,2),'' if v is None else i+1,' '.join(map(str,g)) or 'veri yok'))
    oz.append((k,E[k]['ad'],E[k]['baslangic'],len(H),len(H)-len(gv),round(np.mean(gv),2),round(np.mean(sorted(gv)[-8:]),2),round(np.mean(sorted(gv)[-24:]),2)))
yaz('turkiye_2027_takimlar.csv','etkinlik ad takim takim_adi gecmis_guc_z sira kullanilan_yillar'.split(),on)
yaz('turkiye_2027_regional_zorluk.csv','etkinlik ad baslangic takim gecmisi_olmayan ort_guc_z ilk8_guc_z ilk24_guc_z'.split(),sorted(oz,key=lambda r:-r[7]))
# ---- 8) tahmin sinavi
tz=[(y,'elemeler: siralama OPR',z[0],round(z[1]/z[0],3)) for y,z in sinav.items()]+[(y,'elemeler: ort ittifak puani',z[0],round(z[2]/z[0],3)) for y,z in sinav.items()]+[(y,'elemeler: hep kirmizi',z[0],round(z[3]/z[0],3)) for y,z in sinav.items()]
for kp,L in KAP.items():
    c=defaultdict(lambda:[0,0])
    for m in L:
        o=str(int(m[0][:4])-1)
        if m[6]==m[7]:continue
        f=sum(G.get((kp,o,t),-.3) for t in m[4])-sum(G.get((kp,o,t),-.3) for t in m[5])
        if f and any((kp,o,t) in G for t in m[4]+m[5]):c[m[0][:4]][0]+=1;c[m[0][:4]][1]+=(f>0)==(m[6]>m[7])
    tz+=[(y,f'butun maclar: gecen yilin gucu ({kp})',n,round(d/n,3)) for y,(n,d) in c.items()]
yaz('tahmin_sinavi.csv','yil yontem mac isabet'.split(),sorted(tz))
# ---- 9) dunya etkinlik takvimi
if A.kazinti:
    T=lambda s:re.sub(r'\s+',' ',html.unescape(re.sub('<[^>]+>',' ',s))).strip();D={}
    for f in glob.glob(A.kazinti+'/*/*.json'):
        d=json.load(open(f));L=[(o['target'],(o.get('data') or {}).get('rawHtml','')) for o in d['ops'] if isinstance(o.get('data'),dict)] if 'ops' in d else [((d.get('metadata') or {}).get('url',''),d.get('rawHtml') or '')]
        for u,h in L:
            if re.search(r'/events/20\d\d$',u):
                for sec in re.split(r'(?=<h2 id=")',h)[1:]:
                    w=T(re.sub('<small>.*?</small>','',sec[:sec.find('</h2>')]))
                    for r in re.findall(r'<tr itemscope.*?</tr>',sec,re.S):
                        q=re.search(r'/event/(\w+)".*?itemprop="summary">(.*?)</span>',r,re.S);z=re.findall(r'datetime="(\d{4}-\d\d-\d\d)',r);yer=re.search(r'<small>(.*?)</small>',r,re.S)
                        if q and z:D[q[1]]=(T(q[2]),z[0],z[-1],w,T(yer[1]) if yer else '','TBA')
            m=re.search(r'/(20\d\d)/events/eventlist',u,re.I)
            if m:
                for r in re.findall(r'<tr.*?</tr>',h,re.S):
                    c=[T(x) for x in re.findall(r'<td.*?</td>',r,re.S)];q=re.search(r'(\d+) (\d+)/(\d+) to (\d+)/(\d+)',c[1]) if len(c)>2 else None
                    if q:
                        i=[x for x in re.findall(r'<td.*?</td>',r,re.S)][2];p=[T(x) for x in re.split(r'<br\s*/?>',i)]
                        D.setdefault(m[1]+c[0].lower(),(p[0],f'{m[1]}-{int(q[2]):02}-{int(q[3]):02}',f'{m[1]}-{int(q[4]):02}-{int(q[5]):02}','Week '+q[1],p[1] if len(p)>1 else '','FIRST'))
    yaz('etkinlik_takvimi.csv','etkinlik ad baslangic bitis hafta yer kaynak mac_verisi'.split(),[(k,*v,len(ev.get(k,()))) for k,v in sorted(D.items())])
    print('takvim yil',dict(sorted(Counter(k[:4] for k in D).items())),'mac verisi olup takvimde olmayan',dict(sorted(Counter(k[:4] for k in ev if k not in D).items())))
# ---- 10) takim sitelerinde gecen teknoloji
W=json.load(open('api/_data/world-site.json',encoding='utf-8'))
RX={'java':r'\bJava\b(?!\s*Script)','cpp':r'C\+\+','python':r'\bPython\b','labview':r'(?i)\blabview\b','onshape':r'(?i)\bonshape\b','solidworks':r'(?i)\bsolid ?works\b','fusion360':r'(?i)\bfusion ?360\b','inventor':r'\bInventor\b','swerve':r'(?i)\bswerve\b','limelight':r'\bLimelight\b','photonvision':r'(?i)\bphoton ?vision\b','pathplanner':r'(?i)\bpath ?planner\b','advantagekit':r'(?i)\badvantage ?(kit|scope)\b','cnc':r'\bCNC\b','3d_baski':r'(?i)\b3-?d[- ]print','ftc':r'\bFTC\b','fll':r'\bFLL\b','kar_amaci_gutmeyen':r'(?i)501\s?\(?c\)?\s?\(?3\)?','github':r'(?i)github\.com/'}
yaz('site_teknoloji.csv',['takim','ad','metin_uzunlugu']+list(RX),[(t,ad.get(t,''),len(v['text']),*[int(bool(re.search(r,v['text']))) for r in RX.values()]) for t,v in sorted(W.items(),key=lambda q:int(re.sub(r'\D','',q[0]) or 0)) if len(v.get('text',''))>200])
json.dump(SAY,open('/tmp/say2.json','w'))
_w=defaultdict(set)
for f in('dunya/oduller_1992_2019.csv.gz','turkiye/oduller.csv'):
    for x in oku(f):
        if re.fullmatch(r'(?i)(regional|district( event)?|district championship|division|championship( sub)?division|event)?\s*(champions?hip )?winners?( \(.*\))?',x['odul'].strip()):_w[x['etkinlik']].add(x['takim'])
_o=[k for k in _w if k in samp];_y=[k for k in _o if len(_w[k]&samp[k])<2]
print('sampiyon capraz kontrol: ortak etkinlik',len(_o),'uyusmayan',len(_y),_y[:12])
