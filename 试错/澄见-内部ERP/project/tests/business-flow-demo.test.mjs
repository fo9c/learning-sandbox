import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/index.mjs';
import {createStore} from '../server/store.mjs';
import {policy} from '../server/policy.mjs';
import {businessTimeline} from '../server/business-timeline.mjs';
import {createBusinessFlowDemo,demoBusinessId} from '../scripts/create-business-flow-demo.mjs';

test('example is idempotent, persists snapshots and returns to the same phase with connected time ranges',t=>{
 const dir=mkdtempSync(join(tmpdir(),'chengjian-flow-demo-')),file=join(dir,'demo.sqlite');
 let {store}=createApp({file,allowDemoAuth:true});
 t.after(()=>{store.db.close();rmSync(dir,{recursive:true,force:true})});
 const before=store.all('business').length,result=createBusinessFlowDemo(store,{day:'2026-10-02'});
 assert.equal(result.created,true);assert.equal(result.record.demo,true);
 assert.equal(result.record.status,'已完成');assert.equal(result.record.version,7);
 assert.equal(store.get('contacts',result.record.contactId).customerId,result.record.customerId);
 assert.equal(store.all('business').length,before+1);
 assert.equal(createBusinessFlowDemo(store).created,false);
 assert.equal(store.all('business').length,before+1);
 store.db.close();store=createStore(file);
 const r=store.get('business',demoBusinessId),timeline=businessTimeline(store,r,policy(store,store.get('users','u1')),'2026-10-02T11:00:00.000Z');
 assert.equal(timeline.coverage.complete,true);assert.equal(timeline.events[0].kind,'create');assert.equal(timeline.events[3].kind,'edit');
 assert.deepEqual(timeline.segments.map(s=>s.status),['草稿','报价中','草稿','报价中','履约中','已完成']);
 for(let i=1;i<timeline.segments.length;i++)assert.equal(timeline.segments[i-1].endAt,timeline.segments[i].startAt);
 assert.equal(timeline.events.length,7);assert.equal(timeline.events[0].snapshot.items[0].price,38);
 assert.equal(timeline.events[3].snapshot.items[0].price,36);assert.equal(timeline.events[3].snapshot.items[0].quantity,600);
 assert.equal(store.all('businessApprovals').filter(a=>a.businessId===r.id).length,0);
 assert.match(r.notes,/虚构/);
});

test('business formal-only scope accepts new quotation without approval while hiding drafts and preserving record scope',t=>{
 const dir=mkdtempSync(join(tmpdir(),'chengjian-formal-only-')),{store}=createApp({file:join(dir,'demo.sqlite'),allowDemoAuth:true});
 t.after(()=>{store.db.close();rmSync(dir,{recursive:true,force:true})});
 const user={...store.get('users','u3'),customerApprovedOnly:true,customerAccess:'read',hidden:[]},p=policy(store,user);
 const r={id:'FORMAL',ownerId:user.id,status:'报价中',quotedBy:user.id};
 assert.equal(p.visible('business',r),true);
 assert.equal(p.visible('business',{...r,status:'草稿'}),false);
 assert.equal(p.visible('business',{...r,status:'已取消'}),false);
 assert.equal(p.visible('business',{...r,ownerId:'u4'}),false);
 assert.equal(p.can('business','edit'),false);assert.equal(p.can('business','approve'),false);
 assert.equal(policy(store,store.get('users','u1')).can('business','approve'),false);
});
