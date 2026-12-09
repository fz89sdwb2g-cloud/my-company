const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),path=require('path');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const script=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('Reviewed supplier balances and entered invoices;'));
const flush=()=>new Promise(r=>setImmediate(r));
const payload={version:1,asOf:'2026-12-09',accounts:[
 {supplier:'p1',balanceCents:10000,documentBalanceCents:10000,documentCount:2,equationsChecked:true},
 {supplier:'p2',balanceCents:-3000,documentBalanceCents:-3000,documentCount:1,equationsChecked:true},
 {supplier:'p3',balanceCents:0,documentBalanceCents:-1,documentCount:1,equationsChecked:true}],
 purchasePeriods:{'2026-12':{complete:false,records:[{id:'d1',supplier:'p1',date:'2026-12-01',amountCents:2500}]}},notes:'<img src=x onerror=alert(1)>'};
async function setup({data=payload,month='2026-12',owner='owner',recordOwner=owner,error=null}={}){
 const dom=new JSDOM('<select id="owner-month"><option>'+month+'</option></select><b id="owner-overdue">Немає даних</b><button id="owner-cust-supplier-refresh"></button><div id="owner-cust-supplier-review"></div>',{url:'https://app.test',runScripts:'outside-only'});
 const w=dom.window;let active=owner,callback,reads=0;
 w.localStorage.setItem('myCompanyMonthly_v1','{"2026-12":{"clientDebt":333}}');
 w.OwnerDashboard={render(){w.CustSuppliers?.render();}};
 w.cloud={auth:{getSession:async()=>({data:{session:active?{user:{id:active}}:null}}),onAuthStateChange(cb){callback=cb;}},from(table){assert.equal(table,'cust_supplier_snapshots');let q={select(){return q;},eq(k,id){assert.equal(k,'user_id');assert.equal(id,active);return q;},order(){return q;},limit(){return q;},async maybeSingle(){reads++;return {data:data?{user_id:recordOwner,as_of:'2026-12-09',payload:data}:null,error};}};return q;}};
 vm.runInContext(script,dom.getInternalVMContext());await flush();await flush();
 return {w,dom,reads:()=>reads,text:()=>w.document.getElementById('owner-cust-supplier-review').textContent,logout:async()=>{active=null;callback('SIGNED_OUT',null);await flush();await flush();}};
}
(async()=>{
 let p=await setup();assert.match(p.text(),/додатні залишки 100 грн/);assert.match(p.text(),/окремо 30 грн/);assert.match(p.text(),/Розбіжностей.*1/);assert.match(p.text(),/2026-12: 25 грн/);assert.match(p.text(),/неповний період/);assert.equal(p.w.document.getElementById('owner-overdue').textContent,'Немає даних');assert.equal(p.w.localStorage.getItem('myCompanyMonthly_v1'),'{"2026-12":{"clientDebt":333}}');assert.equal(p.w.document.querySelector('img'),null);await p.logout();assert.doesNotMatch(p.text(),/100 грн/);p.dom.window.close();
 p=await setup({month:'2026-11'});assert.match(p.text(),/немає перевіреного підсумку накладних/);p.dom.window.close();
 p=await setup({owner:null});assert.equal(p.reads(),0);p.dom.window.close();
 p=await setup({recordOwner:'other'});assert.match(p.text(),/Не вдалося/);p.dom.window.close();
 p=await setup({error:{message:'failure'}});assert.match(p.text(),/Не вдалося/);p.dom.window.close();
 for(const bad of [{...payload,accounts:[payload.accounts[0],payload.accounts[0]]},{...payload,accounts:[{...payload.accounts[0],equationsChecked:false}]},{...payload,purchasePeriods:{'2026-12':{complete:false,records:[payload.purchasePeriods['2026-12'].records[0],payload.purchasePeriods['2026-12'].records[0]]}}}]){
  p=await setup({data:bad});assert.match(p.text(),/Не вдалося/);p.dom.window.close();
 }
 console.log('PASS supplier review: no cross-supplier netting, discrepancies, partial invoices, unknown months/overdue, no local writes, XSS, sign-out/no-auth, owner isolation and invalid data');
})().catch(e=>{console.error(e);process.exitCode=1;});
