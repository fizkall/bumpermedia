#!/usr/bin/env python3
"""Veri setini sinar: tekrar, bos alan, puan araligi, takim baglari, TBA dokumu ile capraz kontrol."""
import csv,gzip,io,sys,re
from collections import Counter
K='veri-seti/';hata=[]
def oku(p):
    f=gzip.open(K+p,'rt',encoding='utf-8',newline='') if p.endswith('.gz') else open(K+p,encoding='utf-8',newline='')
    return list(csv.DictReader(f))
def bak(k,m):
    print(('TAMAM ' if k else 'HATA  ')+m)
    if not k:hata.append(m)
M=oku('turkiye/maclar.csv');E={x['etkinlik']:x for x in oku('turkiye/etkinlikler.csv')};KD=oku('turkiye/kadrolar.csv')
bak(len({(x['etkinlik'],x['mac']) for x in M})==len(M),f'TR maclari tekrarsiz ({len(M)})')
T=lambda x:[x[a+str(i)] for a in('kirmizi','mavi') for i in(1,2,3)]
bak(all(len(set(T(x)))==6 for x in M),'her macta 6 farkli takim')
bak(all(0<=int(x[a])<900 for x in M for a in('kirmizi_skor','mavi_skor')),'puanlar 0-900 arasinda')
c=Counter(x['etkinlik'] for x in M);bak(all(int(e['oynanan_mac'])==c[k] for k,e in E.items()),'etkinlik mac sayilari tutuyor')
ks={(x['etkinlik'],x['takim']) for x in KD};y=[(x['etkinlik'],t) for x in M for t in T(x) if (x['etkinlik'],t) not in ks];bak(not y,f'macta oynayan her takim kadroda (eksik {len(set(y))}: {sorted(set(y))[:6]})')
S={x['takim'] for x in oku('site/takimlar.csv')};bak(all(t in S for _,t in ks),'kadrodaki her takim takimlar.csv icinde')
W=oku('dunya/maclar_2002_2019.csv.gz');bak(len({(x['etkinlik'],x['mac']) for x in W})==len(W),f'dunya maclari tekrarsiz ({len(W)})')
D={(x['etkinlik'],x['mac']):x for x in W if x['etkinlik'] in('2018tuis','2019tuis','2019tuis2')};A={(x['etkinlik'],x['mac']):x for x in M if x['etkinlik']<'2020'}
o=set(D)&set(A);f=[k for k in o if (D[k]['kirmizi_skor'],D[k]['mavi_skor'],set(T(D[k])))!=(A[k]['kirmizi_skor'],A[k]['mavi_skor'],set(T(A[k])))]
bak(o and not f,f'2018-19 TR maclari iki kaynakta ayni (ortak {len(o)}, dokum {len(D)}, sayfa {len(A)}, farkli {f[:5]})')
print('  dunya: puansiz mac',sum(not x['kirmizi_skor'].lstrip('-').isdigit() or int(x['kirmizi_skor'])<0 for x in W),'| yillar',dict(sorted(Counter(x['etkinlik'][:4] for x in W).items())))
r=[(p,n) for p in('turkiye/oduller.csv','turkiye/siralamalar.csv','dunya/oduller_1992_2019.csv.gz') for n in[len(oku(p))]];print(' ',r)
TY=oku('islenmis/takim_yil.csv.gz');d=[x for x in TY if x['kapsam']=='dunya'];t=[x for x in TY if x['kapsam']=='turkiye']
bak(len({(x['takim'],x['yil'],x['kapsam']) for x in TY})==len(TY),f'takim-yil tekrarsiz ({len(TY)})')
bak(all(int(x['galibiyet'])+int(x['maglubiyet'])+int(x['beraberlik'])==int(x['mac']) for x in TY),'galibiyet+maglubiyet+beraberlik = mac')
bak(sum(int(x['mac']) for x in t)==6*sum(x['etkinlik']>='2020' for x in M),'TR takim-mac toplami = 6 x mac (2020+)')
k=oku('islenmis/takim_kariyer.csv');bak(sum(int(x['mac']) for x in k)==sum(int(x['mac']) for x in TY),'kariyer toplami takim-yil ile ayni')
i=oku('islenmis/turkiye_ikili_gecmis.csv.gz');bak(sum(int(x['ayni_ittifak']) for x in i)==6*len(M) and sum(int(x['rakip']) for x in i)==9*len(M),'ikili sayimlar mac sayisiyla tutuyor')
sys.exit(bool(hata))
