import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/index.mjs';
import {businessTimeline,saveBusinessEvent} from '../server/business-timeline.mjs';

async function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'chengjian-timeline-'));
 const {app,store}=createApp({allowDemoAuth:true,file:join(dir,'test.sqlite')});
 const server=app.listen(0,'127.0.0.1');
 await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject)});
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.db.close();rmSync(dir,{recursive:true,force:true})});
 const base='http://127.0.0.1:'+server.address().port,cookies={};
 for(const id of ['u1','u2','u3','u4','u6']){
  const result=await fetch(base+'/api/demo-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId:id})});
  cookies[id]=result.headers.get('set-cookie').split(';')[0];
 }
 const req=async(user,path,method='GET',body)=>{
  const response=await fetch(base+'/api'+path,{method,headers:{cookie:cookies[user],'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
  return {status:response.status,json:await response.json()};
 };
 const action=(user,r,action,extra={})=>req(user,`/records/business/${r.id}/action`,'POST',{action,version:r.version,...extra});
 const create=async(user='u3')=>{
  const response=await req(user,'/records/business','POST',{...store.get('quotes','BJ202609002'),discount:0,notes:'Sensitive record notes',items:[{code:'P1',name:'产品一',unit:'件',quantity:3,price:100,notes:'Sensitive product notes'}]});
  assert.equal(response.status,200,JSON.stringify(response.json));return response.json;
 };
 const timeline=(user,r)=>req(user,`/records/business/${r.id}/timeline`);
 return {store,req,action,create,timeline};
}

test('new business timeline begins at real creation and keeps edits in the same draft segment',async t=>{
 const f=await fixture(t);let r=await f.create();
 const first=(await f.timeline('u3',r)).json;
 assert.equal(first.coverage.complete,true);assert.equal(first.coverage.inferred,false);
 assert.equal(first.segments.length,1);assert.equal(first.segments[0].status,'草稿');
 assert.equal(first.segments[0].startAt,r.createdAt);assert.equal(first.segments[0].current,true);
 assert.equal(first.events[0].actorId,'u3');assert.equal(first.events[0].snapshot.version,1);
 r=(await f.req('u3',`/records/business/${r.id}`,'PUT',{...r,notes:'Second version'})).json;
 const result=(await f.timeline('u3',r)).json;
 assert.equal(result.coverage.complete,true);assert.equal(result.segments.length,1);
 assert.deepEqual(result.events.map(e=>e.snapshot.version),[1,2]);
 assert.equal(result.events[0].snapshot.notes,'Sensitive record notes');assert.equal(result.events[1].snapshot.notes,'Second version');
 assert.equal(result.events[1].actorId,'u3');assert.equal(result.events[1].kind,'edit');
});

test('employee directly creates the four-stage timeline with no approval phase or fabricated approver',async t=>{
 const f=await fixture(t);let r=await f.create();
 r=(await f.action('u3',r,'submit',{note:'Quote ready'})).json.record;
 let result=(await f.timeline('u3',r)).json;
 assert.deepEqual(result.segments.map(s=>s.status),['草稿','报价中']);
 assert.equal(result.events.at(-1).approval,undefined);assert.equal(result.events.at(-1).actorId,'u3');
 assert.equal(result.events.at(-1).snapshot.approvedBy,undefined);assert.equal(result.events.at(-1).snapshot.quotedBy,'u3');
 r=(await f.action('u3',r,'deal',{dealDate:'2026-09-16',dueDate:'2026-10-10',note:'Confirm delivery'})).json.record;
 result=(await f.timeline('u3',r)).json;
 assert.deepEqual(result.segments.map(s=>s.status),['草稿','报价中','履约中']);
 assert.equal(result.events.at(-1).snapshot.status,'履约中');assert.equal(result.events.at(-1).snapshot.dealDate,'2026-09-16');
 r=(await f.action('u3',r,'complete',{note:'Delivery completed'})).json.record;
 result=(await f.timeline('u3',r)).json;
 assert.deepEqual(result.segments.map(s=>s.status),['草稿','报价中','履约中','已完成']);
 assert.equal(result.events.at(-1).actorId,'u3');assert.equal(result.events.at(-1).note,'Delivery completed');
 assert.ok(result.events.every(e=>e.approval===undefined));
 assert.equal(result.coverage.complete,true);
});

test('business attachment upload records its resulting version in the timeline transaction',async t=>{
 const f=await fixture(t),r=await f.create();
 const result=await f.req('u1','/upload','POST',{module:'business',id:r.id,version:r.version,name:'报价说明.txt',content:Buffer.from('attachment timeline check').toString('base64')});
 assert.equal(result.status,200);
 const info=(await f.timeline('u1',r)).json;
 assert.equal(info.coverage.complete,true);
 assert.deepEqual(info.events.map(e=>e.snapshot.version),[1,2]);
 assert.equal(info.events.at(-1).action,'上传附件');
 assert.equal(info.events.at(-1).actorId,'u1');
 assert.equal(info.events.at(-1).snapshot.attachments.at(-1).name,'报价说明.txt');
 assert.equal((info.events[0].snapshot.attachments||[]).length,0);
 assert.ok((await f.timeline('u3',r)).json.events.every(e=>e.snapshot.attachments===undefined));
});

test('finished states continue to the next transition or observation time, and restore opens a new draft segment',async t=>{
 const f=await fixture(t);let r=await f.create('u1');
 r=(await f.action('u1',r,'submit')).json.record;
 r=(await f.action('u1',r,'void',{note:'Obsolete quotation'})).json.record;
 let result=(await f.timeline('u1',r)).json;
 assert.deepEqual(result.segments.map(s=>s.status),['草稿','报价中','已作废']);
 const terminal=result.segments.at(-1);
 assert.equal(terminal.terminal,true);assert.equal(terminal.endAt,result.asOf);
 assert.equal(terminal.durationMs,Date.parse(result.asOf)-Date.parse(terminal.startAt));
 r=(await f.action('u1',r,'restore',{note:'Reprice for customer'})).json.record;
 result=(await f.timeline('u1',r)).json;
 assert.deepEqual(result.segments.map(s=>s.status),['草稿','报价中','已作废','草稿']);
 assert.notEqual(result.segments[0].id,result.segments.at(-1).id);
 assert.equal(result.segments[2].endAt,result.segments[3].startAt);
 assert.equal(result.segments[2].durationMs,Date.parse(result.segments[3].startAt)-Date.parse(result.segments[2].startAt));
 assert.equal(result.events.at(-1).snapshot.approvedBy,null);assert.equal(result.events.at(-1).note,'Reprice for customer');
});

test('timeline inherits row visibility and recursively masks snapshot, event and approval fields',async t=>{
 const f=await fixture(t);let r=await f.create();
 r=(await f.action('u3',r,'submit',{note:'Sensitive request reason'})).json.record;
 r=(await f.action('u3',r,'deal',{dealDate:'2026-09-16',dueDate:'2026-10-10',note:'Sensitive decision reason'})).json.record;
 assert.equal((await f.timeline('u6',r)).status,404);
 assert.equal((await f.req('u3','/records/business/YW-BJ202609004/timeline')).status,404);
 const reviewer=f.store.get('users','u2');f.store.put('users',{...reviewer,hidden:['notes','contact','amount']});
 const result=await f.timeline('u2',r);assert.equal(result.status,200);
 const serialized=JSON.stringify(result.json);
 for(const secret of ['Sensitive record notes','Sensitive product notes','Sensitive request reason','Sensitive decision reason'])assert.ok(!serialized.includes(secret),secret);
 for(const event of result.json.events){
  assert.equal(event.note,undefined);assert.equal(event.snapshot.notes,undefined);assert.equal(event.snapshot.items,undefined);
  assert.equal(event.snapshot.total,undefined);assert.equal(event.snapshot.contactId,undefined);assert.equal(event.snapshot.address,undefined);assert.equal(event.snapshot.attachments,undefined);
  assert.equal(event.approval?.note,undefined);assert.equal(event.approval?.decisionNote,undefined);
 }
 f.store.put('users',{...reviewer,hidden:['notes']});
 const notesOnly=(await f.timeline('u2',r)).json;
 assert.ok(notesOnly.events.every(e=>e.snapshot.items.every(item=>item.notes===undefined)));
});

test('failed audit transaction rolls back timeline events along with record and history',async t=>{
 const f=await fixture(t),r=await f.create(),count=f.store.all('businessEvents').length;
 f.store.db.exec("CREATE TRIGGER fail_timeline_audit BEFORE INSERT ON audit WHEN json_extract(NEW.payload,'$.action')='开始报价' BEGIN SELECT RAISE(ABORT,'event audit failure'); END;");
 assert.equal((await f.action('u3',r,'submit')).status,500);
 assert.equal(f.store.all('businessEvents').length,count);
 assert.deepEqual(f.store.get('business',r.id),r);
});

test('legacy migrated records show only verified phases and do not invent a draft or use old quotation creation as merge time',async t=>{
 const f=await fixture(t),r=f.store.get('business','YW-BJ202609003');
 const result=(await f.timeline('u1',r)).json;
 assert.equal(result.coverage.complete,false);assert.equal(result.coverage.legacy,true);
 assert.deepEqual(result.segments.map(s=>s.status),['履约中']);
 const migration=f.store.all('businessHistory').find(h=>h.businessId===r.id&&h.action==='合并为客户业务单');
 assert.equal(result.segments[0].startAt,migration.at);
 assert.notEqual(result.segments[0].startAt,r.createdAt);
 assert.equal(result.events[0].actor,'系统');assert.equal(result.events[0].actorId,null);
});

const syntheticStore=()=>{
 const modules={};return {all:m=>Object.values(modules[m]||{}),get:(m,id)=>modules[m]?.[id]||null,put:(m,r)=>{(modules[m]??={})[r.id]=structuredClone(r)}};
};
const unmasked={hidden:new Set(),hiddenFor:()=>new Set(),mask:r=>structuredClone(r)};

test('continuous canonical segments use exact milliseconds across legacy approvals, deal and reopened completion',()=>{
 const store=syntheticStore(),user={id:'u',name:'测试员'},id='YW-time';
 const snapshots=[
  {status:'草稿',at:'2026-10-02T00:00:00.000Z'},
  {status:'待审批',at:'2026-10-02T01:00:00.000Z'},
  {status:'报价中',at:'2026-10-02T04:00:00.000Z'},
  {status:'已成交',at:'2026-10-02T04:10:00.000Z'},
  {status:'已完成',at:'2026-10-02T05:00:00.000Z'},
  {status:'已成交',at:'2026-10-02T07:00:00.000Z'},
 ];
 let previous;
 snapshots.forEach(({status,at},i)=>{const record={id,status,version:i+1,createdAt:snapshots[0].at,updatedAt:at};saveBusinessEvent(store,{record,previous,user,action:i?'阶段变更':'新增'});previous=record;});
 const result=businessTimeline(store,previous,unmasked,'2026-10-02T08:00:00.000Z');
 assert.deepEqual(result.segments.map(s=>s.status),['草稿','报价中','履约中','已完成','履约中']);
 assert.deepEqual(result.segments.map(s=>s.durationMs),[14400000,600000,3000000,7200000,3600000]);
 assert.equal(result.events[1].legacyStatus,'待审批');assert.equal(result.events[3].legacyStatus,'已成交');
 assert.ok(result.segments.slice(1).every((s,i)=>s.startAt===result.segments[i].endAt));
 assert.equal(result.coverage.complete,true);
});

test('old before-snapshot chains recover operation-after versions without pretending to be complete history',()=>{
 const store=syntheticStore(),id='YW-old',createdAt='2026-10-01T00:00:00.000Z';
 const draft={id,status:'草稿',version:1,createdAt,updatedAt:'2026-10-01T00:00:00.001Z',createdBy:'u3',notes:'Original quote'};
 const requested={...draft,status:'待审批',version:2,updatedAt:'2026-10-01T01:00:00.000Z',updatedBy:'u3',pendingApproval:{id:'a1',action:'submit',status:'待审批'}};
 const quoted={...requested,status:'报价中',version:3,updatedAt:'2026-10-01T02:00:00.000Z',updatedBy:'u2',pendingApproval:null,lastApproval:{id:'a1',status:'已通过'},notes:'Accepted quote'};
 store.put('businessHistory',{id:'h1',businessId:id,at:requested.updatedAt,actor:'员工',action:'提交审批前的资料',snapshot:draft});
 store.put('businessHistory',{id:'h2',businessId:id,at:quoted.updatedAt,actor:'主管',action:'已通过前的资料',snapshot:requested});
 const result=businessTimeline(store,quoted,unmasked,'2026-10-01T03:00:00.000Z');
 assert.deepEqual(result.segments.map(s=>s.status),['草稿','报价中']);
 assert.deepEqual(result.events.map(e=>e.snapshot.version),[1,2,3]);
 assert.equal(result.segments[0].startAt,createdAt);
 assert.equal(result.events[1].actor,'员工');assert.equal(result.events[2].actor,'主管');
 assert.equal(result.events[1].legacyStatus,'待审批');assert.equal(result.events[1].snapshot.status,'待审批');
 assert.equal(result.events[2].approval.status,'已通过');
 assert.equal(result.events[2].snapshot.notes,'Accepted quote');assert.equal(result.coverage.complete,false);assert.equal(result.coverage.inferred,true);
});

test('approval-only legacy facts retain real request and decision timestamps with no fabricated snapshot',()=>{
 const store=syntheticStore(),record={id:'YW-gap',status:'报价中',version:3,updatedAt:'2026-10-01T03:00:00.000Z'};
 store.put('businessApprovals',{id:'a-gap',businessId:record.id,action:'submit',fromStatus:'草稿',targetStatus:'报价中',status:'已通过',requestedAt:'2026-10-01T01:00:00.000Z',decidedAt:'2026-10-01T02:00:00.000Z',requesterId:'u3',requesterName:'员工',decidedBy:'u2',decidedName:'主管'});
 const result=businessTimeline(store,record,unmasked,'2026-10-01T04:00:00.000Z');
 assert.deepEqual(result.segments.map(s=>s.status),['草稿','报价中']);
 assert.equal(result.segments[0].durationMs,3600000);
 assert.equal(result.events[0].snapshot,null);assert.equal(result.events[1].snapshot,null);
 assert.equal(result.coverage.complete,false);assert.equal(result.coverage.fromAt,'2026-10-01T01:00:00.000Z');
 assert.equal(result.events[0].legacyStatus,'待审批');assert.equal(result.events[0].action,'提交审批');
});

test('legacy approval payloads and their null-snapshot events never expose recursively masked fields',()=>{
 const store=syntheticStore(),record={id:'YW-private-approval',status:'报价中',version:3,updatedAt:'2026-10-01T03:00:00.000Z'};
 store.put('businessApprovals',{id:'private-a',businessId:record.id,action:'submit',fromStatus:'草稿',targetStatus:'报价中',status:'已通过',requestedAt:'2026-10-01T01:00:00.000Z',decidedAt:'2026-10-01T02:00:00.000Z',note:'Private request note',decisionNote:'Private decision note',payload:{notes:'Private nested note',contactId:'Private contact',total:999999,attachments:[{name:'Private attachment'}],items:[{code:'Private amount detail',notes:'Private item note',price:300}],dueDate:'2026-10-20'}});
 const hidden=new Set(['notes','amount','contact']),p={hidden,hiddenFor:()=>hidden,mask:r=>structuredClone(r)};
 const result=businessTimeline(store,record,p,'2026-10-01T04:00:00.000Z'),serialized=JSON.stringify(result);
 assert.ok(!serialized.includes('Private'));assert.ok(!serialized.includes('999999'));
 for(const e of result.events.filter(e=>e.approval)){
  assert.equal(e.note,undefined);assert.equal(e.approval.note,undefined);assert.equal(e.approval.decisionNote,undefined);
  assert.deepEqual(e.approval.payload,{dueDate:'2026-10-20'});
 }
});

test('stored descriptive native labels recover complete creation and edit kinds without changing persisted events',()=>{
 const store=syntheticStore(),id='YW-labels',createdAt='2026-10-01T00:00:00.000Z';
 const first={id,status:'草稿',version:1,createdAt,updatedAt:createdAt};
 const second={...first,version:2,updatedAt:'2026-10-01T01:00:00.000Z'};
 store.put('businessEvents',{id:'label-create',businessId:id,at:createdAt,fromStatus:null,toStatus:'草稿',version:1,action:'新增示例草稿',kind:'stage',snapshot:first,inferred:false});
 store.put('businessEvents',{id:'label-edit',businessId:id,at:second.updatedAt,fromStatus:'草稿',toStatus:'草稿',version:2,action:'修改资料',kind:'stage',snapshot:second,inferred:false});
 const before=store.all('businessEvents'),result=businessTimeline(store,second,unmasked,'2026-10-01T02:00:00.000Z');
 assert.equal(result.coverage.complete,true);assert.deepEqual(result.events.map(e=>e.kind),['create','edit']);
 assert.deepEqual(store.all('businessEvents'),before);
 const observed={...first,id:'YW-first-observed',status:'履约中',version:5};
 saveBusinessEvent(store,{record:observed,user:{id:'u',name:'录入人'},action:'已有业务首次记录'});
 assert.equal(businessTimeline(store,observed,unmasked,'2026-10-01T02:00:00.000Z').coverage.complete,false);
});
