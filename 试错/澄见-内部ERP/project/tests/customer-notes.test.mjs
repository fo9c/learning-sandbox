import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import XLSX from 'xlsx';
import {createStore} from '../server/store.mjs';
import {createApp} from '../server/index.mjs';
import {migrateCustomerNotes} from '../server/customer-notes.mjs';

function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'chengjian-customer-notes-')),file=join(dir,'test.sqlite'),store=createStore(file);
 t.after(()=>{store.db.close();rmSync(dir,{recursive:true,force:true})});
 return {dir,file,store,backupDir:join(dir,'backups')};
}

test('customer tag migration preserves notes, avoids duplicate text, backs up originals and is idempotent',t=>{
 const f=fixture(t),first=f.store.get('customers','KH202609001'),second=f.store.get('customers','KH202609002'),third=f.store.get('customers','KH202609003'),untouched=f.store.get('customers','KH202609004');
 const original={...first,notes:'  重点客户，需要按时交付。\n',tags:['重点客户',' 长期合作 ','长期合作','偏好邮件沟通','']};
 f.store.put('customers',original);
 f.store.put('customers',{...second,notes:'样品测试：请及时回访。',tags:['样品测试']});
 f.store.put('customers',{...third,notes:'',tags:['新品合作'],deletedAt:'2026-09-01'});
 delete untouched.tags;f.store.put('customers',untouched);
 const history=f.store.logs();
 migrateCustomerNotes(f.store,f.backupDir);
 const migrated=f.store.get('customers',first.id);
 assert.equal(migrated.notes,'  重点客户，需要按时交付。\n补充信息：长期合作、偏好邮件沟通');
 assert.equal(migrated.tags,undefined);assert.equal(migrated.version,original.version+1);
 assert.equal(f.store.get('customers',second.id).notes,'样品测试：请及时回访。');
 assert.equal(f.store.get('customers',third.id).notes,'补充信息：新品合作');
 assert.equal(f.store.get('customers',third.id).deletedAt,'2026-09-01');
 assert.deepEqual(f.store.get('customers',untouched.id),untouched);
 assert.ok(f.store.all('customers').every(c=>!Object.hasOwn(c,'tags')));
 const migration=JSON.parse(f.store.db.prepare("SELECT value FROM meta WHERE key='customerTagsToNotesV1'").get().value);
 const snapshot=createStore(migration.backup);
 assert.deepEqual(snapshot.get('customers',first.id),original);
 assert.equal(snapshot.db.prepare('PRAGMA quick_check').get().quick_check,'ok');snapshot.db.close();
 const audit=f.store.logs().find(log=>log.action==='标签归入备注'&&log.recordId===first.id);
 assert.deepEqual(audit.changes.tags.before,original.tags);assert.equal(audit.changes.notes.before,original.notes);assert.equal(audit.changes.notes.after,migrated.notes);
 for(const old of history)assert.deepEqual(f.store.logs().find(log=>log.id===old.id),old);
 const after=f.store.all('customers'),auditCount=f.store.logs().length,backups=readdirSync(f.backupDir);
 migrateCustomerNotes(f.store,f.backupDir);
 assert.deepEqual(f.store.all('customers'),after);assert.equal(f.store.logs().length,auditCount);assert.deepEqual(readdirSync(f.backupDir),backups);
 const reopened=createStore(f.file);assert.deepEqual(reopened.get('customers',first.id),migrated);reopened.db.close();
});

test('failed migration rolls back records and marker while retaining a readable recovery backup',t=>{
 const f=fixture(t),before=f.store.all('customers'),logs=f.store.logs();
 f.store.db.exec("CREATE TRIGGER fail_customer_migration BEFORE INSERT ON audit WHEN json_extract(NEW.payload,'$.action')='标签归入备注' BEGIN SELECT RAISE(ABORT,'test migration audit failure'); END;");
 assert.throws(()=>migrateCustomerNotes(f.store,f.backupDir),/test migration audit failure/);
 assert.deepEqual(f.store.all('customers'),before);assert.deepEqual(f.store.logs(),logs);
 assert.equal(f.store.db.prepare("SELECT value FROM meta WHERE key='customerTagsToNotesV1'").get(),undefined);
 const recoveryFiles=readdirSync(f.backupDir);assert.equal(recoveryFiles.length,1);
 const copy=createStore(join(f.backupDir,recoveryFiles[0]));assert.deepEqual(copy.all('customers'),before);copy.db.close();
 f.store.db.exec('DROP TRIGGER fail_customer_migration');migrateCustomerNotes(f.store,f.backupDir);
 assert.equal(readdirSync(f.backupDir).length,2);assert.ok(f.store.all('customers').every(c=>c.tags===undefined));
});

