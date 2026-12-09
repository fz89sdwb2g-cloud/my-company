const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),{webcrypto}=require('crypto');
const original=fs.readFileSync(__dirname+'/../supabase/functions/cust-revenue-review/index.ts','utf8');
const secret='synthetic-test-key';const now='2026-12-09T18:00:00Z';
const hash=async s=>Buffer.from(await webcrypto.subtle.digest('SHA-256',Buffer.from(s))).toString('hex');
async function setup(options={}){
 let handler,calls=[];
 const code=original.replace(/const KEY_HASH = '[a-f0-9]+';/,"const KEY_HASH = '"+await hash(secret)+"';");
 class Clock extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return new Date(now).getTime();}}
 const fetch=async(url,init={})=>{
  const u=new URL(url);calls.push({path:u.pathname,method:init.method||'GET',limit:u.searchParams.get('limit'),location:u.searchParams.get('location_id')});
  assert.equal(u.hostname,'svi.ber.te.ua');
  if(u.pathname.endsWith('/login'))return Response.json({token:'synthetic-session'});
  assert.ok(u.pathname.endsWith('/receipts'));assert.equal(init.method,undefined);assert.equal(init.headers.Authorization,'Bearer synthetic-session');
  const location=u.searchParams.get('location_id'),from=u.searchParams.get('from');
  let rows=[{receipt_id:'a',business_date:from,location_id:location,currency:'UAH',type:'sale',total:'100.25'},{receipt_id:'b',business_date:from,location_id:location,currency:'UAH',type:'return',total:'20.10'}];
  if(options.empty)rows=[];
  if(options.duplicate)rows[1].receipt_id='a';
  if(options.wrongLocation)rows[0].location_id='invalid';
  if(options.badDate)rows[0].business_date='2020-01-01';
  if(options.badMoney)rows[0].total='100,25';
  if(options.mismatch&&u.searchParams.get('limit')==='50')rows[0].total='101.25';
  return Response.json({data:rows,meta:{data_as_of:options.stale?'2026-11-30T05:00:00Z':now,next_cursor:null,period_complete:!options.incomplete}});
 };
 vm.runInNewContext(code,{Deno:{env:{get:k=>k==='CUST_API_LOGIN'?'synthetic-login':k==='CUST_API_PASSWORD'?'synthetic-password':undefined},serve:h=>handler=h},Date:Clock,Intl,URL,URLSearchParams,Response,Request,TextEncoder,AbortSignal,crypto:webcrypto,fetch});
 return {calls,async call(body={month:'2026-11'},authorized=true){const r=await handler(new Request('https://review.test',{method:'POST',headers:{'x-cust-sales-key':authorized?secret:'invalid','Content-Type':'application/json'},body:JSON.stringify(body)}));return {status:r.status,body:await r.json()};}};
}
(async()=>{
 let p=await setup(),r=await p.call();assert.equal(r.status,200);assert.equal(r.body.net_revenue,'80.15');assert.equal(r.body.average_receipt,'100.25');assert.equal(r.body.calendar_complete,true);assert.equal(r.body.imported,false);assert.equal(r.body.period_to,'2026-11-30');assert.deepEqual(p.calls.filter(x=>x.path.endsWith('/receipts')).map(x=>x.limit),['500','50']);assert.equal(JSON.stringify(r.body).includes('receipt_id'),false);
 p=await setup();r=await p.call({month:'2026-12'});assert.equal(r.body.calendar_complete,false);assert.equal(r.body.period_to,'2026-12-09');
 p=await setup({stale:true});r=await p.call();assert.equal(r.body.calendar_complete,false);
 p=await setup();r=await p.call({month:'2026-11',location_id:'loc-02'});assert.equal(r.status,200);assert.equal(r.body.location_id,'loc-02');
 p=await setup();r=await p.call({month:'2026-11'},false);assert.equal(r.status,403);assert.equal(p.calls.length,0);
 for(const body of [{month:'2026-13'},{month:'2027-01'},{month:'2025-11'},{month:'2026-11',location_id:'other'}]){
  p=await setup();r=await p.call(body);assert.equal(r.status,400);assert.equal(p.calls.length,0);
 }
 for(const [option,error] of [['duplicate','DUPLICATE_OR_MISSING_RECEIPT'],['wrongLocation','LOCATION_OR_CURRENCY_MISMATCH'],['badDate','BUSINESS_DATE_OUT_OF_RANGE'],['badMoney','INVALID_MONEY'],['mismatch','VERIFICATION_MISMATCH'],['incomplete','PERIOD_INCOMPLETE']]){
  p=await setup({[option]:true});r=await p.call();assert.equal(r.status,502);assert.equal(r.body.code,error);
 }
 assert.doesNotMatch(original,/SUPABASE_SERVICE_ROLE_KEY|\/rest\/v1\/|console\./);
 console.log('PASS monthly review: authentication, bounded dates/locations, two-pass verification, returns, calendar completeness, duplicates, money/date validation, incomplete pages; no DB writes or receipt output');
})().catch(e=>{console.error(e);process.exitCode=1;});
