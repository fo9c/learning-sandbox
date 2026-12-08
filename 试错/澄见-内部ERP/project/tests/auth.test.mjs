import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createApp} from '../server/index.mjs';
import {isLoopback} from '../server/auth.mjs';

const ADMIN='Admin-Test-926!',TEMP='Temporary-926!',CHANGED='Personal-New-926!';
async function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'chengjian-auth-')),file=join(dir,'test.sqlite');
 let current,server,base;
 async function start(){current=createApp({file});server=current.app.listen(0,'127.0.0.1');await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject)});base='http://127.0.0.1:'+server.address().port;}
 async function stop(){await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()});current.store.db.close()}
 await start();t.after(async()=>{await stop();rmSync(dir,{recursive:true,force:true})});
 async function req(path,{method='GET',body,cookie,headers={}}={}){const response=await fetch(base+'/api'+path,{method,headers:{'Content-Type':'application/json',...(cookie?{cookie}:{}),...headers},...(body!==undefined?{body:JSON.stringify(body)}:{})});return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0],headers:response.headers};}
 const setup=()=>req('/auth/setup',{method:'POST',body:{username:'admin',password:ADMIN}});
 const login=(username,password,extra={})=>req('/auth/login',{method:'POST',body:{username,password,...extra}});
 const reset=(cookie,id,password=TEMP)=>req('/users/'+id+'/password',{method:'POST',cookie,body:{password}});
 return {dir,file,req,setup,login,reset,get store(){return current.store},async restart(){await stop();await start()}};
}

test('default API requires login, hides demo account switching, and creates auth backup only once',async t=>{
 const f=await fixture(t),status=await f.req('/auth/status');
 assert.equal(status.status,200);assert.equal(status.body.initialized,false);assert.equal(status.body.needsSetup,true);assert.equal(status.body.adminUsername,'admin');assert.equal(status.body.organizationName,'澄见商贸');
 for(const path of ['/bootstrap','/team','/storage','/admin/roles','/auth/me'])assert.equal((await f.req(path)).status,401,path);
 assert.equal((await f.req('/demo-accounts')).status,404);assert.equal((await f.req('/demo-session',{method:'POST',body:{userId:'u1'}})).status,404);
 const backups=readdirSync(join(f.dir,'backups'));await f.restart();assert.deepEqual(readdirSync(join(f.dir,'backups')),backups);
});

