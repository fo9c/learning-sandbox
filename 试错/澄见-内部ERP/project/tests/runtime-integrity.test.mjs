import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readdirSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/index.mjs';
import {today} from '../server/schema.mjs';

async function fixture(t,{mergeBusiness=true}={}){
 const dir=mkdtempSync(join(tmpdir(),'chengjian-runtime-')),{app,store}=createApp({file:join(dir,'test.sqlite'),allowDemoAuth:true,mergeBusiness});
 const server=app.listen(0,'127.0.0.1');await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject)});
 t.after(async()=>{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()});store.db.close();rmSync(dir,{recursive:true,force:true})});
 const base='http://127.0.0.1:'+server.address().port,cookies={};
 async function login(id){const response=await fetch(base+'/api/demo-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId:id})});assert.equal(response.status,200);cookies[id]=response.headers.get('set-cookie').split(';')[0]}
 for(const id of ['u1','u2','u3','u5','u6'])await login(id);
 async function req(actor,path,method='GET',body){const response=await fetch(base+'/api'+path,{method,headers:{'Content-Type':'application/json',cookie:cookies[actor]},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:response.status,body:await response.json()}}
 const upload=(m,r,extra={})=>req('u1','/upload','POST',{module:m,id:r.id,version:r.version,name:'资料.txt',content:Buffer.from('attachment test').toString('base64'),...extra});
 return {store,dir,req,login,upload};
}

test('root organization is editable with optimistic concurrency and administrator-only access',async t=>{
 const f=await fixture(t),before=f.store.get('departments','D0');
 assert.equal((await f.req('u3','/admin/departments/D0','PUT',{name:'非法修改',version:1})).status,403);
 const updated=await f.req('u1','/admin/departments/D0','PUT',{name:'新组织名称',code:'NEW-ORG',description:'组织说明',version:1});
 assert.equal(updated.status,200);assert.equal(updated.body.version,2);assert.equal(updated.body.parentId,'');assert.equal(updated.body.description,'组织说明');
 assert.equal((await f.req('u1','/bootstrap')).body.organization.name,'新组织名称');
 assert.equal((await f.req('u1','/admin/departments/D0','PUT',{name:before.name,version:1})).status,409);
 assert.equal((await f.req('u1','/admin/departments/D0','PUT',{parentId:'D1',version:2})).status,400);
 assert.equal((await f.req('u1','/admin/departments/D0','PUT',{status:'禁用',version:2})).status,400);
 assert.equal(f.store.get('departments','D0').name,'新组织名称');assert.ok(f.store.logs().some(entry=>entry.action==='修改根组织'));
});

test('organization creation and updates reject invalid parents, cycles, duplicate codes and unsafe disabling',async t=>{
 const f=await fixture(t);
 assert.equal((await f.req('u1','/admin/departments','POST',{name:'部门',code:'sales',parentId:'D0'})).status,409);
 assert.equal((await f.req('u1','/admin/departments','POST',{name:'部门',code:'NEW',parentId:'missing'})).status,400);
 const child=await f.req('u1','/admin/departments','POST',{name:'新部门',code:'NEW',parentId:'D11'});assert.equal(child.status,200);assert.equal(child.body.version,1);
 assert.equal((await f.req('u1','/admin/departments/D1','PUT',{parentId:child.body.id,version:1})).status,400);
 assert.equal((await f.req('u1','/admin/departments/D11','PUT',{status:'禁用',version:1})).status,409);
 assert.equal((await f.req('u1','/admin/departments/'+child.body.id,'PUT',{status:'禁用',version:1})).status,200);
 assert.equal((await f.req('u1','/admin/departments','POST',{name:'无效子级',code:'INVALID',parentId:child.body.id})).status,400);
});

test('business attachment uploads support draft and quotation with versioned history while fulfilment, completion and permissions remain locked',async t=>{
 const f=await fixture(t),template=f.store.all('business')[0];let r={...template,id:'YW-UPLOAD',ownerId:'u3',status:'草稿',pendingApproval:null,mergeNotice:null,version:1,attachments:[]};f.store.put('business',r);
 assert.equal((await f.upload('business',r,{version:undefined})).status,409);assert.deepEqual(readdirSync(join(f.dir,'uploads')),[]);
 const uploaded=await f.upload('business',r);assert.equal(uploaded.status,200);assert.equal(uploaded.body.version,2);assert.equal(readFileSync(join(f.dir,'uploads',uploaded.body.key),'utf8'),'attachment test');
 assert.equal((await f.upload('business',r)).status,409);r=f.store.get('business',r.id);assert.equal(r.attachments.length,1);
 r={...r,status:'报价中'};f.store.put('business',r);
 const quotedUpload=await f.upload('business',r);assert.equal(quotedUpload.status,200);assert.equal(quotedUpload.body.version,3);assert.equal(readFileSync(join(f.dir,'uploads',quotedUpload.body.key),'utf8'),'attachment test');
 assert.equal((await f.upload('business',r)).status,409);r=f.store.get('business',r.id);assert.equal(r.status,'报价中');assert.equal(r.attachments.length,2);
 for(const locked of [{status:'待审批'},{status:'履约中'},{status:'已完成'},{status:'已作废'},{status:'已取消'},{status:'草稿',pendingApproval:{id:'pending'}},{status:'报价中',pendingApproval:{id:'pending'}},{status:'草稿',mergeNotice:'历史冲突待处理'}]){
  const record={...r,pendingApproval:null,mergeNotice:null,...locked};f.store.put('business',record);assert.equal((await f.upload('business',record)).status,409);
 }
 f.store.put('business',r);
 const uploadBody={module:'business',id:r.id,version:r.version,name:'无权上传.txt',content:Buffer.from('must not persist').toString('base64')},owner=f.store.get('users','u3');
 f.store.put('users',{...owner,customerAccess:'read'});assert.equal((await f.req('u3','/upload','POST',uploadBody)).status,403);
 f.store.put('users',{...owner,hidden:['contact']});assert.equal((await f.req('u3','/upload','POST',uploadBody)).status,403);
 assert.deepEqual(new Set(readdirSync(join(f.dir,'uploads'))),new Set([uploaded.body.key,quotedUpload.body.key]));
 const histories=f.store.all('businessHistory').filter(h=>h.businessId===r.id);assert.equal(histories.length,2);
 assert.equal(histories.find(h=>h.snapshot.version===1).snapshot.status,'草稿');assert.equal(histories.find(h=>h.snapshot.version===1).snapshot.attachments.length,0);
 assert.equal(histories.find(h=>h.snapshot.version===2).snapshot.status,'报价中');assert.deepEqual(histories.find(h=>h.snapshot.version===2).snapshot.attachments.map(a=>a.key),[uploaded.body.key]);
 const events=f.store.all('businessEvents').filter(e=>e.businessId===r.id);assert.equal(events.length,2);assert.deepEqual(events.map(e=>e.snapshot.version).sort(),[2,3]);
 const audits=f.store.logs().filter(a=>a.module==='business'&&a.action==='上传附件'&&a.object===r.id);assert.equal(audits.length,2);assert.ok(audits.every(a=>a.actorId==='u1'&&a.changes.file.after==='资料.txt'));
 assert.deepEqual(f.store.get('business',r.id),r);
});

test('a failed upload transaction removes only its new file and rolls back record/history',async t=>{
 const f=await fixture(t),r={...f.store.all('business')[0],id:'YW-UPLOAD-FAIL',status:'草稿',pendingApproval:null,mergeNotice:null,version:1,attachments:[]};f.store.put('business',r);
 const first=await f.upload('business',r);assert.equal(first.status,200);const before=f.store.get('business',r.id),files=readdirSync(join(f.dir,'uploads')),history=f.store.all('businessHistory'),audit=f.store.audit;let fail=true;
 f.store.audit=entry=>{if(fail&&entry.action==='上传附件'){fail=false;throw new Error('simulated disk audit failure')}return audit(entry)};
 assert.equal((await f.upload('business',before)).status,500);assert.deepEqual(f.store.get('business',r.id),before);assert.deepEqual(f.store.all('businessHistory'),history);assert.deepEqual(readdirSync(join(f.dir,'uploads')),files);assert.equal(readFileSync(join(f.dir,'uploads',first.body.key),'utf8'),'attachment test');
});

test('legacy quotation, purchasing and sales attachment edits follow editable document stages',async t=>{
 const f=await fixture(t,{mergeBusiness:false});
 for(const [module,editable,locked] of [['quotes','草稿','待审批'],['purchases','草稿','已发送'],['sales','待确认','已确认']]){
  const original=f.store.all(module)[0],record={...original,status:locked};f.store.put(module,record);assert.equal((await f.upload(module,record)).status,409);
  f.store.put(module,{...record,status:editable});assert.equal((await f.upload(module,{...record,status:editable})).status,200);
 }
});

test('purchase submission chooses an eligible owner manager and only assigned reviewer/admin may decide',async t=>{
 const f=await fixture(t),lead=f.store.get('users','u5');
 f.store.put('users',{...lead,id:'u9',username:'reviewer-nine',name:'新采购主管',legacyRoleIds:[]});await f.login('u9');
 f.store.put('users',{...f.store.get('users','u6'),managerId:'u9'});
 const old=f.store.all('purchases').find(r=>r.status==='草稿');const submit=await f.req('u6','/records/purchases/'+old.id+'/action','POST',{action:'submit',version:old.version});assert.equal(submit.status,200);assert.equal(submit.body.record.approverId,'u9');
 const pending=f.store.get('purchases',old.id);assert.equal((await f.req('u5','/records/purchases/'+old.id+'/action','POST',{action:'approve',version:pending.version})).status,403);
 assert.equal((await f.req('u5','/records/purchases/'+old.id+'/action','POST',{action:'reject',version:pending.version})).status,403);
 const approved=await f.req('u9','/records/purchases/'+old.id+'/action','POST',{action:'approve',version:pending.version});assert.equal(approved.status,200);assert.equal(approved.body.record.status,'已发送');assert.equal(approved.body.record.approvedBy,'u9');
});

test('purchase reviewer fallback skips disabled/unauthorized/invisible users and blocks missing independent reviewers',async t=>{
 const f=await fixture(t),template=f.store.all('purchases').find(r=>r.status==='草稿');
 const submit=async(id,expected)=>{const record={...template,id,status:'草稿',version:1};f.store.put('purchases',record);const response=await f.req('u6','/records/purchases/'+id+'/action','POST',{action:'submit',version:1});assert.equal(response.status,200);assert.equal(response.body.record.approverId,expected)};
 f.store.put('users',{...f.store.get('users','u6'),managerId:'u2'});await submit('CG-NO-PERMISSION','u5');
 f.store.put('users',{...f.store.get('users','u5'),status:'禁用'});await submit('CG-DISABLED','u1');
 f.store.put('users',{...f.store.get('users','u5'),status:'正常',supplierAccess:{...f.store.get('users','u5').supplierAccess,scopes:['own']}});await submit('CG-INVISIBLE','u1');
 const self={...template,id:'CG-SELF',ownerId:'u1',createdBy:'u1',status:'草稿',version:1};f.store.put('purchases',self);
 assert.equal((await f.req('u1','/records/purchases/'+self.id+'/action','POST',{action:'submit',version:1})).status,400);assert.equal(f.store.get('purchases',self.id).status,'草稿');
});

test('purchase owner and creator cannot approve or reject even with administrator authority',async t=>{
 const f=await fixture(t),template=f.store.all('purchases')[0];
 for(const field of ['ownerId','createdBy']){
  const record={...template,id:'CG-SELF-'+field,[field]:'u1',status:'待审批',approverId:'u1',version:1};f.store.put('purchases',record);
  for(const action of ['approve','reject'])assert.equal((await f.req('u1','/records/purchases/'+record.id+'/action','POST',{action,version:1})).status,403);
  assert.equal(f.store.get('purchases',record.id).version,1);
 }
 const pending={...template,id:'CG-ADMIN-DECIDE',ownerId:'u6',createdBy:'u6',status:'待审批',approverId:'u5',version:1};f.store.put('purchases',pending);
 const rejected=await f.req('u1','/records/purchases/'+pending.id+'/action','POST',{action:'reject',version:1});assert.equal(rejected.status,200);assert.equal(rejected.body.record.status,'草稿');assert.equal(rejected.body.record.approvedBy,null);
});

test('runtime dates use the current Shanghai calendar and identifiers use the current month',async t=>{
 assert.equal(today(new Date('2026-12-31T15:59:59Z')),'2026-12-31');assert.equal(today(new Date('2026-12-31T16:00:00Z')),'2027-01-01');
 const f=await fixture(t);assert.equal((await f.req('u1','/bootstrap')).body.today,today());
 const created=await f.req('u1','/records/customers','POST',{name:'当前日期客户',ownerId:'u3'});assert.equal(created.status,200);assert.ok(created.body.id.startsWith('KH'+today().slice(0,7).replace('-','')));
 const record={...f.store.all('purchases')[0],id:'CG-RUNTIME-DATE',status:'供应商已确认',items:[{code:'P',name:'产品',unit:'个',quantity:1,received:0,price:1}],version:1};f.store.put('purchases',record);
 const received=await f.req('u1','/records/purchases/'+record.id+'/action','POST',{action:'receive',quantities:[1],version:1});assert.equal(received.status,200);assert.equal(received.body.record.actualArrival,today());
});
