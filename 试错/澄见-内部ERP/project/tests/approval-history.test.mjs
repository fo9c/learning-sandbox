import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/index.mjs';

async function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'chengjian-approval-history-'));
 const {app,store}=createApp({allowDemoAuth:true,file:join(dir,'test.sqlite')});
 const server=app.listen(0,'127.0.0.1');
 await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject)});
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.db.close();rmSync(dir,{recursive:true,force:true})});
 const base=`http://127.0.0.1:${server.address().port}/api`,cookies={};
 for(const userId of ['u1','u2','u3','u4','u6']){
  const response=await fetch(base+'/demo-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId})});
  assert.equal(response.status,200);cookies[userId]=response.headers.get('set-cookie').split(';')[0];
 }
 const request=async(user,path,method='GET',body)=>{
  const response=await fetch(base+path,{method,headers:{cookie:cookies[user],'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  return {status:response.status,json:await response.json()};
 };
 const successful=async(...args)=>{const result=await request(...args);assert.equal(result.status,200,JSON.stringify(result.json));return result.json};
 // These are explicit records from the retired approval flow. New business
 // actions do not create approvals; retention tests must not revive that API.
 function legacyApproval(record,user,action,fromStatus,targetStatus,note,decisionNote,requestedAt,decidedAt){
  const approval={id:`${record.id}-legacy-${action}`,businessId:record.id,action,fromStatus,targetStatus,requesterId:user,requesterName:store.get('users',user).name,approverId:'u2',approverName:store.get('users','u2').name,requestedAt,note,payload:{},status:'已通过',decidedBy:'u2',decidedName:store.get('users','u2').name,decidedAt,decisionNote};
  const updated={...record,status:targetStatus,lastApproval:approval,pendingApproval:null,approverId:null,approvedBy:targetStatus==='草稿'?null:'u2',approvedAt:targetStatus==='草稿'?null:decidedAt,updatedAt:decidedAt,updatedBy:'u2',version:record.version+1};
  store.transaction(()=>{
   store.put('businessHistory',{id:`${record.id}-v${record.version}`,businessId:record.id,at:decidedAt,actor:approval.decidedName,action:`历史审批通过前的资料 · ${action}`,snapshot:record});
   store.put('businessApprovals',approval);
   store.put('business',updated);
  });
  return updated;
 }
 async function approved(user='u3'){
  const customer=await successful(user,'/records/customers','POST',{name:`审批历史客户-${user}`,ownerId:user});
  const createdAt='2026-09-15T01:00:00.000Z';
  let record={id:`YW-HISTORY-${customer.id}`,customerId:customer.id,ownerId:user,date:'2026-09-15',expiry:'2026-10-15',items:[{code:'HISTORY-1',name:'审批测试产品',unit:'个',quantity:1,price:20}],subtotal:20,discount:0,net:20,taxRate:'0',tax:0,total:20,status:'草稿',createdAt,updatedAt:createdAt,createdBy:user,updatedBy:user,version:1};
  record=legacyApproval(record,user,'submit','草稿','报价中','原报价审批说明','报价已核对','2026-09-15T02:00:00.000Z','2026-09-15T03:00:00.000Z');
  assert.equal(record.status,'报价中');
  return {customer,record};
 }
 async function remove(user,record){
  record=legacyApproval(record,user,'restore','报价中','草稿','结束测试业务，退回草稿','同意退回草稿','2026-09-15T04:00:00.000Z','2026-09-15T05:00:00.000Z');
  await successful(user,`/records/business/${record.id}`,'DELETE',{version:record.version});
  return store.get('business',record.id);
 }
 return {store,request,successful,approved,remove};
}

test('administrator retains completed approvals and customer identity after logical business and customer deletion',async t=>{
 const f=await fixture(t),{customer,record}=await f.approved();
 const before=(await f.successful('u1','/business-approvals')).find(row=>row.businessId===record.id);
 assert.equal(before.status,'已通过');assert.equal(before.recordDeleted,false);assert.equal(before.customerName,customer.name);
 const deleted=await f.remove('u3',record);assert.ok(deleted.deletedAt);
 await f.successful('u3',`/records/customers/${customer.id}`,'DELETE',{version:customer.version});
 const rows=(await f.successful('u1','/business-approvals')).filter(row=>row.businessId===record.id);
 assert.equal(rows.length,2);assert.deepEqual(new Set(rows.map(row=>row.action)),new Set(['submit','restore']));
 assert.ok(rows.every(row=>row.status==='已通过'&&row.recordDeleted===true&&row.canReview===false));
 assert.ok(rows.every(row=>row.customerName===customer.name&&row.requesterId==='u3'&&row.decidedBy==='u2'));
 assert.equal(rows.find(row=>row.action==='submit').decisionNote,'报价已核对');
 assert.equal(f.store.all('businessApprovals').filter(row=>row.businessId===record.id).length,2);
 assert.ok(f.store.all('businessHistory').some(row=>row.businessId===record.id));
 assert.ok(f.store.logs().some(row=>row.module==='business'&&row.action==='删除'&&row.object===record.id));
});

test('deleted approval history remains administrator-only without expanding employee row permissions',async t=>{
 const f=await fixture(t),{record}=await f.approved('u4');
 assert.ok((await f.successful('u4','/business-approvals')).some(row=>row.businessId===record.id));
 assert.ok(!(await f.successful('u3','/business-approvals')).some(row=>row.businessId===record.id));
 await f.remove('u4',record);
 for(const user of ['u2','u3','u4']){
  const rows=await f.successful(user,'/business-approvals');
  assert.ok(!rows.some(row=>row.businessId===record.id));
  assert.ok(!rows.some(row=>row.recordDeleted));
 }
 assert.equal((await f.request('u6','/business-approvals')).status,403);
 assert.ok((await f.successful('u1','/business-approvals')).some(row=>row.businessId===record.id&&row.recordDeleted));
});

test('retained approval history cannot reopen, inspect or approve a deleted business record',async t=>{
 const f=await fixture(t),{record}=await f.approved(),deleted=await f.remove('u3',record);
 const approvals=f.store.all('businessApprovals'),histories=f.store.all('businessHistory');
 for(const user of ['u1','u2','u3']){
  for(const suffix of ['', '/status-options', '/history'])assert.equal((await f.request(user,`/records/business/${record.id}${suffix}`)).status,404);
  for(const action of ['approve','restore','submit'])assert.equal((await f.request(user,`/records/business/${record.id}/action`,'POST',{action,version:deleted.version,note:'不能通过历史重新操作'})).status,404);
 }
 assert.deepEqual(f.store.get('business',record.id),deleted);
 assert.deepEqual(f.store.all('businessApprovals'),approvals);assert.deepEqual(f.store.all('businessHistory'),histories);
 const rows=await f.successful('u1','/business-approvals');
 assert.ok(!rows.some(row=>row.businessId===record.id&&(row.status==='待审批'||row.canReview)));
});
