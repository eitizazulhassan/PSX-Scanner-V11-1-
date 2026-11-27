const fmt=n=>Number.isFinite(n)?n.toFixed(2):'—',avg=a=>a.reduce((s,v)=>s+v,0)/a.length;let reference='';const expectedDate=()=>reference;
function rsi(p){let d=p.slice(1).map((v,i)=>v-p[i]),g=avg(d.slice(0,14).map(x=>Math.max(0,x))),l=avg(d.slice(0,14).map(x=>Math.max(0,-x)));for(let i=14;i<d.length;i++){g=(13*g+Math.max(0,d[i]))/14;l=(13*l+Math.max(0,-d[i]))/14}return g===0&&l===0?50:l===0?100:100-100/(1+g/l)}
function ema(p,n){let out=Array(n-1).fill(null),v=avg(p.slice(0,n));out.push(v);for(let i=n;i<p.length;i++){v=(p[i]*2+v*(n-1))/(n+1);out.push(v)}return out}
function momentum(p){const a=ema(p,12),b=ema(p,26),m=[];for(let i=25;i<p.length;i++)m.push(a[i]-b[i]);const s=ema(m,9);return {now:m.at(-1)-s.at(-1),prev:m.at(-2)-s.at(-2)}}
function atr(a){let tr=[];for(let i=1;i<a.length;i++)tr.push(Math.max(a[i].high-a[i].low,Math.abs(a[i].high-a[i-1].close),Math.abs(a[i].low-a[i-1].close)));let v=avg(tr.slice(0,14));for(let i=14;i<tr.length;i++)v=(v*13+tr[i])/14;return v}
 function plans(x){
  const c=x.close, r=x.resistance, u=x.support, v=x.atr, sma=x.sma20;
  const out=[],reasons=[];let tick=0.01;
  function add(type,lo,hi,stop,condition){
   if(![lo,hi,stop].every(Number.isFinite)||lo<=0||hi<lo||stop>=lo){reasons.push(type+': invalid historical levels');return}
   const risk=hi-stop,rp=100*risk/hi;
   if(rp<0.4||rp>12){reasons.push(type+': risk '+fmt(rp)+'% outside model bounds');return}
   const t1=hi+risk*1.5,t2=hi+risk*2.2,t3=hi+risk*3;
   out.push({type,lo,hi,stop,risk:rp,t1,t2,t3,rr:1.5,condition});
  }
  // All setups are *conditional scenarios*, not active buy orders.
  // Retest is available even after a strong move or an upper-price-limit session.
  if(c>r){
   add('BREAKOUT RETEST',Math.max(tick,r-.25*v),r+.12*v,r-1.05*v,'Only if price revisits the former resistance, holds it and prints bullish confirmation with volume.');
   add('CONTINUATION (HIGH RISK)',c+.08*v,c+.25*v,Math.max(r-.35*v,c-1.25*v),'Only after a NEW session confirms the breakout with volume; never chase an upper cap or gap.');
  }else{
   const base=Math.max(tick,Math.min(c-.25*v,Math.max(sma,u,c-1.2*v)));
   add('PULLBACK / REVERSAL',Math.max(tick,base-.2*v),base+.15*v,Math.max(tick,base-1.05*v),'Only after a bullish reversal at this level; cancel if support breaks.');
   add('BREAKOUT CONFIRMATION',r+.05*v,r+.22*v,Math.max(tick,r-.9*v),'Only after a verified breakout and hold above resistance with volume; cancel if price gaps beyond entry zone.');
  }
  // A fallback scenario is displayed for high momentum or weak setups as well.
  if(!out.some(q=>q.type.includes('PULLBACK')||q.type.includes('RETEST'))){
   const base=Math.max(tick,Math.min(c-.45*v,sma));
   add('DEEPER PULLBACK (WATCH)',Math.max(tick,base-.15*v),base+.15*v,Math.max(tick,base-1.05*v),'Watch only until a new bullish reversal confirms this zone.');
  }
  x.planReasons=reasons;
  return out;
 }
