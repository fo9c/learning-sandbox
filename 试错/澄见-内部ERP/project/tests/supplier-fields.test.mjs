import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/index.mjs';
import {createStore} from '../server/store.mjs';
import {score} from '../server/schema.mjs';

async function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'chengjian-supplier-fields-')),file=join(dir,'test.sqlite');
 const {app,store}=createApp({file,allowDemoAuth:true});const server=app.listen(0,'127.0.0.1');
 await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject)});
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.db.close();rmSync(dir,{recursive:true,force:true})});
 const base='http://127.0.0.1:'+server.address().port,cookies={};
 for(const id of ['u1','u3','u6']){const r=await fetch(base+'/api/demo-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId:id})});assert.equal(r.status,200);cookies[id]=r.headers.get('set-cookie').split(';')[0]}
 const req=async(id,path,method='GET',body)=>{const response=await fetch(base+'/api'+path,{method,headers:{cookie:cookies[id],'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});return {status:response.status,data:await response.json()}};
 return {store,file,req};
}

test('supplier profile needs name and internal owner only, with optional partial regions and persistence',async t=>{
 const f=await fixture(t);let result=await f.req('u1','/records/suppliers','POST',{name:'精简资料供应商',ownerId:'u6'});
 assert.equal(result.status,200,JSON.stringify(result.data));let r=result.data;assert.equal(r.status,'潜在');assert.equal(r.quality,undefined);
 const boot=(await f.req('u1','/bootstrap')).data;
 assert.deepEqual(boot.schemas.suppliers.fields.filter(field=>field.required).map(field=>field.key),['name','ownerId']);
 assert.equal(boot.records.suppliers.find(row=>row.id===r.id).score,null);
 for(const region of ['四川省','四川省 / 成都市','四川省 / 成都市 / 武侯区','广东省 / 东莞市','广东省 / 东莞市 / 长安镇','']){
  result=await f.req('u1','/records/suppliers/'+r.id,'PUT',{version:r.version,region});assert.equal(result.status,200);r=result.data;assert.equal(r.region,region);
 }
 result=await f.req('u1','/records/suppliers/'+r.id,'PUT',{version:r.version,type:'定制设计工作室',payment:'验收后结算',contactName:'供应商张经理',qualification:'企业认证',bankAccount:'测试账户',notes:'合作要求',categories:['定制包装']});
 assert.equal(result.status,200);r=result.data;assert.equal(r.type,'定制设计工作室');assert.equal(r.payment,'验收后结算');
 const copy=createStore(f.file);assert.equal(copy.get('suppliers',r.id).contactName,'供应商张经理');assert.equal(copy.get('suppliers',r.id).ownerId,'u6');assert.equal(copy.get('suppliers',r.id).region,'');copy.db.close();
 assert.equal((await f.req('u1','/records/suppliers/'+r.id,'DELETE')).status,200);assert.ok(f.store.get('suppliers',r.id).deletedAt);
});

test('supplier optional data still validates region shape, category options, email and numeric ranges',async t=>{
 const f=await fixture(t),base={name:'供应商校验',ownerId:'u6'};
 for(const region of [' / 成都市','四川省 / / 武侯区','四川省 / 成都市 / 武侯区 / 街道',{}])assert.equal((await f.req('u1','/records/suppliers','POST',{...base,region})).status,400);
 for(const values of [{level:'S级'},{status:'其他'},{email:'bad'},{quality:-1},{delivery:101},{commercial:'未知'}])assert.equal((await f.req('u1','/records/suppliers','POST',{...base,...values})).status,400);
 for(const ownerId of ['KH202609001','unknown'])assert.ok([400,403].includes((await f.req('u1','/records/suppliers','POST',{...base,ownerId})).status));
 assert.equal((await f.req('u3','/records/suppliers','POST',{...base,ownerId:'u3'})).status,403);
});

test('incomplete supplier evaluation remains unevaluated, while an explicit zero is valid',async t=>{
 assert.equal(score({quality:0,delivery:0,commercial:0,service:0}),0);
 assert.equal(score({quality:90,delivery:80,commercial:70,service:60}),79);
 for(const blank of ['',null,undefined])assert.equal(score({quality:blank,delivery:90,commercial:90,service:90}),null);
 const f=await fixture(t);let response=await f.req('u1','/records/suppliers','POST',{name:'未评估供应商',ownerId:'u6',quality:'',delivery:null,commercial:'',service:''});assert.equal(response.status,200);let r=response.data;
 assert.equal(score(r),null);assert.notEqual(r.delivery,0);
 response=await f.req('u1','/records/suppliers/'+r.id,'PUT',{version:r.version,quality:0,delivery:0,commercial:0,service:0});assert.equal(response.status,200);r=response.data;assert.equal(score(r),0);
 response=await f.req('u1','/records/suppliers/'+r.id,'PUT',{version:r.version,service:''});assert.equal(response.status,200);r=response.data;assert.equal(score(r),null);
 const boot=(await f.req('u1','/bootstrap')).data;assert.equal(boot.records.suppliers.find(row=>row.id===r.id).score,null);
});

test('supplier owner-only detail update preserves profile and unrelated customer data with optimistic locking',async t=>{
 const f=await fixture(t),original=f.store.all('suppliers')[0],customers=f.store.all('customers');
 const result=await f.req('u1','/records/suppliers/'+original.id,'PUT',{ownerId:'u1',version:original.version});assert.equal(result.status,200);
 assert.equal(result.data.name,original.name);assert.equal(result.data.contactName,original.contactName);assert.equal(result.data.qualification,original.qualification);assert.equal(result.data.bankAccount,original.bankAccount);assert.equal(result.data.ownerId,'u1');assert.deepEqual(f.store.all('customers'),customers);
 assert.ok(f.store.logs().some(log=>log.module==='suppliers'&&log.object===original.name));
 assert.equal((await f.req('u1','/records/suppliers/'+original.id,'PUT',{ownerId:'u6',version:original.version})).status,409);
});
