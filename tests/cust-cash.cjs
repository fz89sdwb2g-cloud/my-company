const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),path=require('path');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const script=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('CUST cash review:'));
const flush=()=>new Promise(r=>setImmediate(r));
const payload={version:1,asOf:'2026-12-09',bankBalanceCents:null,physicalCashVerified:false,accounts:[
 {key:'storeCash',businessDate:'2026-12-09',lastTime:'15:00',openingCents:10000,incomingCents:2000,expenseCents:3000,balanceCents:9000,dayClosed:true},
 {key:'warehouseCash',businessDate:'2026-12-08',lastTime:'16:00',openingCents:0,incomingCents:4000,expenseCents:0,balanceCents:4000,dayClosed:false}]};
async function setup({data=payload,month='2026-12',manual={},owner='owner',recordOwner=owner,error=null}={}){
 const dom=new JSDOM('<select id="owner-month"><option>'+month+'</option></select><b id="owner-store-cash"></b><b id="owner-warehouse-cash"></b><b id="owner-bank-balance">Немає даних</b><b id="owner-cash">Немає даних</b><button id="owner-cust-cash-refresh"></button><div id="owner-cust-cash-review"></div>',{url:'https://app.test',runScripts:'outside-only'});
 const w=dom.window;let active=owner,callback,reads=0;
 const saved=JSON.stringify({[month]:manual});w.localStorage.setItem('myCompanyMonthly_v1',saved);
 w.OwnerDashboard={render(){for(const [k,id] of [['storeCash','store-cash'],['warehouseCash','warehouse-cash']])w.document.getElementById('owner-'+id).textContent=manual[k]!=null?manual[k]+' грн':'Немає даних';w.CustCash?.render();}};
 w.cloud={auth:{getSession:async()=>({data:{session:active?{user:{id:active}}:null}}),onAuthStateChange(cb){callback=cb;}},from(table){assert.equal(table,'cust_cash_snapshots');let q={select(){return q;},eq(k,id){assert.equal(k,'user_id');assert.equal(id,active);return q;},order(){return q;},limit(){return q;},async maybeSingle(){reads++;return {data:data?{user_id:recordOwner,as_of:'2026-12-09',payload:data}:null,error};}};return q;}};
 vm.runInContext(script,dom.getInternalVMContext());await flush();await flush();
 return {w,dom,reads:()=>reads,text:id=>w.document.getElementById('owner-'+id).textContent,logout:async()=>{active=null;callback('SIGNED_OUT',null);await flush();await flush();},saved};
}
(async()=>{
 let p=await setup();assert.match(p.text('store-cash'),/90 грн.*2026-12-09/);assert.match(p.text('warehouse-cash'),/40 грн.*2026-12-08/);assert.match(p.text('cust-cash-review'),/немає запису про закриття/);assert.equal(p.text('bank-balance'),'Немає даних');assert.equal(p.text('cash'),'Немає даних');assert.equal(p.w.localStorage.getItem('myCompanyMonthly_v1'),p.saved);await p.logout();assert.equal(p.text('store-cash'),'Немає даних');assert.doesNotMatch(p.text('cust-cash-review'),/90 грн/);p.dom.window.close();
 p=await setup({manual:{storeCash:333}});assert.equal(p.text('store-cash'),'333 грн');p.dom.window.close();
 p=await setup({month:'2026-11'});assert.equal(p.text('store-cash'),'Немає даних');p.dom.window.close();
 p=await setup({owner:null});assert.equal(p.reads(),0);p.dom.window.close();
 p=await setup({recordOwner:'other'});assert.match(p.text('cust-cash-review'),/Не вдалося/);p.dom.window.close();
 p=await setup({error:{message:'failure'}});assert.match(p.text('cust-cash-review'),/Не вдалося/);p.dom.window.close();
 for(const bad of [{...payload,bankBalanceCents:0},{...payload,physicalCashVerified:true},{...payload,accounts:[payload.accounts[0],payload.accounts[0]]},{...payload,accounts:[{...payload.accounts[0],balanceCents:123}]}]){
  p=await setup({data:bad});assert.match(p.text('cust-cash-review'),/Не вдалося/);assert.equal(p.text('store-cash'),'Немає даних');p.dom.window.close();
 }
 console.log('PASS cash review: amounts/dates, unclosed warning, unknown bank/total, no writes, manual/history preservation, logout/no-auth, owner isolation, errors and invalid accounting');
})().catch(e=>{console.error(e);process.exitCode=1;});
