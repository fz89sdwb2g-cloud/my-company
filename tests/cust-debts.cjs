const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync(require('path').join(__dirname,'../index.html'),'utf8');
const moduleCode=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(x=>x[1]).find(x=>x.includes('Reviewed CUST debt evidence.'));
const flush=()=>new Promise(r=>setImmediate(r));
const payload={version:1,asOf:'2026-12-09',checksPassed:2,entries:[{receipt:'1',debtCents:800,issued:true},{receipt:'2',debtCents:10000,issued:false}],notes:'Needs review'};
async function setup({snapshot=payload,owner='owner',recordOwner=owner,month='2026-12',manual=null,error=null}={}){
 const dom=new JSDOM('<span id="owner-client-debt-label"></span><b id="owner-client-debt"></b><b id="owner-overdue">Немає даних</b><select id="owner-month"><option>'+month+'</option></select><div id="owner-cust-debt-review"></div><p id="owner-debts-source-note">not connected</p><button id="owner-cust-debt-refresh"></button>',{url:'https://app.test',runScripts:'outside-only'});
 const w=dom.window;let callback,reads=0;
 if(manual!==null)w.localStorage.setItem('myCompanyMonthly_v1',JSON.stringify({[month]:{clientDebt:manual}}));
 const baseline=w.localStorage.getItem('myCompanyMonthly_v1');
 w.OwnerDashboard={render(){w.document.getElementById('owner-client-debt').textContent=manual===null?'Немає даних':manual+' грн';w.CustDebts?.render();}};
 w.cloud={auth:{getSession:async()=>({data:{session:owner?{user:{id:owner}}:null}}),onAuthStateChange(fn){callback=fn;}},from(table){assert.equal(table,'cust_debt_snapshots');const q={select(){return q;},eq(key,id){assert.equal(key,'user_id');assert.equal(id,owner);return q;},order(){return q;},limit(){return q;},async maybeSingle(){reads++;return {data:snapshot?{user_id:recordOwner,as_of:'2026-12-09',payload:snapshot}:null,error};}};return q;}};
 vm.runInContext(moduleCode,dom.getInternalVMContext());await flush();await flush();
 return {w,dom,baseline,readCount:()=>reads,logout(){callback('SIGNED_OUT',null);},text:id=>w.document.getElementById('owner-'+id).textContent};
}
(async()=>{
 let p=await setup();assert.match(p.text('client-debt'),/8 грн/);assert.match(p.text('cust-debt-review'),/108 грн/);assert.match(p.text('cust-debt-review'),/Не виданий/);assert.equal(p.text('overdue'),'Немає даних');assert.equal(p.w.localStorage.getItem('myCompanyMonthly_v1'),p.baseline);p.logout();assert.doesNotMatch(p.text('cust-debt-review'),/108 грн/);assert.equal(p.text('client-debt'),'Немає даних');p.dom.window.close();
 p=await setup({manual:333});assert.equal(p.text('client-debt'),'333 грн');p.dom.window.close();
 p=await setup({month:'2026-11'});assert.equal(p.text('client-debt'),'Немає даних');p.dom.window.close();
 p=await setup({owner:null});assert.equal(p.readCount(),0);p.dom.window.close();
 p=await setup({recordOwner:'other'});assert.match(p.text('cust-debt-review'),/Не вдалося/);assert.equal(p.text('client-debt'),'Немає даних');p.dom.window.close();
 p=await setup({snapshot:{...payload,entries:[payload.entries[0],payload.entries[0]]}});assert.match(p.text('cust-debt-review'),/Не вдалося/);p.dom.window.close();
 p=await setup({error:{message:'failure'}});assert.match(p.text('cust-debt-review'),/Не вдалося/);p.dom.window.close();
 console.log('PASS debt snapshots: totals, issue separation, unknown overdue, manual/history preservation, logout, no-auth, owner isolation, corrupt snapshot and network error');
})().catch(e=>{console.error(e);process.exitCode=1;});
