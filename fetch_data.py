import json,datetime as dt,time,math,os
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry
from pathlib import Path
import requests
from bs4 import BeautifulSoup
P=Path(__file__).parent; D=P/'data'; D.mkdir(exist_ok=True)
TODAY=dt.datetime.now(dt.timezone(dt.timedelta(hours=5))).date(); END=TODAY if dt.datetime.now(dt.timezone(dt.timedelta(hours=5))).hour>=18 else TODAY-dt.timedelta(days=1)
START=END-dt.timedelta(days=400)
S=requests.Session(); S.headers.update({'User-Agent':'PSX personal research scanner/11','Accept':'text/html,application/json'})
S.mount("https://", HTTPAdapter(max_retries=Retry(total=1, backoff_factor=1, status_forcelist=[429,500,502,503,504], allowed_methods=frozenset(["GET","POST"]), respect_retry_after_header=False)))
def valid(r):
 try:
  x={k:float(r[k]) for k in ('open','high','low','close','volume')}; day=dt.date.fromisoformat(str(r['date'])[:10]); assert START<=day<=END and all(math.isfinite(v) for v in x.values()) and x['low']>0 and x['volume']>=0 and x['low']<=min(x['open'],x['close'])<=max(x['open'],x['close'])<=x['high']; return dict(date=str(day),**x)
 except (ValueError,TypeError,KeyError,AssertionError):return None
def bulk(day):
 r=S.post('https://dps.psx.com.pk/historical',data={'date':day},timeout=18);r.raise_for_status(); soup=BeautifulSoup(r.text,'html.parser'); table=soup.select_one('#historicalTable') or soup.find('table');
 if not table:raise ValueError('missing history table')
 headers=[(h.get('data-name') or h.get_text(strip=True)).lower() for h in table.select('thead th')]; required=['symbol','open','high','low','close','volume'];
 if not all(k in headers for k in required):raise ValueError('unrecognized columns '+str(headers))
 result={}
 for tr in table.select('tbody tr'):
  cells=tr.find_all('td');
  if len(cells)<len(headers):continue
  raw={k:(cells[headers.index(k)].get('data-value') or cells[headers.index(k)].get_text(strip=True)).replace(',','') for k in required}; sym=raw.pop('symbol').upper(); bar=valid(dict(raw,date=day));
  if bar:result[sym]=bar
 return result

def fallback(sym):
 r=S.get('https://psxdata-api.fastapicloud.dev/stocks/'+sym+'/historical',params={'start':str(START),'end':str(END)},timeout=15);r.raise_for_status(); a=r.json();
 if isinstance(a,dict):a=next((a[k] for k in ('data','history','results','candles') if isinstance(a.get(k),list)),None)
 if not isinstance(a,list):raise ValueError('unexpected API format')
 return [b for row in a if isinstance(row,dict) and (b:=valid({k.lower():v for k,v in row.items()}))]

def save(path, obj):
 tmp=path.with_suffix('.tmp'); tmp.write_text(json.dumps(obj,separators=(',',':'))); tmp.replace(path)

def main():
 path=D/'history.json'; old=json.loads(path.read_text()) if path.exists() else {'days':{},'backup':{}}
 days={k:v for k,v in old.get('days',{}).items() if k>=str(START) and v}; backup=old.get('backup',{}); errors=[]; misses=0
 symbols=json.loads((P/'symbols.json').read_text()); universe=list(dict.fromkeys(s for s,n in symbols))
 if not universe: raise RuntimeError('Empty symbol universe')
 ref=END
 while ref.weekday()>4: ref-=dt.timedelta(days=1)
 def report(msg):
  errors.append(msg); print(msg,flush=True)
 def checkpoint():
  save(path,{'days':days,'backup':backup})
 for i in range((END-START).days+1):
  day=END-dt.timedelta(days=i); key=str(day)
  if day.weekday()>4 or (key in days and i>3):continue
  try:
   rows=bulk(key)
   if not rows:
    report('OFFICIAL '+key+': empty table (holiday or provider issue)'); continue
   days[key]={**days.get(key,{}),**rows}; misses=0
   print('OFFICIAL',key,len(rows),'symbols',flush=True)
  except Exception as e:
   report('OFFICIAL '+key+': '+str(e)); misses+=1
   if misses>=8:
    print('Official circuit breaker: switching to backup',flush=True);break
  time.sleep(1.1)
 by={}
 for day,rows in sorted(days.items()):
  for sym,row in rows.items():
   if b:=valid(row):by.setdefault(sym,[]).append(b)
 def clean(bars):
  unique={b['date']:b for row in bars if (b:=valid(row))}; return [unique[k] for k in sorted(unique)]
 def fresh(bars):return len(bars)>=60 and bars[-1]['date']>=str(ref)
 candidates=[s for s in universe if not fresh(by.get(s,[])) and not fresh(clean(backup.get(s,{}).get('bars',[])))]
 candidates.sort(key=lambda s:backup.get(s,{}).get('attempt',''))
 print('Backup candidates:',len(candidates),flush=True); checkpoint()
 for i,sym in enumerate(candidates,1):
  previous=backup.setdefault(sym,{}); previous['attempt']=dt.datetime.now(dt.timezone.utc).isoformat()
  try:
   bars=clean(fallback(sym))
   if not bars:raise ValueError('No validated candles')
   merged=clean(previous.get('bars',[])+bars); previous['bars']=merged
   print(f'BACKUP {i}/{len(candidates)} {sym}: {len(merged)} candles, latest {merged[-1]["date"]}',flush=True)
  except Exception as e:report(f'BACKUP {i}/{len(candidates)} {sym}: {e}')
  if i%20==0:checkpoint()
  time.sleep(1.2)
 checkpoint()
 usable=sum(len(by.get(s,[]))>=60 or len(clean(backup.get(s,{}).get('bars',[])))>=60 for s in universe)
 current=sum(fresh(by.get(s,[])) or fresh(clean(backup.get(s,{}).get('bars',[]))) for s in universe)
 summary={'universe':len(universe),'usable':usable,'fresh':current,'reference':str(ref),'provider_errors':len(errors)}
 save(D/'input.json',{'official':by,'backup':backup,'errors':errors,'end':str(END)})
 save(D/'fetch_diagnostics.json',{'summary':summary,'errors':errors})
 print('COVERAGE',json.dumps(summary),flush=True)
 minimum=float(os.getenv('PSX_MIN_FRESH_COVERAGE','0.70'))
 if current/len(universe)<minimum:
  raise SystemExit('FAILED: fresh coverage below threshold; downstream scan/publish should not run. Exchange holidays may also trigger this guard.')
if __name__=='__main__':main()
