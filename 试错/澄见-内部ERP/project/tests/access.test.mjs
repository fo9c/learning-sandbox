import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/index.mjs';
import {createStore} from '../server/store.mjs';
import {policy} from '../server/policy.mjs';
import {migrateThreeLevelRoles} from '../server/access.mjs';

async function fixture(t,{legacy=false}={}){
 const dir=mkdtempSync(join(tmpdir(),'chengjian-access-')),file=join(dir,'test.sqlite');
 const original=createStore(file),before=Object.fromEntries(['u5','u6','u7'].map(id=>{const p=policy(original,original.get('users',id));return [id,{suppliers:original.all('suppliers').filter(r=>p.visible('suppliers',r)).map(r=>p.mask(r)),purchases:original.all('purchases').filter(r=>p.visible('purchases',r)).map(r=>p.mask(r)),permissions:['view','create','edit','delete','approve','export'].filter(a=>p.can('purchases',a))}]}));original.db.close();
 const {app,store}=createApp({allowDemoAuth:true,file,mergeBusiness:!legacy}),server=app.listen(0,'127.0.0.1');
 await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject)});
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.db.close();rmSync(dir,{recursive:true,force:true})});
 const base=`http://127.0.0.1:${server.address().port}/api`,cookies={};
 const login=async id=>{const response=await fetch(base+'/demo-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId:id})});assert.equal(response.status,200);cookies[id]=response.headers.get('set-cookie').split(';')[0]};
 for(const id of ['u1','u2','u3','u4','u5','u6','u7'])await login(id);
 const req=async(id,path,method='GET',body)=>{const response=await fetch(base+path,{method,headers:{cookie:cookies[id]||'','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,json:await response.json()}};
 let count=0;
 const createUser=async(actor='u1',extra={})=>{count++;const result=await req(actor,'/users','POST',{name:'权限测试员工'+count,username:'access-test-'+count,departmentId:'D11',roleIds:['employee'],managerId:'u2',...extra});assert.equal(result.status,200,JSON.stringify(result.json));return result.json};
 return {dir,store,req,login,createUser,before};
}

test('migration installs exactly three roles with a backup, preserves old roles and is idempotent',async t=>{
 const f=await fixture(t),roles=f.store.all('roles');assert.deepEqual(roles.map(r=>r.id).sort(),['admin','employee','supervisor']);assert.equal(f.store.all('legacyRoles').length,7);
 assert.equal(f.store.get('users','u2').managerId,'u1');assert.equal(f.store.get('users','u3').managerId,'u2');assert.equal(f.store.get('users','u6').managerId,'u5');
 assert.equal(f.store.get('users','u3').customerAccess,'full');assert.equal(f.store.get('users','u6').customerAccess,'none');assert.equal(f.store.get('users','u7').customerAccess,'read');
 const marker=JSON.parse(f.store.db.prepare("SELECT value FROM meta WHERE key='threeLevelRolesV1'").get().value),copy=createStore(marker.backup);assert.equal(copy.all('roles').length,7);assert.equal(copy.get('users','u3').managerId,undefined);copy.db.close();
 const before={users:f.store.all('users'),logs:f.store.logs(),backups:readdirSync(join(f.dir,'backups'))};migrateThreeLevelRoles(f.store,join(f.dir,'backups'));
 assert.deepEqual(f.store.all('users'),before.users);assert.deepEqual(f.store.logs(),before.logs);assert.deepEqual(readdirSync(join(f.dir,'backups')),before.backups);
});

test('supplier and purchasing visibility, field masks and action permissions survive migration',async t=>{
 const f=await fixture(t);for(const id of ['u5','u6','u7']){const p=policy(f.store,f.store.get('users',id));for(const m of ['suppliers','purchases'])assert.deepEqual(f.store.all(m).filter(r=>p.visible(m,r)).map(r=>p.mask(r,m)),f.before[id][m]);assert.deepEqual(['view','create','edit','delete','approve','export'].filter(a=>p.can('purchases',a)),f.before[id].permissions)}
 assert.equal((await f.req('u6','/records/customers','POST',{name:'采购不可写客户',ownerId:'u6'})).status,403);
 const finance=policy(f.store,f.store.get('users','u7'));assert.ok(f.store.all('business').some(r=>finance.visible('business',r)));assert.equal(finance.can('customers','edit'),false);assert.equal(finance.can('business','export'),false);
});

test('employee can create read update delete their customer but cannot export, approve or access accounts',async t=>{
 const f=await fixture(t);const created=await f.req('u3','/records/customers','POST',{name:'员工自建客户',ownerId:'u3'});assert.equal(created.status,200);
 const id=created.json.id;assert.equal((await f.req('u3','/records/customers/'+id)).status,200);
 const edited=await f.req('u3','/records/customers/'+id,'PUT',{...created.json,notes:'保存后的说明'});assert.equal(edited.status,200);
 assert.equal((await f.req('u3','/export/customers','POST',{})).status,403);assert.equal((await f.req('u3','/team')).status,403);assert.equal((await f.req('u3','/admin/roles')).status,403);
 const boot=(await f.req('u3','/bootstrap')).json;assert.deepEqual(boot.permissions.customers,['view','create','edit','delete']);assert.equal(boot.roleTier,'employee');assert.equal(boot.permissions.business.includes('approve'),false);
 assert.ok(boot.users.some(u=>u.id==='u2'));assert.deepEqual(boot.assignableUsers.map(u=>u.id),['u3']);
 assert.equal((await f.req('u3','/records/customers/'+id,'DELETE')).status,200);assert.equal((await f.req('u3','/records/customers/'+id)).status,404);
});

test('supervisor sees only direct employees regardless of department, with no peer or administrator access',async t=>{
 const f=await fixture(t),peer=await f.createUser('u1',{name:'另一主管',roleIds:['supervisor'],managerId:'u1',departmentId:'D1'}),foreign=await f.createUser('u1',{managerId:peer.id,departmentId:'D11'});
 const direct=await f.createUser('u1',{managerId:'u2',departmentId:'D3'});const policyLead=policy(f.store,f.store.get('users','u2'));
 assert.ok(policyLead.scopeOwn(direct.id));assert.equal(policyLead.scopeOwn(foreign.id),false);assert.equal(policyLead.scopeOwn(peer.id),false);assert.equal(policyLead.scopeOwn('u1'),false);
 const team=(await f.req('u2','/team')).json;assert.ok(team.users.some(u=>u.id===direct.id));assert.equal(team.users.some(u=>u.id===foreign.id||u.id===peer.id),false);assert.deepEqual(team.assignableRoles.map(r=>r.id),['employee']);
 assert.equal((await f.req('u2','/users/'+foreign.id,'PUT',{name:'越权改名'})).status,403);assert.equal((await f.req('u2','/users/'+peer.id,'PUT',{roleIds:['employee'],managerId:'u2'})).status,403);assert.equal((await f.req('u2','/users/u1','PUT',{name:'越权管理员'})).status,403);
});

test('supervisor can create direct employees but cannot expand role, data range, fields or supplier permissions',async t=>{
 const f=await fixture(t),child=await f.createUser('u2',{managerId:'u2'});assert.ok(child.hidden.includes('bank'));
 const invalid=[{roleIds:['supervisor'],managerId:'u1'},{roleIds:['employee','admin']},{scopeOverride:'all'},{scopeOverride:'team'},{customOwners:['u6']},{customDepartments:['D2']},{hidden:[]},{supplierAccess:{permissions:{suppliers:['view','edit']}}},{managerId:'u5'}];
 for(const body of invalid){const result=await f.req('u2','/users/'+child.id,'PUT',body);assert.ok([400,403].includes(result.status),JSON.stringify({body,result}))}
 assert.equal((await f.req('u2','/users/'+child.id,'PUT',{name:'正常改名'})).status,200);
 assert.equal((await f.req('u5','/users','POST',{name:'采购越权创建',username:'purchase-bypass',departmentId:'D2',roleIds:['employee'],managerId:'u5',customerAccess:'full'})).status,403);
 for(const method of ['POST','PUT'])assert.equal((await f.req('u1','/admin/roles'+(method==='PUT'?'/employee':''),method,{name:'第四角色',code:'EXTRA'})).status,403);
});

test('admin validates single tiers and superior relations and preserves the last administrator',async t=>{
 const f=await fixture(t),employee=await f.createUser(),manager=await f.createUser('u1',{roleIds:['supervisor'],managerId:'u1'});
 for(const body of [{name:'  '},{roleIds:[]},{roleIds:['other']},{managerId:employee.id},{managerId:'u6'},{roleIds:['supervisor'],managerId:'u2'}])assert.equal((await f.req('u1','/users/'+employee.id,'PUT',body)).status,400);
 assert.equal((await f.req('u1','/users/'+employee.id,'PUT',{managerId:manager.id})).status,200);
 assert.equal((await f.req('u1','/users/'+manager.id,'PUT',{status:'禁用'})).status,409);
 assert.equal((await f.req('u1','/users/'+manager.id,'PUT',{roleIds:['employee'],managerId:'u2'})).status,409);
 assert.equal((await f.req('u1','/users/u1','PUT',{status:'禁用'})).status,400);
});

test('retired customer pending approval references do not lock normal account management',async t=>{
 const f=await fixture(t);
 const changes=[{managerId:'u1'},{status:'禁用'},{customerAccess:'read'},{hidden:['notes']},{scopeOverride:'custom',customOwners:['u4']},{recordGrants:{customers:[f.store.all('customers')[0].id]}}];
 for(const [index,body] of changes.entries()){
  const user=await f.createUser(),legacy={id:'YW-ACCESS-PENDING-'+index,ownerId:user.id,createdBy:user.id,status:'报价中',version:1,pendingApproval:{requesterId:user.id,approverId:'u2',action:'deal'}};
  f.store.put('business',legacy);
  const result=await f.req('u1','/users/'+user.id,'PUT',body);assert.equal(result.status,200,JSON.stringify(result.json));
  for(const [key,value] of Object.entries(body))assert.deepEqual(f.store.get('users',user.id)[key],value);
  assert.deepEqual(f.store.get('business',legacy.id),legacy,'account edits must not rewrite retained business history');
 }
});

test('admin can grant full customer access under a read-only manager while supervisor grant ceilings remain',async t=>{
 const f=await fixture(t),manager=await f.createUser('u1',{roleIds:['supervisor'],managerId:'u1',customerAccess:'read'});
 const child=await f.createUser('u1',{managerId:manager.id,customerAccess:'full'});assert.equal(child.customerAccess,'full');
 await f.login(manager.id);
 assert.equal((await f.req(manager.id,'/users/'+child.id,'PUT',{customerAccess:'full'})).status,403);
 assert.equal((await f.req('u1','/users/'+child.id,'PUT',{customerAccess:'read'})).status,200);
 assert.equal((await f.req(manager.id,'/users/'+child.id,'PUT',{name:'直属主管管理姓名'})).status,200);
});

test('explicit customer sharing includes children but no unshared customer or owner allocation',async t=>{
 const f=await fixture(t),user=await f.createUser();await f.login(user.id);const shared=f.store.all('customers').find(c=>c.ownerId==='u4'),other=f.store.all('customers').find(c=>c.ownerId==='u4'&&c.id!==shared.id);
 assert.equal((await f.req('u1','/users/'+user.id,'PUT',{recordGrants:{customers:[shared.id]}})).status,200);
 assert.equal((await f.req(user.id,'/records/customers/'+shared.id)).status,200);assert.equal((await f.req(user.id,'/records/customers/'+other.id)).status,404);
 const contact=await f.req(user.id,'/records/contacts','POST',{customerId:shared.id,name:'授权客户联系人',position:'采购',decisionRole:'执行人',phone:'13800001234',status:'在职'});assert.equal(contact.status,200,JSON.stringify(contact.json));
 assert.equal((await f.req(user.id,'/records/contacts/'+contact.json.id,'DELETE')).status,200);
 assert.equal((await f.req(user.id,'/records/customers','POST',{name:'不能借共享越权分配',ownerId:'u4'})).status,403);
});

test('approval notes are masked inside current records and historical snapshots',async t=>{
 const f=await fixture(t),user=f.store.get('users','u3');const p=policy(f.store,{...user,hidden:['notes','amount']});const r={id:'YW-P',ownerId:'u3',notes:'保密',statusChangeReason:'保密原因',cancelReason:'保密取消',approvalNote:'保密审批',items:[{price:8}],pendingApproval:{note:'保密请求',payload:{dealDate:'2026-09-20'}},lastApproval:{note:'保密请求',decisionNote:'保密意见'}};
 const masked=p.mask(r);for(const key of ['statusChangeReason','cancelReason','approvalNote'])assert.equal(masked[key],undefined);assert.equal(masked.pendingApproval.note,undefined);assert.equal(masked.lastApproval.note,undefined);assert.equal(masked.lastApproval.decisionNote,undefined);assert.equal(masked.items,undefined);assert.equal(p.can('business','edit'),false);assert.equal(p.can('business','approve'),false);assert.equal(r.notes,'保密');
});

test('an administrator with supervisor children cannot be demoted below their children',async t=>{
 const f=await fixture(t),admin=await f.createUser('u1',{roleIds:['admin'],managerId:'',departmentId:'D0'});await f.createUser('u1',{roleIds:['supervisor'],managerId:admin.id});
 assert.equal((await f.req('u1','/users/'+admin.id,'PUT',{roleIds:['supervisor'],managerId:'u1'})).status,409);
 assert.equal((await f.req('u1','/users/'+admin.id,'PUT',{name:'仍可改名'})).status,200);
});

test('legacy mode retains old role and scope behavior',async t=>{
 const f=await fixture(t,{legacy:true});assert.equal(f.store.all('roles').length,7);assert.equal(f.store.get('users','u3').managerId,undefined);const boot=(await f.req('u3','/bootstrap')).json;assert.equal(boot.roleTier,undefined);assert.ok(boot.permissions.quotes.includes('export'));assert.equal(boot.permissions.customers.includes('delete'),false);
});
