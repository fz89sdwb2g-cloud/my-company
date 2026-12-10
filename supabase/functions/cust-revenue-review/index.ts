// Isolated read-only monthly revenue review. No database writes or individual receipt output.
const OWNER = '5736ec73-12eb-4b2b-83e7-5b0b741e47fa';
const API = 'https://svi.ber.te.ua/cust/servise/api/v1';
const KEY_HASH = '5f8e064712ce27e05e706f86920b36e8f4ba0ad529fdb8b4e6903308de053465';
const dateInKyiv = value => new Intl.DateTimeFormat('en-CA', {timeZone:'Europe/Kyiv',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));
function cents(value) {
  const s=String(value);
  if(!/^\d+(?:\.\d{1,2})?$/.test(s))throw Error('INVALID_MONEY');
  const [w,f='']=s.split('.');return BigInt(w)*100n+BigInt(f.padEnd(2,'0'));
}
const decimal = n => {if(n>9007199254740991n||n< -9007199254740991n)throw Error('MONEY_OVERFLOW');return (Number(n)/100).toFixed(2);};
Deno.serve(async req => {
  const reply=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(req.headers.get('x-cust-sales-key')||'')))).map(b=>b.toString(16).padStart(2,'0')).join('');
  if(hash!==KEY_HASH)return reply(403,{ok:false,code:'ADMIN_REQUIRED'});
  if(req.method!=='POST')return reply(405,{ok:false,code:'POST_REQUIRED'});
  let input;try{input=await req.json();}catch{return reply(400,{ok:false,code:'INVALID_BODY'});}
  const attempted=new Date().toISOString(),today=dateInKyiv(attempted),current=today.slice(0,7);
  const month=input?.month,location=input?.location_id||'loc-01';
  const earliest=new Date(Date.UTC(Number(current.slice(0,4)),Number(current.slice(5,7))-13,1)).toISOString().slice(0,7);
  if(typeof month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month<earliest||month>current||
    !['loc-01','loc-02'].includes(location))return reply(400,{ok:false,code:'INVALID_SCOPE'});
  const from=month+'-01',to=month===current?today:new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).toISOString().slice(0,10);
  const begun=Date.now();let token='';
  async function login(){
    const login=Deno.env.get('CUST_API_LOGIN')?.trim(),password=Deno.env.get('CUST_API_PASSWORD')?.replace(/[\r\n]+$/,'');
    if(!login||!password)throw Error('CUST_SECRETS_MISSING');
    const r=await fetch(API+'/login',{method:'POST',redirect:'error',headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body:new URLSearchParams({login,password}).toString(),signal:AbortSignal.timeout(15000)});
    if(!r.ok){await r.body?.cancel();throw Error('LOGIN_FAILED');}
    const d=await r.json();token=d?.token||d?.access_token||d?.data?.token||d?.data?.access_token;
    if(typeof token!=='string'||!token.trim())throw Error('TOKEN_FORMAT_ERROR');
  }
  async function scan(limit){
    let cursor=null,pages=0,sales=0,returns=0,gross=0n,refund=0n,asOf=null,minDate=null,maxDate=null;
    const ids=new Set(),cursors=new Set();
    do{
      if(++pages>100||Date.now()-begun>90000)throw Error('INCOMPLETE_LIMIT');
      const url=new URL(API+'/receipts');
      for(const [k,v] of Object.entries({from,to,location_id:location,limit:String(limit)}))url.searchParams.set(k,v);
      if(cursor)url.searchParams.set('cursor',cursor);
      const request=()=>fetch(url,{redirect:'error',headers:{Authorization:'Bearer '+token,Accept:'application/json'},signal:AbortSignal.timeout(15000)});
      let r=await request();if(r.status===401){await r.body?.cancel();await login();r=await request();}
      if(!r.ok){await r.body?.cancel();throw Error('RECEIPTS_HTTP_ERROR');}
      const p=await r.json(),m=p?.meta;
      if(!Array.isArray(p?.data)||!m||typeof m.period_complete!=='boolean')throw Error('PERIOD_INCOMPLETE');
      const t=Date.parse(m.data_as_of);
      if(!Number.isFinite(t)||t>Date.now()+300000)throw Error('AS_OF_INVALID');
      asOf=asOf===null? t:Math.min(asOf,t);
      for(const row of p.data){
        if(row.location_id!==location||row.currency!=='UAH')throw Error('LOCATION_OR_CURRENCY_MISMATCH');
        if(typeof row.receipt_id!=='string'||!row.receipt_id||ids.has(row.receipt_id))throw Error('DUPLICATE_OR_MISSING_RECEIPT');
        ids.add(row.receipt_id);
        // The API filters by accounting business_date, NOT occurred_at (late postings exist).
        const date=row.business_date;
        if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||date<from||date>to)throw Error('BUSINESS_DATE_OUT_OF_RANGE');
        minDate=minDate===null?date:date<minDate?date:minDate;maxDate=maxDate===null?date:date>maxDate?date:maxDate;
        const total=cents(row.total);
        if(row.type==='sale'){sales++;gross+=total;}
        else if(row.type==='return'){returns++;refund+=total;}
        else throw Error('UNKNOWN_RECEIPT_TYPE');
      }
      const next=m.next_cursor;
      if(next==null||next===''){if(m.period_complete!==true)throw Error('PERIOD_INCOMPLETE');cursor=null;break;}
      if(m.period_complete!==false)throw Error('PERIOD_INCOMPLETE');
      if(typeof next!=='string'||!p.data.length||cursors.has(next))throw Error('INVALID_CURSOR');
      cursors.add(next);cursor=next;
    }while(cursor);
    return {sales,returns,gross,refund,asOf,minDate,maxDate,pages};
  }
  try{
    await login(); // New token every run; never persist the one-hour token.
    const a=await scan(500),b=await scan(50);
    if(['sales','returns','gross','refund','minDate','maxDate'].some(k=>a[k]!==b[k]))throw Error('VERIFICATION_MISMATCH');
    const asOf=new Date(Math.min(a.asOf,b.asOf)).toISOString();
    return reply(200,{ok:true,imported:false,month,location_id:location,period_from:from,period_to:to,
      sales_count:a.sales,returns_count:a.returns,gross_sales:decimal(a.gross),returns_amount:decimal(a.refund),
      net_revenue:decimal(a.gross-a.refund),
      average_receipt:a.sales?decimal((a.gross+BigInt(Math.floor(a.sales/2)))/BigInt(a.sales)):null,
      currency:'UAH',data_as_of:asOf,last_business_date:a.maxDate,
      pages_complete:true,calendar_complete:month<current&&dateInKyiv(asOf)>to,
      verified_pages:a.pages+b.pages,source:'CUST receipts / business_date'});
  }catch(e){
    const allowed=['INVALID_MONEY','MONEY_OVERFLOW','CUST_SECRETS_MISSING','LOGIN_FAILED','TOKEN_FORMAT_ERROR','INCOMPLETE_LIMIT','RECEIPTS_HTTP_ERROR','PERIOD_INCOMPLETE','AS_OF_INVALID','LOCATION_OR_CURRENCY_MISMATCH','DUPLICATE_OR_MISSING_RECEIPT','BUSINESS_DATE_OUT_OF_RANGE','UNKNOWN_RECEIPT_TYPE','INVALID_CURSOR','VERIFICATION_MISMATCH'];
    return reply(502,{ok:false,imported:false,month,location_id:location,code:allowed.includes(e?.message)?e.message:'CUST_CONNECTION_OR_FORMAT_ERROR'});
  }
});
