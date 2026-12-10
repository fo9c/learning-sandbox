import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/index.mjs';
import {createStore} from '../server/store.mjs';

async function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'chengjian-customer-fields-')),file=join(dir,'test.sqlite');
 const {app,store}=createApp({file,allowDemoAuth:true});const server=app.listen(0,'127.0.0.1');await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject)});
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.db.close();rmSync(dir,{recursive:true,force:true})});
 const base='http://127.0.0.1:'+server.address().port,cookies={};
 for(const id of ['u1','u2','u3']){const r=await fetch(base+'/api/demo-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId:id})});cookies[id]=r.headers.get('set-cookie').split(';')[0]}
 const req=async(id,path,method='GET',body)=>{const response=await fetch(base+'/api'+path,{method,headers:{cookie:cookies[id],'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});return {status:response.status,data:await response.json()}};
 return {store,file,req};
}
test('customer needs only a name and internal owner; optional details and partial regions persist',async t=>{
 const f=await fixture(t);const created=await f.req('u3','/records/customers','POST',{name:'最少资料客户',ownerId:'u3'});assert.equal(created.status,200);assert.equal(created.data.status,'潜在');assert.equal(created.data.level,undefined);assert.equal(created.data.type,undefined);let r=created.data;
 for(const region of ['浙江省','浙江省 / 杭州市','浙江省 / 杭州市 / 余杭区','']){const result=await f.req('u3','/records/customers/'+r.id,'PUT',{version:r.version,region});assert.equal(result.status,200);r=result.data;assert.equal(r.region,region)}
 const copy=createStore(f.file);assert.equal(copy.get('customers',r.id).region,'');assert.equal(copy.get('customers',r.id).ownerId,'u3');copy.db.close();
 const boot=(await f.req('u3','/bootstrap')).data;assert.deepEqual(boot.schemas.customers.fields.filter(f=>f.required).map(f=>f.key),['name','ownerId']);
});
test('customer optional fields still validate supplied values and supplier location may be partial',async t=>{
 const f=await fixture(t);const base={name:'地区校验',ownerId:'u3'};
 for(const region of [' / 杭州市','浙江省 / / 余杭区','浙江省 / 杭州市 / 余杭区 / 街道',{}])assert.equal((await f.req('u3','/records/customers','POST',{...base,region})).status,400);
 assert.equal((await f.req('u3','/records/customers','POST',{...base,level:'S级'})).status,400);
 assert.equal((await f.req('u3','/records/customers','POST',{...base,status:'其他'})).status,400);
 assert.equal((await f.req('u3','/records/customers','POST',{...base,email:'bad'})).status,400);
 const supplier=f.store.all('suppliers')[0];assert.equal((await f.req('u1','/records/suppliers/'+supplier.id,'PUT',{...supplier,region:'浙江省'})).status,200);
});
test('internal owner must be an active authorized user; customer and contact IDs cannot be selected',async t=>{
 const f=await fixture(t);
 for(const ownerId of ['KH202609001','LX0001','unknown'])assert.ok([400,403].includes((await f.req('u1','/records/customers','POST',{name:'无效归属',ownerId})).status));
 assert.equal((await f.req('u3','/records/customers','POST',{name:'跨范围归属',ownerId:'u4'})).status,403);
 f.store.put('users',{...f.store.get('users','u3'),status:'禁用'});assert.equal((await f.req('u1','/records/customers','POST',{name:'禁用归属',ownerId:'u3'})).status,400);
});
test('detail owner-only update preserves customer data and transfers contacts and followups with audit',async t=>{
 const f=await fixture(t),original=f.store.get('customers','KH202609002');
 const result=await f.req('u2','/records/customers/'+original.id,'PUT',{ownerId:'u4',version:original.version});assert.equal(result.status,200);
 assert.equal(result.data.ownerId,'u4');assert.equal(result.data.name,original.name);assert.equal(result.data.region,original.region);assert.equal(result.data.status,original.status);assert.equal(result.data.level,original.level);
 for(const m of ['contacts','followups'])assert.ok(f.store.all(m).filter(r=>r.customerId===original.id).every(r=>r.ownerId==='u4'));
 assert.ok(f.store.logs().some(log=>log.action==='转移'&&log.object===original.name));
 assert.equal((await f.req('u2','/records/customers/'+original.id,'PUT',{ownerId:'u3',version:original.version})).status,409);
});

test('national region selections are available through bootstrap and preserve customer partial and historical values',async t=>{
 const f=await fixture(t),boot=(await f.req('u3','/bootstrap')).data;
 assert.equal(Object.keys(boot.regions).length,34);
 assert.ok(boot.regions['四川省']['成都市'].includes('武侯区'));
 let r=(await f.req('u3','/records/customers','POST',{name:'全国地区验收',ownerId:'u3',region:'四川省 / 成都市 / 武侯区'})).data;
 for(const region of ['四川省','四川省 / 成都市','四川省 / 成都市 / 武侯区','江苏省 / 苏州市 / 工业园区','']){
  const saved=await f.req('u3','/records/customers/'+r.id,'PUT',{version:r.version,region});assert.equal(saved.status,200);r=saved.data;
  assert.equal((await f.req('u3','/records/customers/'+r.id)).data.region,region);
 }
 const copy=createStore(f.file);assert.equal(copy.get('customers',r.id).region,'');copy.db.close();
});

test('supplier regions accept actual terminal cities and partial paths without inventing a county',async t=>{
 const f=await fixture(t);let r=f.store.all('suppliers')[0];
 for(const region of ['广东省 / 东莞市','海南省 / 儋州市','四川省 / 成都市 / 武侯区','广东省 / 东莞市 / 虎门镇']){
  const saved=await f.req('u1','/records/suppliers/'+r.id,'PUT',{version:r.version,region});assert.equal(saved.status,200,region);r=saved.data;assert.equal(r.region,region);
 }
 for(const region of ['广东省','四川省 / 成都市','未知省 / 未知市','']){const saved=await f.req('u1','/records/suppliers/'+r.id,'PUT',{version:r.version,region});assert.equal(saved.status,200,region);r=saved.data;assert.equal(r.region,region)}
});