function analyze(a,symbol){if(a.length<60)return null;let p=a.map(x=>x.close),v=a.map(x=>x.volume),c=p.at(-1),prev=p.at(-2),s20=avg(p.slice(-20)),s50=avg(p.slice(-50)),strength=rsi(p),m=momentum(p),at=atr(a),av=avg(v.slice(-21,-1)),ratio=av>0?v.at(-1)/av:0,res=Math.max(...a.slice(-21,-1).map(x=>x.high)),sup=Math.min(...a.slice(-11,-1).map(x=>x.low)),chg=(c/prev-1)*100,dist=(res-c)/res*100,trend=c>s20&&s20>s50,near=dist>=0&&dist<=4,extended=(c/s20-1)*100>Math.max(8,2*at/c*100)||strength>=75||chg>Math.max(7,2.5*at/c*100),macdUp=m.now>m.prev;let score=0;if(c>s20)score+=15;if(s20>s50)score+=15;if(strength>=48&&strength<=65)score+=15;else if(strength>65&&strength<72)score+=7;if(macdUp)score+=15;if(m.now>0)score+=10;if(ratio>=1.15)score+=10;if(ratio>=1.5)score+=5;if(near)score+=10;if(c>prev)score+=5;if(extended)score-=25;if(ratio>15)score-=15;score=Math.max(0,Math.min(100,score));let signal='WAIT';if(extended&&trend&&macdUp&&ratio>=1.5&&strength<90)signal='STRONG MOMENTUM';else if(extended)signal='OVEREXTENDED';else if(c>res&&trend&&macdUp&&ratio>=1.5)signal='BREAKOUT';else if(near&&trend&&strength>=48&&strength<=68&&macdUp)signal='NEAR BREAKOUT';else if(c>s20&&strength>=48&&strength<=68&&macdUp&&ratio>=0.8)signal='EARLY BULLISH';else if(c>s20&&strength>=43&&strength<68&&m.now>m.prev)signal='NEAR BULLISH';let date=a.at(-1).date,age=(Date.now()-new Date(date+'T00:00:00Z').getTime())/86400000,stale=date<expectedDate()||age< -1;let x={symbol,close:c,sma20:s20,sma50:s50,rsi:strength,volume:v.at(-1),avgVolume:av,ratio,resistance:res,support:sup,atr:at,change:chg,date,stale,score,signal};x.returns=Object.fromEntries([1,3,4,5,10,20].map(n=>[n,100*(c/p.at(-1-n)-1)]));x.rally=x.returns[3]>=5||x.returns[5]>=7;x.warning=av<10000?'LOW LIQUIDITY':ratio>15?'UNUSUAL VOLUME SPIKE':strength>=70?'RSI 70+ — OVERBOUGHT CAUTION':null;x.planReasons=[];let block=stale?'historical data is stale':(signal==='OVEREXTENDED'||signal==='STRONG MOMENTUM')?'extended price: momentum watch only, wait for a fresh setup':signal==='WAIT'?'no qualifying bullish setup':av<10000?'average daily volume below 10,000':ratio>15?'unusual volume spike':null;x.plans=plans(x);if(block)x.planReasons.push('Risk warning: '+block);if(strength>=70)x.planReasons.push('RSI 70+: continuation is high risk; prefer retest confirmation');x.rr=x.plans.length?x.plans[0].rr:0;x.readiness=stale?'STALE DATA — LEVELS FOR REFERENCE ONLY':x.warning?'RISK REVIEW — CONDITIONAL ONLY':x.plans.length?'CONDITIONAL LEVELS — WAIT FOR CONFIRMATION':'WATCH ONLY';x.tradeScore=x.plans.length&&!x.stale&&!x.warning?Math.max(0,Math.min(100,x.score-(x.plans[0].risk>4?10:0)-(ratio<1.15?10:0))):0;// Entry quality is independent of momentum score. Qualifying setups require proximity, reward/risk and volume confirmation from historical daily candles.
 const rated=x.plans.map(q=>{
  const continuation=q.type.includes('CONTINUATION'), watch=q.type.includes('WATCH');
  const rr=(q.t1-q.hi)/(q.hi-q.stop);
  const entryDistance=q.lo>c?(q.lo-c)/c*100:q.hi<c?(c-q.hi)/c*100:0;
   const pullbackDistance=entryDistance;
  const risk=q.risk;
  let quality=50;
  quality+=Math.min(18,Math.max(0,(rr-1)*18));
  quality+=ratio>=1.2&&ratio<=8?12:ratio>=.8?5:ratio<.7?-18:-8;
  quality+=risk<=3?15:risk<=4?12:risk<=5?8:risk<=6?3:risk<=8?-20:-35;
  quality+=entryDistance<=1?18:entryDistance<=2?12:entryDistance<=3?5:entryDistance<=5?-20:-40;
  quality+=chg<=2&&chg>=-2?8:chg<=4?3:chg<=6?-8:-20;
  quality+=strength>=45&&strength<=67?7:strength>=70?-12:0;
  if(continuation)quality-=14;
  if(watch)quality-=25;
  if(signal==='WAIT'||signal==='OVEREXTENDED')quality-=22;
  if(extended)quality-=12;
  if(av<10000||ratio>15)quality-=35;
  if(stale)quality-=100;
  const eligible=!stale&&!x.rally&&av>=10000&&ratio>=1.15&&ratio<=8&&risk<=6&&rr>=1.5-1e-9&&entryDistance<=3&&!continuation&&!watch&&signal!=='WAIT'&&signal!=='OVEREXTENDED'&&signal!=='STRONG MOMENTUM'&&chg<6&&strength<75;
  const reasons=[];if(stale)reasons.push('Stale data');if(x.rally)reasons.push('Recent rally — wait for new setup');if(av<10000)reasons.push('Average volume below 10,000');if(ratio<1.15||ratio>8)reasons.push('Relative volume outside 1.15–8');if(risk>6)reasons.push('Risk above 6%');if(rr<1.5-1e-9)reasons.push('Reward/risk below 1.5');if(entryDistance>3)reasons.push('Entry distance above 3%');if(continuation||watch)reasons.push('Watch-only plan');if(['WAIT','OVEREXTENDED','STRONG MOMENTUM'].includes(signal))reasons.push('Signal '+signal);if(chg>=6)reasons.push('Daily gain at least 6%');if(strength>=75)reasons.push('RSI at least 75');
  return {...q,reasons,entryQuality:Math.max(0,Math.min(100,Math.round(quality))),eligible,actualRR:rr,entryDistance};
 });
 x.plans=rated.sort((a,b)=>Number(b.eligible)-Number(a.eligible)||b.entryQuality-a.entryQuality);
 x.bestPlan=x.plans.find(q=>q.eligible)||null;
 x.entryQuality=x.bestPlan?.entryQuality??Math.max(0,...x.plans.map(q=>q.entryQuality));
 x.tradeScore=x.bestPlan?x.bestPlan.entryQuality:0;
 x.rr=x.bestPlan?.actualRR??0;
 x.rank=x.bestPlan?1000+x.entryQuality*10+Math.min(5,x.rr)*12-Math.min(3,x.bestPlan.entryDistance)*8:Math.min(99,x.entryQuality)-(stale?100:0);
 x.entryStatus=x.bestPlan?'ENTRY CANDIDATE — CONFIRM LIVE':stale?'STALE DATA':'WATCH / HIGH RISK — NOT TOP ENTRY';
 x.readiness=x.entryStatus;
 if(!x.bestPlan)x.planReasons.push(...x.plans.map(q=>q.type+': '+q.reasons.join(', ')));
 const prior5=avg(v.slice(-6,-1));x.acceleration=prior5>0?v.at(-1)/prior5:0;
 x.earlyMomentum=!stale&&chg>0&&chg<6&&dist>=-2&&dist<=5&&macdUp&&ratio>=1.1&&strength>=45&&strength<75;
 x.momentumScore=(macdUp?25:0)+(near?20:0)+(ratio>=1.1?20:0)+(x.acceleration>=1.2?15:0)+(chg>0&&chg<6?10:0)+(trend?10:0);

x.lowVolume=av<10000||v.at(-1)<10000;
 x.lowMomentum=x.lowVolume&&!stale&&v.at(-1)>0&&(chg>=3||(chg>0&&ratio>=1.5&&macdUp));
 x.lowEarly=x.lowVolume&&!stale&&v.at(-1)>0&&chg>=0&&chg<6&&dist>=-1&&dist<=5&&macdUp&&(ratio>=1.1||x.acceleration>=1.2)&&strength>=40&&strength<75;
 if(x.lowVolume){x.bestPlan=null;x.tradeScore=0;x.rr=0;x.rank=Math.min(99,x.entryQuality);x.readiness=x.entryStatus='LOW LIQUIDITY — WATCH ONLY';x.planReasons.push('Low average or latest daily volume');}
 return x}

module.exports={analyze,setReference:d=>reference=d};