async function apiFixture(t){
 const dir=mkdtempSync(join(tmpdir(),'chengjian-customer-notes-api-')),file=join(dir,'test.sqlite'),originalStore=createStore(file);
 const original=originalStore.get('customers','KH202609002');originalStore.put('customers',{...original,notes:'原始备注',tags:['样品测试','重点客户']});originalStore.db.close();
 const {app,store}=createApp({allowDemoAuth:true,file,mergeBusiness:false}),server=app.listen(0,'127.0.0.1');
 t.after(async()=>{if(server.listening)await new Promise(resolve=>server.close(resolve));store.db.close();rmSync(dir,{recursive:true,force:true})});
 await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject)});
 const base='http://127.0.0.1:'+server.address().port,cookies={};
 for(const userId of ['u1','u3']){const r=await fetch(base+'/api/demo-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId})});cookies[userId]=r.headers.get('set-cookie').split(';')[0]}
 const raw=(user,path,method='GET',body)=>fetch(base+'/api'+path,{method,headers:{cookie:cookies[user],'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 const req=async(...args)=>{const r=await raw(...args);return {status:r.status,data:await r.json()}};
 return {store,original,raw,req};
}

test('startup migration blocks stale writes and removes retired tags from detail, schema and export',async t=>{
 const f=await apiFixture(t),path='/records/customers/'+f.original.id;
 const stale=await f.req('u3',path,'PUT',{version:f.original.version,notes:'旧页面备注',tags:['旧页面标签']});assert.equal(stale.status,409);
 const detail=(await f.req('u3',path)).data;
 assert.equal(detail.notes,'原始备注\n补充信息：样品测试、重点客户');assert.equal(detail.tags,undefined);
 const update=await f.req('u3',path,'PUT',{version:detail.version,type:'经销商',tags:['不能复活']});assert.equal(update.status,200);assert.equal(update.data.tags,undefined);assert.equal(update.data.notes,detail.notes);
 const create=await f.req('u3','/records/customers','POST',{name:'只有备注的新客户',ownerId:'u3',notes:'直接填写补充信息',tags:['不能新增']});assert.equal(create.status,200);assert.equal(create.data.tags,undefined);
 const boot=(await f.req('u3','/bootstrap')).data;assert.ok(boot.schemas.customers.fields.every(field=>field.key!=='tags'));assert.ok(boot.records.customers.every(c=>c.tags===undefined));
 const response=await f.raw('u3','/export/customers','POST',{ids:[detail.id]});assert.equal(response.status,200);
 const workbook=XLSX.read(Buffer.from(await response.arrayBuffer()),{type:'buffer'}),row=XLSX.utils.sheet_to_json(workbook.Sheets['数据'])[0];
 assert.equal(row['备注'],detail.notes);assert.equal(row['tags'],undefined);assert.equal(row['客户标签'],undefined);
 assert.equal(f.store.get('customers',detail.id).tags,undefined);
});

test('merged customer notes obey existing field permissions for reads, edits and exports',async t=>{
 const f=await apiFixture(t),path='/records/customers/'+f.original.id,stored=f.store.get('customers',f.original.id);
 f.store.put('users',{...f.store.get('users','u3'),hidden:['notes']});
 const detail=(await f.req('u3',path)).data;assert.equal(detail.notes,undefined);assert.equal(detail.tags,undefined);
 const update=await f.req('u3',path,'PUT',{version:stored.version,notes:'试图覆盖隐藏信息',tags:['试图绕过权限']});assert.equal(update.status,200);assert.equal(update.data.notes,undefined);assert.equal(update.data.tags,undefined);
 assert.equal(f.store.get('customers',stored.id).notes,stored.notes);
 const boot=(await f.req('u3','/bootstrap')).data;assert.ok(boot.records.customers.every(c=>c.notes===undefined&&c.tags===undefined));
 const response=await f.raw('u3','/export/customers','POST',{ids:[stored.id]});assert.equal(response.status,200);
 const workbook=XLSX.read(Buffer.from(await response.arrayBuffer()),{type:'buffer'}),row=XLSX.utils.sheet_to_json(workbook.Sheets['数据'])[0];assert.equal(row['备注'],undefined);assert.equal(row['tags'],undefined);
 assert.equal((await f.req('u3','/audit')).status,403);
});
