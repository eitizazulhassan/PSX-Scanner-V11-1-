import json,datetime as dt,time,math,os
from pathlib import Path
import requests
from bs4 import BeautifulSoup
P=Path(__file__).parent; D=P/'data'; D.mkdir(exist_ok=True)
TODAY=dt.datetime.now(dt.timezone(dt.timedelta(hours=5))).date(); END=TODAY if dt.datetime.now(dt.timezone(dt.timedelta(hours=5))).hour>=18 else TODAY-dt.timedelta(days=1)
START=END-dt.timedelta(days=400)
S=requests.Session(); S.headers.update({'User-Agent':'PSX personal research scanner/11','Accept':'text/html,application/json'})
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

def main():
 path=D/'history.json'; old=json.loads(path.read_text()) if path.exists() else {'days':{},'backup':{}}; days={k:v for k,v in old['days'].items() if k>=str(START)}; backup=old.get('backup',{}); errors=[]; misses=0
 for i in range((END-START).days+1):
  day=END-dt.timedelta(days=i); key=str(day)
  if day.weekday()>4 or (key in days and i>3):continue
  try:
   rows=bulk(key); days[key]=rows; misses=0
  except Exception as e:
   errors.append(key+': '+str(e));misses+=1
   if misses>=4:break
  time.sleep(1.1)
 by={}
 for day,rows in sorted(days.items()):
  for sym,row in rows.items():by.setdefault(sym,[]).append(row)
 # bounded fallback, rotated across refreshes; cached data never silently blended with another source
 symbols=json.loads((P/'symbols.json').read_text()); candidates=[s for s,n in symbols if len(by.get(s,[]))<60 or (by[s][-1]['date']<str(END-dt.timedelta(days=3)))]; candidates.sort(key=lambda s:backup.get(s,{}).get('attempt',''))
 for sym in candidates[:60]:
  previous=backup.get(sym,{}); previous['attempt']=dt.datetime.now(dt.timezone.utc).isoformat();backup[sym]=previous
  try:
   bars=fallback(sym)
   if bars:previous['bars']=bars
  except Exception as e:errors.append(sym+': '+str(e))
  time.sleep(1.2)
 path.write_text(json.dumps({'days':days,'backup':backup},separators=(',',':')))
 (D/'input.json').write_text(json.dumps({'official':by,'backup':backup,'errors':errors,'end':str(END)}))
if __name__=='__main__':main()
