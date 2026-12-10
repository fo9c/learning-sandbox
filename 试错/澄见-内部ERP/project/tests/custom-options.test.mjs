import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import XLSX from 'xlsx';
import {createApp} from '../server/index.mjs';
import {createStore} from '../server/store.mjs';

async function fixture(t,{mergeBusiness=true}={}){
 const dir=mkdtempSync(join(tmpdir(),'chengjian-custom-options-')),file=join(dir,'test.sqlite');
 const {app,store}=createApp({allowDemoAuth:true,file,mergeBusiness}),server=app.listen(0,'127.0.0.1');
 t.after(async()=>{if(server.listening)await new Promise(resolve=>server.close(resolve));store.db.close();rmSync(dir,{recursive:true,force:true})});
 await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject)});
 const base='http://127.0.0.1:'+server.address().port,cookies={};
 for(const userId of ['u1','u3']){const r=await fetch(base+'/api/demo-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId})});cookies[userId]=r.headers.get('set-cookie').split(';')[0]}
 const raw=(user,path,method='GET',body)=>fetch(base+'/api'+path,{method,headers:{cookie:cookies[user],'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 const req=async(...args)=>{const response=await raw(...args);return {status:response.status,data:await response.json()}};
 return {store,file,raw,req};
}

test('customer custom descriptions persist as actual values in detail, bootstrap, export and audit',async t=>{
 const f=await fixture(t),created=await f.req('u3','/records/customers','POST',{name:'自定义资料客户',ownerId:'u3',type:'  品牌运营商  ',industry:'文创设计',source:'线下活动'});
 assert.equal(created.status,200);assert.equal(created.data.type,'品牌运营商');
 let r=created.data;const update=await f.req('u3','/records/customers/'+r.id,'PUT',{version:r.version,industry:'  数字内容服务  '});
 assert.equal(update.status,200);r=update.data;assert.equal(r.industry,'数字内容服务');assert.equal(r.source,'线下活动');
 const detail=await f.req('u3','/records/customers/'+r.id);assert.equal(detail.data.type,'品牌运营商');assert.equal(detail.data.industry,'数字内容服务');
 const boot=(await f.req('u3','/bootstrap')).data;assert.equal(boot.records.customers.find(c=>c.id===r.id).source,'线下活动');
 const copy=createStore(f.file);assert.equal(copy.get('customers',r.id).industry,'数字内容服务');copy.db.close();
 assert.ok(f.store.logs().some(log=>log.object===r.name&&log.changes?.industry?.before==='文创设计'&&log.changes?.industry?.after==='数字内容服务'));
 const response=await f.raw('u1','/export/customers','POST',{ids:[r.id]});assert.equal(response.status,200);
 const workbook=XLSX.read(Buffer.from(await response.arrayBuffer()),{type:'buffer'}),row=XLSX.utils.sheet_to_json(workbook.Sheets['数据'])[0];
 assert.equal(row['客户类型'],'品牌运营商');assert.equal(row['所属行业'],'数字内容服务');assert.equal(row['客户来源'],'线下活动');
});

test('custom descriptions reject invalid types, whitespace and overlong values while optional blanks remain valid',async t=>{
 const f=await fixture(t),base={name:'自定义校验客户',ownerId:'u3'};
 for(const type of [{},[],123,false,'   ','字'.repeat(101)]){
  const result=await f.req('u3','/records/customers','POST',{...base,type});assert.equal(result.status,400,JSON.stringify(type));
 }
 const created=await f.req('u3','/records/customers','POST',{...base,type:'字'.repeat(100),industry:'',source:null});assert.equal(created.status,200);assert.equal(created.data.type.length,100);
 const blank=await f.req('u3','/records/customers/'+created.data.id,'PUT',{version:created.data.version,type:''});assert.equal(blank.status,200);assert.equal(blank.data.type,'');
 const supplier=f.store.all('suppliers')[0],supplierBlank=await f.req('u1','/records/suppliers/'+supplier.id,'PUT',{version:supplier.version,type:''});assert.equal(supplierBlank.status,200);assert.equal(supplierBlank.data.type,'');
});

test('legacy other values remain editable and custom descriptions can be replaced with a preset',async t=>{
 const f=await fixture(t);let r=(await f.req('u3','/records/customers','POST',{name:'旧其他资料',ownerId:'u3',type:'其他',industry:'其他',source:'其他'})).data;
 const edit=await f.req('u3','/records/customers/'+r.id,'PUT',{version:r.version,notes:'仅更新备注'});assert.equal(edit.status,200);assert.equal(edit.data.type,'其他');r=edit.data;
 const custom=await f.req('u3','/records/customers/'+r.id,'PUT',{version:r.version,type:'设计公司'});assert.equal(custom.status,200);r=custom.data;
 const preset=await f.req('u3','/records/customers/'+r.id,'PUT',{version:r.version,type:'经销商'});assert.equal(preset.status,200);assert.equal(preset.data.type,'经销商');
});

test('all active descriptive selects marked as custom accept actual text, while workflow and classification enums stay closed',async t=>{
 const f=await fixture(t),boot=(await f.req('u1','/bootstrap')).data;
 const open=Object.fromEntries(Object.entries(boot.schemas).map(([m,s])=>[m,s.fields.filter(field=>field.allowCustom).map(field=>field.key)]));
 assert.deepEqual(open,{business:['deliveryMethod','payment'],customers:['type','industry','source'],suppliers:['type','payment'],contacts:['decisionRole'],followups:['type'],purchases:['payment']});
 for(const module of ['suppliers','contacts','followups']){
  const existing=f.store.all(module)[0],body=Object.fromEntries(open[module].map(key=>[key,`自定义${key}`]));
  const result=await f.req('u1',`/records/${module}/${existing.id}`,'PUT',{version:existing.version,...body});assert.equal(result.status,200,module);
  for(const [key,value] of Object.entries(body))assert.equal(result.data[key],value);
 }
 for(const [module,original] of [['business',f.store.all('quotes')[0]],['purchases',f.store.all('purchases')[0]]]){
  const body=Object.fromEntries(open[module].map(key=>[key,`自定义${key}`]));
  const result=await f.req('u1',`/records/${module}`,'POST',{...original,...body});assert.equal(result.status,200,module);
  for(const [key,value] of Object.entries(body))assert.equal(result.data[key],value);
 }
 const c=f.store.all('customers')[0];
 for(const body of [{level:'S级'},{status:'暂时休眠'}])assert.equal((await f.req('u1',`/records/customers/${c.id}`,'PUT',{version:c.version,...body})).status,400);
 const followup=f.store.all('followups')[0];assert.equal((await f.req('u1',`/records/followups/${followup.id}`,'PUT',{version:followup.version,result:'自定义结果'})).status,400);
 const original=f.store.all('quotes')[0];assert.equal((await f.req('u1','/records/business','POST',{...original,taxRate:'随意税率'})).status,400);
});

test('legacy quotation and sales schemas retain compatible descriptive custom values',async t=>{
 const f=await fixture(t,{mergeBusiness:false});
 for(const [module,fields] of [['quotes',{deliveryMethod:'专线配送',payment:'按合同约定'}],['sales',{source:'客户返单',payment:'按合同约定'}]]){
  const result=await f.req('u1',`/records/${module}`,'POST',{...f.store.all(module)[0],...fields});assert.equal(result.status,200,module);
  for(const [key,value] of Object.entries(fields))assert.equal(result.data[key],value);
 }
});

test('custom descriptions keep permission and version checks on writes',async t=>{
 const f=await fixture(t),foreign=f.store.all('customers').find(c=>c.ownerId==='u4');
 assert.equal((await f.req('u3',`/records/customers/${foreign.id}`,'PUT',{version:foreign.version,type:'任意分类'})).status,404);
 const own=f.store.all('customers').find(c=>c.ownerId==='u3');
 const first=await f.req('u3',`/records/customers/${own.id}`,'PUT',{version:own.version,type:'定制渠道'});assert.equal(first.status,200);
 assert.equal((await f.req('u3',`/records/customers/${own.id}`,'PUT',{version:own.version,type:'过期写入'})).status,409);
 assert.equal(f.store.get('customers',own.id).type,'定制渠道');
});
