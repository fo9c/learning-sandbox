import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/index.mjs';
import {createStore} from '../server/store.mjs';
import {migrateBusiness,migrateBusinessFlow} from '../server/business.mjs';

async function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'chengjian-business-'));
 const {app,store}=createApp({allowDemoAuth:true,file:join(dir,'test.sqlite')});
 const server=app.listen(0,'127.0.0.1');
 await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject)});
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.db.close();rmSync(dir,{recursive:true,force:true})});
 const base='http://127.0.0.1:'+server.address().port,cookies={};
 for(const id of ['u1','u2','u3','u4','u5','u6','u7']){
  const response=await fetch(base+'/api/demo-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId:id})});
  cookies[id]=response.headers.get('set-cookie').split(';')[0];
 }
 const req=async(user,path,method='GET',body)=>{const r=await fetch(base+'/api'+path,{method,headers:{cookie:cookies[user],'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});return {status:r.status,json:await r.json()}};
 const action=(user,r,action,extra={})=>req(user,`/records/business/${r.id}/action`,'POST',{action,version:r.version,...extra});
 async function create(user='u3'){
  const original=store.get('quotes','BJ202609002');
  const result=await req(user,'/records/business','POST',{...original,status:'已完成',approvedBy:user,pendingApproval:{approverId:user}});
  assert.equal(result.status,200);assert.equal(result.json.status,'草稿');assert.equal(result.json.approvedBy,undefined);assert.equal(result.json.pendingApproval,undefined);
  return result.json;
 }
 async function progress(r,kind,extra={},user='u3'){
  const result=await action(user,r,kind,extra);assert.equal(result.status,200,JSON.stringify(result.json));assert.equal(result.json.record.pendingApproval,null);return result.json.record;
 }
 const quoted=async()=>progress(await create(),'submit');
 return {dir,store,req,action,create,quoted,progress};
}

test('migration merges only linked pairs, preserves original snapshots, and normalizes live records once',async t=>{
 const f=await fixture(t);assert.equal(f.store.all('business').length,13);
 const linked=f.store.get('business','YW-BJ202609003');assert.equal(linked.status,'履约中');assert.equal(linked.legacySources.length,2);assert.equal(linked.date,'2026-09-04');assert.equal(linked.dealDate,'2026-09-06');
 assert.ok(f.store.all('business').every(r=>!['待审批','已成交'].includes(r.status)&&!r.pendingApproval));
 const before=f.store.all('business'),events=f.store.all('businessEvents');migrateBusiness(f.store,join(f.dir,'backups'));
 assert.deepEqual(f.store.all('business'),before);assert.deepEqual(f.store.all('businessEvents'),events);
 const merge=JSON.parse(f.store.db.prepare("SELECT value FROM meta WHERE key='businessMerge'").get().value);
 const backup=createStore(merge.backup);assert.equal(backup.all('sales').length,6);assert.equal(backup.all('business').length,0);backup.db.close();
 const boot=(await f.req('u1','/bootstrap')).json;assert.ok(boot.schemas.business);assert.equal(boot.schemas.quotes,undefined);assert.equal(boot.records.sales,undefined);assert.equal(boot.records.business.length,13);
 assert.equal((await f.req('u1','/records/quotes','POST',{})).status,409);
 assert.equal((await f.req('u1','/records/sales/XS202609001/action','POST',{action:'complete'})).status,409);
});

test('employee directly progresses one ID through quotation, fulfilment and completion with no approvals or sales records',async t=>{
 const f=await fixture(t),salesCount=f.store.all('sales').length,approvalCount=f.store.all('businessApprovals').length;
 let r=await f.create();const id=r.id;
 assert.equal((await f.action('u3',r,'deal')).status,409);
 r=await f.progress(r,'submit');assert.equal(r.status,'报价中');assert.equal(r.quotedBy,'u3');assert.ok(r.quotedAt);assert.equal(r.approvedBy,undefined);
 assert.equal((await f.action('u2',r,'approve')).status,409);
 assert.equal((await f.action('u3',r,'deal',{dealDate:'2026-09-16',dueDate:'2026-09-15'})).status,400);
 r=await f.progress(r,'deal',{dealDate:'2026-09-16',dueDate:'2026-10-01'});assert.equal(r.status,'履约中');assert.equal(r.id,id);
 assert.equal((await f.action('u3',r,'fulfil')).status,409);
 r=await f.progress(r,'complete');assert.equal(r.status,'已完成');assert.equal(r.dueDate,'2026-10-01');assert.ok(r.completedAt);
 assert.equal(f.store.all('sales').length,salesCount);assert.equal(f.store.all('businessApprovals').length,approvalCount);
 assert.equal((await f.req('u3','/records/business/'+id,'PUT',r)).status,409);
 const history=(await f.req('u3',`/records/business/${id}/history`)).json;
 assert.ok(history.some(h=>h.snapshot.status==='报价中'));assert.ok(history.some(h=>h.snapshot.status==='履约中'));
});

test('void, restore and revision require reasons and fresh versions; signed quotation resets while old prices remain in history',async t=>{
 const f=await fixture(t);let r=await f.quoted(),old=r;
 assert.equal((await f.action('u3',r,'void')).status,400);
 r=await f.progress(r,'void',{note:'客户不再需要原报价'});assert.equal(r.status,'已作废');
 assert.equal((await f.action('u3',old,'restore',{note:'旧版本'})).status,409);
 r=await f.progress(r,'restore',{note:'重新报价'});assert.equal(r.status,'草稿');assert.equal(r.quotedBy,null);assert.equal(r.approvedBy,null);
 const price=r.items[0].price;r=(await f.req('u3',`/records/business/${r.id}`,'PUT',{...r,items:r.items.map(i=>({...i,price:99}))})).json;
 assert.equal(r.items[0].price,99);
 const history=(await f.req('u3',`/records/business/${r.id}/history`)).json;assert.ok(history.some(h=>h.snapshot.items[0].price===price));
 assert.equal((await f.action('u3',r,'deal')).status,409);
});

test('history and direct transitions obey row and field permissions; read-only and financial accounts cannot mutate',async t=>{
 const f=await fixture(t),r=await f.quoted();
 const financial=(await f.req('u7','/records/business/YW-BJ202609002/history')).json;
 assert.ok(Array.isArray(financial));assert.ok(financial.every(h=>h.snapshot.address===undefined&&h.snapshot.payment!==undefined&&h.snapshot.attachments===undefined));
 assert.equal((await f.req('u6',`/records/business/${r.id}/history`)).status,404);
 assert.equal((await f.req('u3','/records/business/YW-BJ202609004/history')).status,404);
 assert.notEqual((await f.action('u7',r,'void',{note:'无权限'})).status,200);
 const user=f.store.get('users','u3');f.store.put('users',{...user,hidden:['amount']});
 const masked=(await f.req('u3',`/records/business/${r.id}/history`)).json;
 assert.ok(masked.every(h=>h.snapshot.items===undefined&&h.snapshot.total===undefined));assert.equal((await f.action('u3',r,'void',{note:'金额受限'})).status,409);
 f.store.put('users',{...user,customerAccess:'read'});
 assert.equal((await f.req('u3',`/records/business/${r.id}`)).status,200);
 assert.equal((await f.action('u3',r,'void',{note:'只读不可改'})).status,409);
});

test('active historical purchases still prevent cancellation, deletion and editable rollback',async t=>{
 const f=await fixture(t),r=f.store.get('business','YW-BJ202609003');
 const info=(await f.req('u1',`/records/business/${r.id}/status-options`)).json;
 assert.ok(info.notice.includes('采购'));assert.ok(!info.options.some(o=>['restore','cancel'].includes(o.action)));
 assert.equal((await f.action('u1',r,'restore',{note:'测试关联限制'})).status,409);
});

test('failed direct stage audit write rolls back record, history and events; delete remains version checked',async t=>{
 const f=await fixture(t),r=await f.create(),history=f.store.all('businessHistory').length,events=f.store.all('businessEvents').length;
 f.store.db.exec("CREATE TRIGGER fail_business_audit BEFORE INSERT ON audit WHEN json_extract(NEW.payload,'$.action')='开始报价' BEGIN SELECT RAISE(ABORT,'test audit failure'); END;");
 assert.equal((await f.action('u3',r,'submit')).status,500);assert.equal(f.store.get('business',r.id).status,'草稿');assert.equal(f.store.all('businessHistory').length,history);assert.equal(f.store.all('businessEvents').length,events);
 assert.equal((await f.req('u1',`/records/business/${r.id}`,'DELETE',{version:0})).status,409);
 assert.equal((await f.req('u1',`/records/business/${r.id}`,'DELETE',{version:r.version})).status,200);
});

test('cancelled or completed deals reopen directly to fulfilment, and supplier purchases remain independent',async t=>{
 const f=await fixture(t);let r=await f.quoted();r=await f.progress(r,'deal',{dealDate:'2026-09-16',dueDate:'2026-09-25'});
 r=await f.progress(r,'cancel',{note:'客户暂停'});assert.equal(r.status,'已取消');
 r=await f.progress(r,'reopen',{note:'客户重新确认'});assert.equal(r.status,'履约中');
 r=await f.progress(r,'complete');assert.equal(r.status,'已完成');
 r=await f.progress(r,'reopen',{note:'增加补充交付'});assert.equal(r.status,'履约中');assert.equal(r.completedAt,null);
 const purchase=f.store.all('purchases')[4];const result=await f.req('u1','/records/purchases','POST',purchase);
 assert.equal(result.status,200);assert.equal(result.json.source,'独立采购');assert.equal(result.json.saleId,undefined);
});

test('supervisors and employees need no manager; forged approvals and target stages are ignored while quotations remain editable',async t=>{
 const f=await fixture(t),owner=f.store.get('users','u3');f.store.put('users',{...owner,managerId:''});
 let r=await f.create();
 const options=(await f.req('u3',`/records/business/${r.id}/status-options`)).json;
 assert.equal(options.pending,null);assert.ok(options.options.every(o=>o.requiresApproval===false));
 r=await f.progress(r,'submit',{approverId:'u3',targetStatus:'已完成',pendingApproval:{approverId:'u3'},approvedBy:'u3'});
 assert.equal(r.status,'报价中');assert.equal(r.approvedBy,undefined);assert.equal(r.pendingApproval,null);
 const changed=await f.req('u3',`/records/business/${r.id}`,'PUT',{version:r.version,notes:'报价中直接修改',status:'已完成'});assert.equal(changed.status,200);assert.equal(changed.json.status,'报价中');assert.equal(changed.json.notes,'报价中直接修改');r=changed.json;
 f.store.put('users',owner);f.store.put('users',{...f.store.get('users','u2'),managerId:''});
 let supervisor=await f.create('u2');supervisor=await f.progress(supervisor,'submit',{},'u2');assert.equal(supervisor.status,'报价中');assert.equal(supervisor.quotedBy,'u2');
 r=await f.progress(r,'restore',{note:'员工直接返回编辑'});assert.equal(r.status,'草稿');
 const updated=await f.req('u3',`/records/business/${r.id}`,'PUT',{version:r.version,notes:'退回后可改',status:'已完成',pendingApproval:{approverId:'u3'}});
 assert.equal(updated.status,200);assert.equal(updated.json.status,'草稿');assert.equal(updated.json.pendingApproval,null);
});

test('flow migration backs up pending stages, restores each original stage and preserves history idempotently',async t=>{
 const f=await fixture(t),draft=await f.create(),at='2026-09-20T00:00:00.000Z';
 const pending={id:'old-a1',businessId:draft.id,action:'submit',fromStatus:'草稿',targetStatus:'报价中',status:'待审批',requesterId:'u3',requesterName:'陈嘉宁',approverId:'u2',approverName:'沈亦舟',requestedAt:at,note:'旧流程待批说明',payload:{}};
 const old={...draft,status:'待审批',pendingApproval:pending,updatedAt:at,version:2};f.store.put('business',old);f.store.put('businessApprovals',pending);
 const oldDeal={...draft,id:'YW-old-deal',status:'已成交',dealDate:'2026-09-20',dueDate:'2026-10-10',version:5};f.store.put('business',oldDeal);
 f.store.put('businessApprovals',{id:'finished-old',businessId:oldDeal.id,status:'已通过',action:'deal',fromStatus:'报价中',targetStatus:'已成交',requesterId:'u3',decidedBy:'u2',requestedAt:at,decidedAt:at});
 for(const [i,status] of ['报价中','履约中','已完成'].entries()){
  const id='YW-old-pending-'+i,a={...pending,id:'old-a-'+i,businessId:id,action:'restore',fromStatus:status,targetStatus:'草稿'};
  f.store.put('business',{...draft,id,status,pendingApproval:a,version:2});f.store.put('businessApprovals',a);
 }
 const mismatched={...pending,id:'old-mismatched',businessId:'YW-old-mismatched',action:'complete',fromStatus:'已成交',targetStatus:'已完成'};
 f.store.put('business',{...draft,id:mismatched.businessId,status:'已完成',pendingApproval:mismatched,version:2});f.store.put('businessApprovals',mismatched);
 f.store.db.prepare("DELETE FROM meta WHERE key='businessFlowFourStage'").run();
 migrateBusinessFlow(f.store,join(f.dir,'backups'));
 const after=f.store.get('business',draft.id),deal=f.store.get('business','YW-old-deal');
 assert.equal(after.status,'草稿');assert.equal(after.pendingApproval,null);assert.equal(after.version,3);
 assert.equal(deal.status,'履约中');assert.equal(deal.dealDate,oldDeal.dealDate);assert.equal(deal.version,6);
 const approval=f.store.get('businessApprovals',pending.id);assert.equal(approval.status,'已撤回');assert.equal(approval.closedByFlowChange,true);assert.ok(approval.decisionNote.includes('流程调整'));assert.equal(after.lastApproval.id,pending.id);
 for(const [i,status] of ['报价中','履约中','已完成'].entries()){const r=f.store.get('business','YW-old-pending-'+i);assert.equal(r.status,status);assert.equal(r.pendingApproval,null);assert.equal(r.lastApproval.status,'已撤回');}
 assert.equal(f.store.get('business','YW-old-mismatched').status,'履约中');
 assert.equal(f.store.get('businessApprovals','finished-old').status,'已通过');
 assert.equal(f.store.get('businessHistory',draft.id+'-v2').snapshot.status,'待审批');
 assert.equal(f.store.get('businessHistory','YW-old-deal-v5').snapshot.status,'已成交');
 const meta=JSON.parse(f.store.db.prepare("SELECT value FROM meta WHERE key='businessFlowFourStage'").get().value);assert.ok(existsSync(meta.backup));
 const backup=createStore(meta.backup);assert.equal(backup.get('business',draft.id).status,'待审批');assert.equal(backup.get('businessApprovals',pending.id).status,'待审批');backup.db.close();
 const before=f.store.all('business'),events=f.store.all('businessEvents');migrateBusinessFlow(f.store,join(f.dir,'backups'));
 assert.deepEqual(f.store.all('business'),before);assert.deepEqual(f.store.all('businessEvents'),events);
 const queue=(await f.req('u2','/business-approvals')).json.filter(a=>a.businessId===draft.id);
 assert.ok(queue.some(a=>a.status==='已撤回'));assert.ok(queue.every(a=>!a.canReview&&a.status!=='待审批'));
});

test('historical approval queue remains field masked and unavailable to no-access accounts',async t=>{
 const f=await fixture(t),r=await f.create();
 f.store.put('businessApprovals',{id:'historical-safe',businessId:r.id,status:'已通过',action:'submit',requesterId:'u3',requestedAt:'2026-09-15T00:00:00.000Z',decidedAt:'2026-09-15T01:00:00.000Z',note:'内部测试敏感说明',decisionNote:'内部审批备注'});
 f.store.put('users',{...f.store.get('users','u2'),hidden:['notes']});
 const queue=await f.req('u2','/business-approvals');assert.equal(queue.status,200);
 assert.ok(!JSON.stringify(queue.json).includes('内部测试敏感说明'));assert.ok(!JSON.stringify(queue.json).includes('内部审批备注'));
 assert.equal((await f.req('u6','/business-approvals')).status,403);
});

test('flow migration rolls back pending decisions, live records, history, events and migration marker if auditing fails',async t=>{
 const f=await fixture(t),draft=await f.create();
 const approval={id:'flow-failure',businessId:draft.id,status:'待审批',action:'submit',fromStatus:'草稿',targetStatus:'报价中',requesterId:'u3',requestedAt:draft.createdAt};
 const old={...draft,status:'待审批',pendingApproval:approval};f.store.put('business',old);f.store.put('businessApprovals',approval);
 f.store.db.prepare("DELETE FROM meta WHERE key='businessFlowFourStage'").run();
 const histories=f.store.all('businessHistory'),events=f.store.all('businessEvents');
 f.store.db.exec("CREATE TRIGGER fail_flow_audit BEFORE INSERT ON audit WHEN json_extract(NEW.payload,'$.action')='调整为四阶段流程' BEGIN SELECT RAISE(ABORT,'migration audit failure'); END;");
 assert.throws(()=>migrateBusinessFlow(f.store,join(f.dir,'backups')),/migration audit failure/);
 assert.deepEqual(f.store.get('business',draft.id),old);assert.deepEqual(f.store.get('businessApprovals',approval.id),approval);
 assert.deepEqual(f.store.all('businessHistory'),histories);assert.deepEqual(f.store.all('businessEvents'),events);
 assert.equal(f.store.db.prepare("SELECT value FROM meta WHERE key='businessFlowFourStage'").get(),undefined);
});

test('each stage has grouped controls and rollback can select any earlier stage with required reason',async t=>{
 const f=await fixture(t);let r=await f.create();
 const opts=async()=> (await f.req('u3',`/records/business/${r.id}/status-options`)).json;
 let info=await opts();assert.deepEqual(info.options.map(o=>o.actionGroup),['forward','void']);assert.ok(info.editableFields.includes('items'));
 r=await f.progress(r,'submit');info=await opts();assert.deepEqual(info.options.map(o=>o.actionGroup),['forward','void','rollback']);assert.deepEqual(info.options.at(-1).targets,[{value:'草稿',label:'草稿'}]);
 r=await f.progress(r,'deal',{dealDate:'2026-09-16',dueDate:'2026-10-01'});info=await opts();assert.deepEqual(info.options.at(-1).targets.map(t=>t.value),['草稿','报价中']);assert.deepEqual(info.editableFields,['contactId','deliveryMethod','address','notes']);
 assert.equal((await f.action('u3',r,'rollback',{targetStage:'报价中'})).status,400);
 assert.equal((await f.action('u3',r,'rollback',{targetStage:'已完成',note:'不可通过回退跳阶段'})).status,409);
 const before=r;r=await f.progress(r,'rollback',{targetStage:'报价中',note:'客户重新确认价格'});assert.equal(r.status,'报价中');assert.equal(r.dealDate,'2026-09-16');assert.equal(r.dueDate,'2026-10-01');assert.equal(r.completedAt,null);assert.equal(r.statusChangeReason,'客户重新确认价格');
 assert.equal(f.store.get('businessHistory',r.id+'-v'+before.version).snapshot.dealDate,'2026-09-16');
 r=await f.progress(r,'deal',{dealDate:'2026-09-18',dueDate:'2026-10-03'});r=await f.progress(r,'complete');info=await opts();assert.deepEqual(info.options.map(o=>o.actionGroup),['void','rollback']);assert.deepEqual(info.options.at(-1).targets.map(t=>t.value),['草稿','报价中','履约中']);assert.deepEqual(info.editableFields,[]);
 r=await f.progress(r,'rollback',{targetStage:'履约中',note:'仍需补充交付'});assert.equal(r.completedAt,null);assert.equal(r.dealDate,'2026-09-18');assert.equal(r.dueDate,'2026-10-03');
 r=await f.progress(r,'rollback',{targetStage:'草稿',note:'需求重做'});assert.equal(r.status,'草稿');assert.equal(r.quotedAt,null);assert.equal(r.dealDate,'2026-09-18');assert.equal(r.dueDate,'2026-10-03');
 const events=f.store.all('businessEvents').filter(e=>e.businessId===r.id);assert.ok(events.some(e=>e.action==='回退至报价中'));assert.ok(events.some(e=>e.action==='回退至履约中'));
});

test('missing deal information can be supplied in the forward action without leaving quotation or generating false data',async t=>{
 const f=await fixture(t);let r=await f.quoted();r={...r,contactId:'',address:'',deliveryMethod:''};f.store.put('business',r);
 const missing=await f.action('u3',r,'deal',{dealDate:'2026-09-16',dueDate:'2026-10-01'});
 assert.equal(missing.status,400);assert.equal(missing.json.needsInformation,true);assert.deepEqual(new Set(missing.json.missingFields),new Set(['contactId','address','deliveryMethod']));assert.ok(missing.json.fieldErrors.address);assert.ok(!missing.json.error.includes('退回草稿'));assert.deepEqual(f.store.get('business',r.id),r);
 const contact=f.store.all('contacts').find(c=>!c.deletedAt&&c.customerId===r.customerId);
 const wrong=f.store.all('contacts').find(c=>!c.deletedAt&&c.customerId!==r.customerId);
 assert.equal((await f.action('u3',r,'deal',{contactId:wrong.id,address:'真实收货地址',deliveryMethod:'快递',dealDate:'2026-09-16',dueDate:'2026-10-01'})).status,400);
 r=await f.progress(r,'deal',{contactId:contact.id,address:'客户提供的收货地址',deliveryMethod:'快递',dealDate:'2026-09-16',dueDate:'2026-10-01'});assert.equal(r.status,'履约中');assert.equal(r.address,'客户提供的收货地址');assert.equal(r.contactId,contact.id);
 const original=r;r={...r,address:'',dueDate:''};f.store.put('business',r);
 const incomplete=await f.action('u3',r,'complete');assert.equal(incomplete.status,400);assert.deepEqual(new Set(incomplete.json.missingFields),new Set(['address','dueDate']));assert.equal(f.store.get('business',r.id).completedAt,null);
 r=await f.progress(r,'complete',{address:original.address,dueDate:'2026-10-02'});assert.equal(r.status,'已完成');assert.equal(r.address,original.address);assert.equal(r.dueDate,'2026-10-02');
});

test('rollback never requires missing fulfilment information and follow-up edits are available in the selected stage',async t=>{
 const f=await fixture(t);let r=await f.quoted();r=await f.progress(r,'deal',{dealDate:'2026-09-16',dueDate:'2026-10-01'});r=await f.progress(r,'complete');r={...r,address:'',contactId:'',deliveryMethod:'',dealDate:'',dueDate:''};f.store.put('business',r);
 r=await f.progress(r,'rollback',{targetStage:'履约中',note:'修正历史单据缺项'});assert.equal(r.status,'履约中');assert.equal(r.address,'');assert.equal(r.completedAt,null);
 const fixed=await f.req('u3',`/records/business/${r.id}`,'PUT',{version:r.version,address:'确认后的地址',notes:'已与客户核对'});assert.equal(fixed.status,200);r=fixed.json;assert.equal(r.address,'确认后的地址');assert.equal(r.dealDate,'');
 assert.equal((await f.req('u3',`/records/business/${r.id}`,'PUT',{version:r.version,items:r.items.map(i=>({...i,price:42}))})).status,409);
 r=await f.progress(r,'rollback',{targetStage:'报价中',note:'修正产品报价'});
 const edited=await f.req('u3',`/records/business/${r.id}`,'PUT',{version:r.version,items:r.items.map(i=>({...i,price:42}))});assert.equal(edited.status,200);assert.equal(edited.json.status,'报价中');assert.equal(edited.json.items[0].price,42);
});

test('completed purchase links no longer block rollback or void, while active purchase links protect earlier editable stages',async t=>{
 const f=await fixture(t);let r=await f.quoted();r=await f.progress(r,'deal',{dealDate:'2026-09-16',dueDate:'2026-10-01'});r=await f.progress(r,'complete');
 r={...r,legacySources:[{module:'sales',id:'XS-test-linked'}]};f.store.put('business',r);
 f.store.put('purchases',{id:'CG-test-linked',saleId:'XS-test-linked',status:'部分到货',version:1});
 let info=(await f.req('u3',`/records/business/${r.id}/status-options`)).json;assert.deepEqual(info.options.map(o=>o.action),['rollback']);assert.deepEqual(info.options[0].targets.map(t=>t.value),['履约中']);
 assert.equal((await f.action('u3',r,'rollback',{targetStage:'报价中',note:'有活动采购不可改报价'})).status,409);
 r=await f.progress(r,'rollback',{targetStage:'履约中',note:'补交付不会改变采购依据'});assert.equal(r.status,'履约中');
 f.store.put('purchases',{...f.store.get('purchases','CG-test-linked'),status:'已完成'});
 info=(await f.req('u3',`/records/business/${r.id}/status-options`)).json;assert.equal(info.notice,'');assert.ok(info.options.some(o=>o.action==='void'));
 r=await f.progress(r,'rollback',{targetStage:'草稿',note:'采购已完成，可以修正业务资料'});
 assert.equal((await f.req('u3',`/records/business/${r.id}`,'DELETE',{version:r.version})).status,409);
 r=await f.progress(r,'void',{note:'历史采购保留，业务作废'});assert.equal(r.status,'已作废');
});

test('rollback checks current version and permissions and its audit failure rolls back all history and events',async t=>{
 const f=await fixture(t);const r=await f.quoted(),histories=f.store.all('businessHistory'),events=f.store.all('businessEvents');
 assert.equal((await f.action('u3',{...r,version:r.version-1},'rollback',{targetStage:'草稿',note:'旧版本'})).status,409);
 f.store.put('users',{...f.store.get('users','u3'),customerAccess:'read'});assert.equal((await f.action('u3',r,'rollback',{targetStage:'草稿',note:'只读账号'})).status,409);
 f.store.put('users',{...f.store.get('users','u3'),customerAccess:'full'});
 f.store.db.exec("CREATE TRIGGER fail_rollback_audit BEFORE INSERT ON audit WHEN json_extract(NEW.payload,'$.action')='回退至草稿' BEGIN SELECT RAISE(ABORT,'rollback audit failure'); END;");
 assert.equal((await f.action('u3',r,'rollback',{targetStage:'草稿',note:'需要改产品'})).status,500);
 assert.deepEqual(f.store.get('business',r.id),r);assert.deepEqual(f.store.all('businessHistory'),histories);assert.deepEqual(f.store.all('businessEvents'),events);
});

test('voided business uses one recovery control and never offers direct completion or duplicate legacy buttons',async t=>{
 const f=await fixture(t);let r=await f.quoted();r=await f.progress(r,'void',{note:'暂停报价'});
 const info=(await f.req('u3',`/records/business/${r.id}/status-options`)).json;assert.deepEqual(info.options.map(o=>o.action),['rollback']);assert.deepEqual(info.options[0].targets.map(t=>t.value),['草稿','报价中']);
 assert.equal((await f.action('u3',r,'rollback',{targetStage:'已完成',note:'不能通过恢复直接完成'})).status,409);
 r=await f.progress(r,'rollback',{targetStage:'报价中',note:'客户恢复询价'});assert.equal(r.status,'报价中');assert.equal(r.cancelReason,null);
});

test('quote expiry remains optional and validation reports real invalid dates without forcing unnecessary rollback',async t=>{
 const f=await fixture(t);let r=await f.create();r={...r,expiry:''};f.store.put('business',r);
 const draftInfo=(await f.req('u3',`/records/business/${r.id}/status-options`)).json;assert.equal(draftInfo.dataIssues.expiry,undefined);
 r=await f.progress(r,'submit');assert.equal(r.expiry,'');
 const invalid=await f.action('u3',r,'deal',{dealDate:'2026-02-30',dueDate:'2026-02-31'});assert.equal(invalid.status,400);assert.equal(invalid.json.needsInformation,true);assert.ok(invalid.json.fieldErrors.dealDate);assert.ok(invalid.json.fieldErrors.dueDate);
 r=await f.progress(r,'rollback',{targetStage:'草稿',note:'调整报价信息'});
 assert.equal((await f.action('u3',r,'submit',{expiry:'2026-02-30'})).status,400);
 r=await f.progress(r,'submit',{expiry:'2026-11-01'});assert.equal(r.expiry,'2026-11-01');
});

test('terminal recovery is capped at its last proven stage and cannot skip a quotation or deal',async t=>{
 const f=await fixture(t);let r=await f.create();r=await f.progress(r,'void',{note:'刚创建的需求不再推进'});
 const info=async()=> (await f.req('u3',`/records/business/${r.id}/status-options`)).json;
 assert.equal(r.terminalFromStatus,'草稿');assert.deepEqual((await info()).options[0].targets.map(t=>t.value),['草稿']);
 assert.equal((await f.action('u3',r,'rollback',{targetStage:'履约中',note:'不能绕过成交'})).status,409);
 r=await f.progress(r,'rollback',{targetStage:'草稿',note:'重新整理需求'});assert.equal(r.terminalFromStatus,null);
 r=await f.progress(r,'submit');r=await f.progress(r,'deal',{dealDate:'2026-09-16',dueDate:'2026-10-01'});r=await f.progress(r,'complete');r=await f.progress(r,'void',{note:'完成记录需纠正'});
 assert.equal(r.terminalFromStatus,'已完成');assert.deepEqual((await info()).options[0].targets.map(t=>t.value),['草稿','报价中','履约中']);
 assert.equal((await f.action('u3',r,'rollback',{targetStage:'已完成',note:'不能跳过完成确认'})).status,409);
 r={...r,terminalFromStatus:undefined};f.store.put('business',r);assert.deepEqual((await info()).options[0].targets.map(t=>t.value),['草稿','报价中','履约中']);
 const unknown={...r,id:'YW-terminal-without-history',version:1};f.store.put('business',unknown);
 const unknownInfo=(await f.req('u3',`/records/business/${unknown.id}/status-options`)).json;assert.deepEqual(unknownInfo.options[0].targets.map(t=>t.value),['草稿']);
});
