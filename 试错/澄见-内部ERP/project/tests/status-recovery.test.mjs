import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/index.mjs';

async function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'chengjian-recovery-'));
 const {app,store}=createApp({allowDemoAuth:true,mergeBusiness:false,file:join(dir,'test.sqlite')});
 const server=app.listen(0,'127.0.0.1');
 await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject)});
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.db.close();rmSync(dir,{recursive:true,force:true})});
 const base='http://127.0.0.1:'+server.address().port;
 async function login(id){const r=await fetch(base+'/api/demo-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId:id})});return r.headers.get('set-cookie').split(';')[0]}
 async function request(cookie,path,method='GET',body){const r=await fetch(base+'/api'+path,{method,headers:{cookie,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});return {status:r.status,json:await r.json()}}
 const employee=await login('u3'),admin=await login('u1');
 const quote=()=>store.get('quotes','BJ202609002');
 const action=(cookie,m,r,name,extra={})=>request(cookie,`/records/${m}/${r.id}/action`,'POST',{action:name,version:r.version,...extra});
 const options=(cookie,m,r)=>request(cookie,`/records/${m}/${r.id}/status-options`);
 async function convert(){const result=await action(employee,'quotes',quote(),'convert');assert.equal(result.status,200);return store.get('sales',result.json.created)}
 const undo=(order,extra={})=>action(employee,'quotes',quote(),'restore',{target:'undo-conversion',note:'误点转单，撤回修正',linkedVersion:order.version,...extra});
 return {store,request,login,employee,admin,quote,action,options,convert,undo};
}

test('employee restores a void quote to an editable draft without preserving approval',async t=>{
 const f=await fixture(t),original=f.quote();
 assert.equal((await f.action(f.employee,'quotes',original,'cancel',{note:'误点作废'})).status,200);
 assert.equal(f.quote().status,'已作废');
 assert.equal((await f.request(f.employee,'/records/quotes/'+original.id,'PUT',f.quote())).status,409);
 const available=await f.options(f.employee,'quotes',f.quote());assert.equal(available.json.options[0].value,'草稿');
 assert.equal((await f.action(f.employee,'quotes',f.quote(),'restore',{target:'草稿',note:'恢复编辑'})).status,200);
 assert.equal(f.quote().status,'草稿');assert.equal(f.quote().approvedBy,null);assert.equal(f.quote().approvedAt,null);assert.equal(f.quote().cancelReason,null);assert.deepEqual(f.quote().items,original.items);
 assert.equal((await f.request(f.employee,'/records/quotes/'+original.id,'PUT',{...f.quote(),notes:'恢复后可以保存'})).status,200);
 const finance=await f.login('u7');assert.equal((await f.request(finance,'/records/quotes/'+original.id)).status,404);
 assert.ok(f.store.logs().some(l=>l.action==='状态恢复'&&l.changes.status.before==='已作废'&&l.changes.status.after==='草稿'&&l.changes.reason.after==='恢复编辑'));
});

test('undo conversion cancels the generated order atomically and reconversion creates one active order',async t=>{
 const f=await fixture(t);f.store.put('quotes',{...f.quote(),attachments:[{key:'fixture-only',name:'报价证明.pdf',size:10}]});
 const order=await f.convert();assert.equal((await f.undo(order)).status,200);
 assert.equal(f.quote().status,'已审批');assert.equal(f.quote().saleId,null);
 const cancelled=f.store.get('sales',order.id);assert.equal(cancelled.status,'已取消');assert.ok(cancelled.conversionVoidedAt);assert.equal(cancelled.quoteId,f.quote().id);assert.deepEqual(cancelled.items,order.items);assert.deepEqual(cancelled.attachments,order.attachments);
 assert.equal((await f.action(f.employee,'sales',cancelled,'restore',{target:'待确认',note:'不应复活旧单'})).status,409);
 const second=await f.convert();assert.notEqual(second.id,order.id);
 assert.equal(f.store.all('sales').filter(s=>s.quoteId===f.quote().id&&s.status!=='已取消').length,1);
 assert.equal((await f.action(f.employee,'quotes',f.quote(),'convert')).status,409);
 assert.equal(f.store.logs().filter(l=>l.action==='撤销转单').length,2);
});

test('sent quotes return to the actual status before conversion and legacy conversions remain recoverable',async t=>{
 const f=await fixture(t);assert.equal((await f.action(f.employee,'quotes',f.quote(),'send')).status,200);
 const sent=await f.convert();assert.equal((await f.undo(sent)).status,200);assert.equal(f.quote().status,'已发送');
 const legacy=await f.convert();const q={...f.quote()};delete q.statusBeforeConversion;f.store.put('quotes',q);
 assert.equal((await f.undo(legacy)).status,200);assert.equal(f.quote().status,'已审批');
});

test('recovery requires a reason and fresh versions for both quote and generated order',async t=>{
 const f=await fixture(t),order=await f.convert();const q=f.quote();
 assert.equal((await f.undo(order,{note:'  '})).status,400);
 assert.equal((await f.undo(order,{version:undefined})).status,409);
 assert.equal((await f.undo(order,{version:q.version-1})).status,409);
 f.store.put('sales',{...order,notes:'另一个人修改',version:order.version+1});
 assert.equal((await f.undo(order)).status,409);assert.equal(f.quote().status,'已转单');assert.equal(f.store.get('sales',order.id).status,'待确认');
});

test('read-only, out-of-scope and partial permissions cannot restore or mutate a related order',async t=>{
 const f=await fixture(t);const finance=await f.login('u7'),outsider=await f.login('u4');
 assert.equal((await f.options(finance,'quotes',f.quote())).status,403);
 assert.equal((await f.options(outsider,'quotes',f.quote())).status,404);
 assert.equal((await f.action(finance,'quotes',f.quote(),'restore',{target:'草稿',note:'无编辑权'})).status,403);
 const order=await f.convert();f.store.put('sales',{...order,ownerId:'u4'});
 const hidden=await f.options(f.employee,'quotes',f.quote());assert.deepEqual(hidden.json.related,[]);assert.deepEqual(hidden.json.options,[]);
 assert.equal((await f.undo(order)).status,409);assert.equal(f.quote().status,'已转单');
 f.store.put('sales',order);const role=f.store.get('roles','sales');f.store.put('roles',{...role,permissions:{...role.permissions,sales:['view']}});
 assert.equal((await f.undo(order)).status,409);assert.equal(f.store.get('sales',order.id).status,'待确认');
});

test('confirmed sales must be returned first and purchases block destructive rollback',async t=>{
 const f=await fixture(t),order=await f.convert();
 assert.equal((await f.action(f.employee,'sales',order,'confirm')).status,200);
 assert.equal((await f.undo(f.store.get('sales',order.id))).status,409);
 assert.equal((await f.action(f.employee,'sales',f.store.get('sales',order.id),'restore',{target:'待确认',note:'误确认'})).status,200);
 const purchase={...f.store.all('purchases')[0],id:'CG-RECOVERY-DEPENDENCY',saleId:order.id};f.store.put('purchases',purchase);
 assert.equal((await f.undo(f.store.get('sales',order.id))).status,409);
 assert.equal(f.quote().status,'已转单');assert.equal(f.store.get('sales',order.id).status,'待确认');
 f.store.put('purchases',{...purchase,status:'已取消'});
 assert.equal((await f.undo(f.store.get('sales',order.id))).status,200);
});

test('multiple linked orders prevent ambiguous conversion reversal',async t=>{
 const f=await fixture(t),order=await f.convert();f.store.put('sales',{...order,id:'XS-OTHER-REFERENCE',source:'手动创建'});
 const options=await f.options(f.employee,'quotes',f.quote());assert.match(options.json.notice,/多张/);assert.deepEqual(options.json.options,[]);
 assert.equal((await f.undo(order)).status,409);assert.equal(f.store.get('sales',order.id).status,'待确认');
});

test('mismatched quote and order links cannot cancel an unrelated order',async t=>{
 const f=await fixture(t),order=await f.convert();f.store.put('sales',{...order,quoteId:'BJ202609008'});
 const options=await f.options(f.employee,'quotes',f.quote());assert.match(options.json.notice,/关联信息不一致/);
 assert.equal((await f.undo(order)).status,409);assert.equal(f.store.get('sales',order.id).status,'待确认');assert.equal(f.quote().status,'已转单');
});

test('sales can reopen after completion or cancellation and stale actions are rejected',async t=>{
 const f=await fixture(t),id='XS202609005';const sale=()=>f.store.get('sales',id);
 assert.equal((await f.action(f.admin,'sales',sale(),'confirm')).status,200);
 assert.equal((await f.action(f.admin,'sales',sale(),'complete')).status,200);assert.ok(sale().completedAt);
 assert.equal((await f.action(f.admin,'sales',sale(),'restore',{target:'部分发货',note:'仍有部分未交付'})).status,200);assert.equal(sale().completedAt,null);
 assert.equal((await f.action(f.admin,'sales',sale(),'restore',{target:'已确认',note:'修正阶段'})).status,200);
 // This seeded order has a linked purchase, so reopening is allowed but editing
 // it as an unconfirmed order is not.
 assert.equal((await f.action(f.admin,'sales',sale(),'restore',{target:'待确认',note:'不应绕过采购依赖'})).status,409);
 assert.equal((await f.action(f.admin,'sales',sale(),'cancel',{note:'误取消示例'})).status,200);
 assert.equal((await f.action(f.admin,'sales',sale(),'restore',{target:'已确认',note:'恢复继续处理'})).status,200);
 assert.equal((await f.action(f.admin,'sales',sale(),'ship',{version:sale().version-1})).status,409);
});

test('a sales order without purchases can be restored to editable pending confirmation',async t=>{
 const f=await fixture(t),order=await f.convert();
 assert.equal((await f.action(f.employee,'sales',order,'confirm')).status,200);
 assert.equal((await f.action(f.employee,'sales',f.store.get('sales',order.id),'complete')).status,200);
 assert.equal((await f.action(f.employee,'sales',f.store.get('sales',order.id),'restore',{target:'待确认',note:'误点完成'})).status,200);
 assert.equal(f.store.get('sales',order.id).completedAt,null);
 assert.equal((await f.action(f.employee,'sales',f.store.get('sales',order.id),'cancel',{note:'误取消'})).status,200);
 assert.equal((await f.action(f.employee,'sales',f.store.get('sales',order.id),'restore',{target:'待确认',note:'恢复订单'})).status,200);
 const restored=f.store.get('sales',order.id);assert.equal(restored.cancelReason,null);
 assert.equal((await f.request(f.employee,'/records/sales/'+order.id,'PUT',{...restored,notes:'已能再次编辑'})).status,200);
});

test('status correction cannot bypass approval or jump forward to a completed state',async t=>{
 const f=await fixture(t);
 assert.equal((await f.action(f.employee,'quotes',f.quote(),'restore',{target:'草稿',note:'需要改价'})).status,200);
 assert.equal((await f.action(f.employee,'quotes',f.quote(),'restore',{target:'已审批',note:'伪造审批'})).status,409);
 assert.equal((await f.action(f.employee,'quotes',f.quote(),'approve')).status,403);
 const sale=f.store.all('sales').find(s=>s.ownerId==='u3');
 assert.equal((await f.action(f.employee,'sales',sale,'restore',{target:'已完成',note:'跳过流程'})).status,409);
});

test('a failed audit write rolls back both sides of conversion reversal',async t=>{
 const f=await fixture(t),order=await f.convert(),quote=f.quote();const original=f.store.audit;let failed=false;
 f.store.audit=entry=>{if(!failed&&entry.module==='quotes'&&entry.action==='撤销转单'){failed=true;throw new Error('simulated audit failure')}return original(entry)};
 assert.equal((await f.undo(order)).status,500);
 assert.deepEqual(f.store.get('sales',order.id),order);assert.deepEqual(f.quote(),quote);
 assert.equal(f.store.logs().filter(l=>l.action==='撤销转单').length,0);
});
