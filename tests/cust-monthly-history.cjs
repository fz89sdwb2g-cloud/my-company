const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const html=fs.readFileSync(__dirname+'/../index.html','utf8');
const script=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('Private monthly receipts:'));
const flush=()=>new Promise(r=>setImmediate(r));
async function setup({bad=false,error=false,defer=false}={}){
 const ids=['month','sales-label','sales','average','checks','sales-detail','gross-sales','returns-amount','returns-count'];
 const dom=new JSDOM('<select id="owner-month"><option>2026-11</option><option>2026-12</option><option>2026-10</option></select>'+ids.slice(1).map(i=>'<div id="owner-'+i+'"></div>').join('')+'<p data-cust-sales-note></p>',{url:'https://app.test',runScripts:'outside-only'});
 const w=dom.window;const RealDate=w.Date;w.Date=class extends RealDate{constructor(...args){super(...(args.length?args:['2026-12-10T04:00:00Z']));}static now(){return new RealDate('2026-12-10T04:00:00Z').getTime();}};let cb,reads=0,resolve;
 w.localStorage.setItem('myCompanyMonthly_v1','{"2026-11":{"sales":999,"profit":45}}');const saved=w.localStorage.getItem('myCompanyMonthly_v1');
 const row={user_id:bad?'other':'owner',month:'2026-11-01',period_from:'2026-11-01',period_to:'2026-11-30',location_id:'loc-01',sales_count:2,returns_count:1,gross_sales:100,returns_amount:20,net_revenue:80,average_receipt:50,currency:'UAH',data_as_of:'2026-12-09T19:00:00Z',last_business_date:'2026-11-28',complete:true,source:'CUST reviewed receipts / business_date; calendar_complete=true'};
 w.OwnerDashboard={render(){w.document.getElementById('owner-sales').textContent='manual';w.CustSales?.render();}};
 w.cloud={auth:{onAuthStateChange(c){cb=c;},getSession:async()=>({data:{session:{user:{id:'owner'}}}})},from(t){assert.equal(t,'cust_sales_snapshots');const q={select(){return q;},eq(k,v){if(k==='user_id')assert.equal(v,'owner');return q;},order(){return q;},limit(){reads++;return defer?new Promise(r=>resolve=r):Promise.resolve({data:[row],error:error?{}:null});}};return q;}};
 vm.runInContext(script,dom.getInternalVMContext());await flush();await flush();
 return {w,dom,saved,row,resolve:()=>resolve({data:[row],error:null}),logout:async()=>{cb('SIGNED_OUT',null);await flush();await flush();},text:id=>w.document.getElementById('owner-'+id).textContent};
}
(async()=>{
 let p=await setup();assert.match(p.text('sales'),/80,00/);assert.equal(p.w.CustSales.metric('2026-11','sales'),80);assert.equal(p.w.CustSales.metric('2026-11','checks'),2);assert.equal(p.w.CustSales.metric('2026-11','profit'),null);
 assert.match(p.text('cust-monthly-history'),/Завершений місяць/);assert.match(p.text('cust-monthly-history'),/складу сюди не включені/);
 p.w.document.getElementById('owner-month').value='2026-10';p.w.OwnerDashboard.render();assert.equal(p.text('sales'),'manual');
 p.w.document.getElementById('owner-month').value='2026-12';p.w.OwnerDashboard.render();assert.equal(p.text('sales'),'Немає даних');
 assert.equal(p.w.localStorage.getItem('myCompanyMonthly_v1'),p.saved);
 await p.logout();assert.doesNotMatch(p.text('cust-monthly-history'),/80,00/);assert.equal(p.w.CustSales.metric('2026-11','sales'),null);p.dom.window.close();
 for(const opts of [{bad:true},{error:true}]){p=await setup(opts);assert.match(p.text('cust-monthly-history'),/Не вдалося/);assert.equal(p.w.CustSales.metric('2026-11','sales'),null);p.dom.window.close();}
 p=await setup({defer:true});await p.logout();p.resolve();await flush();assert.doesNotMatch(p.text('cust-monthly-history'),/80,00/);p.dom.window.close();
 // Verify every inline script parses; no real keys or financial fixtures embedded by this change.
 for(const m of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g))new vm.Script(m[1]);
 console.log('PASS monthly UI: verified history, metrics, manual preservation, current-month missing state, owner mismatch, errors, logout race; inline scripts parse');
})().catch(e=>{console.error(e);process.exitCode=1;});