test('setup binds only an existing administrator with a valid password and is atomic',async t=>{
 const f=await fixture(t);assert.equal((await f.req('/auth/setup',{method:'POST',body:{username:'chen',password:ADMIN}})).status,400);
 for(const password of ['',123,null,{}])assert.equal((await f.req('/auth/setup',{method:'POST',body:{username:'admin',password}})).status,400);
 const results=await Promise.all([f.setup(),f.setup()]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 const result=results.find(r=>r.status===200);assert.equal(result.body.user.id,'u1');assert.deepEqual(result.body.user.roleIds,['admin']);assert.equal(result.body.mustChangePassword,false);
 assert.match(result.headers.get('set-cookie'),/HttpOnly/);assert.match(result.headers.get('set-cookie'),/SameSite=Strict/);assert.doesNotMatch(result.headers.get('set-cookie'),/Max-Age/);
 const status=(await f.req('/auth/status')).body;assert.equal(status.initialized,true);assert.equal(status.needsSetup,false);assert.equal(status.adminUsername,undefined);
 assert.equal((await f.req('/bootstrap',{cookie:result.cookie})).status,200);assert.equal((await f.setup()).status,409);
 assert.equal(f.store.all('users').length,7);
 assert.deepEqual(['127.0.0.1','::1','::ffff:127.0.0.1'].map(isLoopback),[true,true,true]);assert.equal(isLoopback('192.168.1.5'),false);
});

test('credentials are salted hashes separate from users and sessions persist as token hashes through restart',async t=>{
 const f=await fixture(t),setup=await f.setup();assert.equal((await f.reset(setup.cookie,'u3',ADMIN)).status,200);
 const a=f.store.db.prepare('SELECT * FROM authCredentials WHERE userId=?').get('u1'),b=f.store.db.prepare('SELECT * FROM authCredentials WHERE userId=?').get('u3');
 assert.notEqual(a.salt,b.salt);assert.notEqual(a.passwordHash,b.passwordHash);assert.equal(a.passwordHash.length,128);
 const remembered=await f.login('admin',ADMIN,{remember:true,roleIds:['employee'],userId:'u3'});assert.equal(remembered.status,200);assert.deepEqual(remembered.body.user.roleIds,['admin']);assert.match(remembered.headers.get('set-cookie'),/Max-Age=604800/);
 const token=remembered.cookie.split('=')[1],session=f.store.db.prepare('SELECT * FROM authSessions WHERE tokenHash=?').get(createHash('sha256').update(token).digest('hex'));
 assert.equal(session.userId,'u1');assert.equal(session.expiresAt-session.createdAt,7*86400000);assert.ok(!JSON.stringify(session).includes(token));
 for(const path of ['/bootstrap','/team']){const data=await f.req(path,{cookie:setup.cookie}),serialized=JSON.stringify(data.body);assert.equal(data.status,200);for(const secret of [ADMIN,a.salt,a.passwordHash,b.salt,b.passwordHash])assert.ok(!serialized.includes(secret),path)}
 assert.ok(!JSON.stringify(f.store.all('users')).includes('password'));assert.ok(!JSON.stringify(f.store.logs()).includes(ADMIN));
 await f.restart();const me=await f.req('/auth/me',{cookie:remembered.cookie});assert.equal(me.status,200);assert.equal(me.body.user.id,'u1');
});

test('unknown, unset, disabled and wrong-password accounts produce the same login error',async t=>{
 const f=await fixture(t),setup=await f.setup();await f.reset(setup.cookie,'u3');const u=f.store.get('users','u3');f.store.put('users',{...u,status:'禁用'});
 const cases=[['missing',ADMIN],['chen',TEMP],['shen',TEMP],['admin','bad password'],['admin',{}]];
 for(const [username,password] of cases){const response=await f.login(username,password);assert.equal(response.status,401);assert.equal(response.body.error,'账号或密码错误');assert.equal(response.cookie,undefined)}
});

test('login attempts are rate limited equally for unknown and existing usernames',async t=>{
 const f=await fixture(t);await f.setup();
 for(const username of ['missing','admin']){for(let i=0;i<8;i++)assert.equal((await f.login(username,'wrong password')).status,401);const blocked=await f.login(username,ADMIN);assert.equal(blocked.status,429);assert.equal(blocked.headers.get('retry-after'),'900');assert.equal(blocked.body.error,'登录尝试过多，请15分钟后重试')}
});

test('temporary credentials only allow password change and logout; change invalidates all earlier sessions',async t=>{
 const f=await fixture(t),setup=await f.setup();await f.reset(setup.cookie,'u3');const first=await f.login('chen',TEMP),second=await f.login('chen',TEMP);
 assert.equal(first.status,200);assert.equal(first.body.mustChangePassword,true);assert.equal(first.body.user.hasPassword,true);
 for(const path of ['/bootstrap','/team','/records/customers/KH202609001']){const blocked=await f.req(path,{cookie:first.cookie});assert.equal(blocked.status,403);assert.equal(blocked.body.code,'PASSWORD_CHANGE_REQUIRED')}
 assert.equal((await f.req('/auth/me',{cookie:first.cookie})).body.mustChangePassword,true);
 assert.equal((await f.req('/auth/change-password',{method:'POST',cookie:first.cookie,body:{currentPassword:'incorrect',password:CHANGED}})).status,400);
 assert.equal((await f.req('/auth/change-password',{method:'POST',cookie:first.cookie,body:{currentPassword:TEMP,password:''}})).status,400);
 const change=await f.req('/auth/change-password',{method:'POST',cookie:first.cookie,body:{currentPassword:TEMP,password:CHANGED}});assert.equal(change.status,200);assert.equal(change.body.mustChangePassword,false);assert.notEqual(change.cookie,first.cookie);
 assert.equal((await f.req('/bootstrap',{cookie:first.cookie})).status,401);assert.equal((await f.req('/bootstrap',{cookie:second.cookie})).status,401);assert.equal((await f.req('/bootstrap',{cookie:change.cookie})).status,200);
 assert.equal((await f.login('chen',TEMP)).status,401);assert.equal((await f.login('chen',CHANGED)).status,200);
 const logout=await f.req('/auth/logout',{method:'POST',cookie:change.cookie,body:{}});assert.equal(logout.status,200);assert.match(logout.headers.get('set-cookie'),/Expires=Thu, 01 Jan 1970/);assert.equal((await f.req('/bootstrap',{cookie:change.cookie})).status,401);
});

test('supervisor can reset only direct employees and employee cannot reset any account',async t=>{
 const f=await fixture(t),setup=await f.setup();await f.reset(setup.cookie,'u2');const lead=await f.login('shen',TEMP),changed=await f.req('/auth/change-password',{method:'POST',cookie:lead.cookie,body:{currentPassword:TEMP,password:CHANGED}});
 assert.equal(changed.status,200);assert.equal((await f.reset(changed.cookie,'u3')).status,200);
 for(const id of ['u1','u2','u5','u6','missing'])assert.equal((await f.reset(changed.cookie,id)).status,403,id);
 const emp=await f.login('chen',TEMP),empChanged=await f.req('/auth/change-password',{method:'POST',cookie:emp.cookie,body:{currentPassword:TEMP,password:CHANGED}});
 assert.equal((await f.reset(empChanged.cookie,'u4')).status,403);assert.equal((await f.reset(setup.cookie,'u1')).status,403);
});

test('creating an employee stores initial credentials atomically and never audits the plaintext password',async t=>{
 const f=await fixture(t),setup=await f.setup(),body={name:'新员工',username:'auth-new',departmentId:'D11',roleIds:['employee'],managerId:'u2',password:TEMP};
 const count=f.store.all('users').length;for(const password of ['',123,null,{}])assert.equal((await f.req('/users',{method:'POST',cookie:setup.cookie,body:{...body,password}})).status,400);assert.equal(f.store.all('users').length,count);
 const created=await f.req('/users',{method:'POST',cookie:setup.cookie,body});assert.equal(created.status,200);assert.equal(created.body.hasPassword,true);assert.equal(created.body.mustChangePassword,true);assert.equal(created.body.demo,false);assert.equal(created.body.password,undefined);
 const saved=f.store.get('users',created.body.id);assert.equal(saved.password,undefined);assert.ok(!JSON.stringify(f.store.logs()).includes(TEMP));assert.equal((await f.login(body.username,TEMP)).body.mustChangePassword,true);
 assert.equal((await f.req('/users',{method:'POST',cookie:setup.cookie,body})).status,409);assert.equal(f.store.all('users').length,count+1);
 const createAdmin=await f.req('/users',{method:'POST',cookie:setup.cookie,body:{name:'备用管理员',username:'admin-two',departmentId:'D0',roleIds:['admin'],managerId:null,password:TEMP}});assert.equal(createAdmin.status,200);assert.equal(createAdmin.body.managerId,'');
});

test('nonempty passwords accept one digit, Chinese and more than 128 characters throughout the account lifecycle',async t=>{
 for(const [label,password] of [['one digit','1'],['Chinese','中文密码'],['over 128 characters','x'.repeat(129)+'终']])await t.test(label,async t=>{
  const f=await fixture(t),setup=await f.req('/auth/setup',{method:'POST',body:{username:'admin',password}});
  assert.equal(setup.status,200);assert.equal((await f.login('admin',password)).status,200);
  assert.equal((await f.login('admin',password.slice(0,-1)+'错')).status,401,'the entire password must be checked');
  const reset=await f.reset(setup.cookie,'u3',password);assert.equal(reset.status,200);
  const first=await f.login('chen',password),second=await f.login('chen',password);
  assert.equal(first.status,200);assert.equal(first.body.mustChangePassword,true);assert.equal(second.status,200);
  for(const invalid of ['',123,null,{}]){
   assert.equal((await f.reset(setup.cookie,'u3',invalid)).status,400);
   assert.equal((await f.req('/auth/change-password',{method:'POST',cookie:first.cookie,body:{currentPassword:password,password:invalid}})).status,400);
  }
  const change=await f.req('/auth/change-password',{method:'POST',cookie:first.cookie,body:{currentPassword:password,password}});
  assert.equal(change.status,200,'the same password can be saved again');assert.equal(change.body.mustChangePassword,false);assert.notEqual(change.cookie,first.cookie);
  assert.equal((await f.req('/bootstrap',{cookie:first.cookie})).status,401);assert.equal((await f.req('/bootstrap',{cookie:second.cookie})).status,401);assert.equal((await f.req('/bootstrap',{cookie:change.cookie})).status,200);
  assert.equal((await f.login('chen',password)).status,200);
  const created=await f.req('/users',{method:'POST',cookie:setup.cookie,body:{name:'自由密码员工',username:'flexible-password',departmentId:'D11',roleIds:['employee'],managerId:'u2',password}});
  assert.equal(created.status,200);assert.equal(created.body.mustChangePassword,true);
  const createdLogin=await f.login('flexible-password',password);assert.equal(createdLogin.status,200);assert.equal(createdLogin.body.mustChangePassword,true);
  await f.restart();assert.equal((await f.login('admin',password)).status,200);assert.equal((await f.login('flexible-password',password)).status,200);
 });
});

test('password reset, expiry, disabling and logout invalidate access immediately',async t=>{
 const f=await fixture(t),setup=await f.setup();await f.reset(setup.cookie,'u3');const a=await f.login('chen',TEMP);await f.reset(setup.cookie,'u3',CHANGED);assert.equal((await f.req('/auth/me',{cookie:a.cookie})).status,401);
 const b=await f.login('chen',CHANGED),user=f.store.get('users','u3');f.store.put('users',{...user,status:'禁用'});assert.equal((await f.req('/auth/me',{cookie:b.cookie})).status,401);
 const c=await f.login('admin',ADMIN);f.store.db.prepare('UPDATE authSessions SET expiresAt=?').run(Date.now()-1);assert.equal((await f.req('/bootstrap',{cookie:c.cookie})).status,401);assert.equal(f.store.db.prepare('SELECT COUNT(*) AS count FROM authSessions').get().count,0);
});

test('cross-origin auth mutation is denied and request-supplied identities cannot choose a role',async t=>{
 const f=await fixture(t);assert.equal((await f.req('/auth/setup',{method:'POST',headers:{origin:'http://malicious.example'},body:{username:'admin',password:ADMIN}})).status,403);
 const setup=await f.setup();await f.reset(setup.cookie,'u3');const employee=await f.login('chen',TEMP,{userId:'u1',role:'admin',roleIds:['admin']});assert.deepEqual(employee.body.user.roleIds,['employee']);
 assert.equal((await f.req('/auth/change-password',{method:'POST',cookie:employee.cookie,headers:{origin:'http://malicious.example'},body:{currentPassword:TEMP,password:CHANGED}})).status,403);
 assert.equal((await f.login('chen',TEMP)).status,200);
});

test('an audit failure rolls back both new-account credentials and password resets',async t=>{
 const f=await fixture(t),setup=await f.setup(),original=f.store.audit,count=f.store.all('users').length;
 let failAction='新增账号';f.store.audit=entry=>{if(entry.action===failAction){failAction='';throw new Error('simulated audit failure')}return original(entry)};
 const failed=await f.req('/users',{method:'POST',cookie:setup.cookie,body:{name:'原子新增',username:'atomic-new',departmentId:'D11',roleIds:['employee'],managerId:'u2',password:TEMP}});
 assert.equal(failed.status,500);assert.equal(f.store.all('users').length,count);assert.equal(f.store.db.prepare('SELECT COUNT(*) AS count FROM authCredentials').get().count,1);
 await f.reset(setup.cookie,'u3');const before=f.store.db.prepare('SELECT * FROM authCredentials WHERE userId=?').get('u3'),login=await f.login('chen',TEMP);
 failAction='重置登录密码';assert.equal((await f.reset(setup.cookie,'u3',CHANGED)).status,500);assert.deepEqual(f.store.db.prepare('SELECT * FROM authCredentials WHERE userId=?').get('u3'),before);assert.equal((await f.req('/auth/me',{cookie:login.cookie})).status,200);
});
