import {createHash,randomBytes,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {policy} from './policy.mjs';

const derive=promisify(scrypt),SESSION_COOKIE='cj_session';
const DAY=86400000,LOGIN_WINDOW=15*60*1000;
const SCRYPT_OPTIONS={N:32768,r:8,p:1,maxmem:64*1024*1024};
const digest=value=>createHash('sha256').update(value).digest('hex');
const asyncRoute=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
export const isLoopback=address=>address==='127.0.0.1'||address==='::1'||address==='::ffff:127.0.0.1';
const admin=user=>user?.roleIds?.includes('admin');

export function createAuth({store,backupDir,error,audit,allowDemoAuth=false}){
 if(!store.db.prepare("SELECT value FROM meta WHERE key='passwordAuthV1'").get()){
  const backup=join(backupDir,`chengjian-${Date.now()}${randomBytes(2).readUInt16BE()}.sqlite`);
  store.db.exec(`VACUUM INTO '${backup.replaceAll("'","''")}'`);
  store.transaction(()=>{
   store.db.exec('CREATE TABLE IF NOT EXISTS authCredentials(userId TEXT PRIMARY KEY,salt TEXT NOT NULL,passwordHash TEXT NOT NULL,mustChangePassword INTEGER NOT NULL DEFAULT 0,version INTEGER NOT NULL DEFAULT 1,updatedAt INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS authSessions(tokenHash TEXT PRIMARY KEY,userId TEXT NOT NULL,credentialVersion INTEGER NOT NULL,expiresAt INTEGER NOT NULL,createdAt INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS authSessions_userId ON authSessions(userId); CREATE INDEX IF NOT EXISTS authSessions_expiresAt ON authSessions(expiresAt);');
   store.db.prepare('INSERT INTO meta(key,value) VALUES(?,?)').run('passwordAuthV1',JSON.stringify({at:new Date().toISOString(),backup}));
  });
 }
 const credential=id=>store.db.prepare('SELECT * FROM authCredentials WHERE userId=?').get(id);
 const initialized=()=>store.all('users').some(u=>admin(u)&&!!credential(u.id));
 const userSummary=user=>{const c=credential(user.id);return {...user,hasPassword:!!c,mustChangePassword:!!c?.mustChangePassword}};
 const prune=()=>store.db.prepare('DELETE FROM authSessions WHERE expiresAt<=?').run(Date.now());
 prune();
 const validatePassword=password=>{if(typeof password!=='string'||!password.length)error(400,'请输入密码');};
 const preparePassword=async password=>{validatePassword(password);const salt=randomBytes(16).toString('hex'),key=await derive(password,salt,64,SCRYPT_OPTIONS);return {salt,passwordHash:key.toString('hex')}};
 const savePassword=(id,prepared,mustChangePassword)=>{
  store.db.prepare('INSERT INTO authCredentials(userId,salt,passwordHash,mustChangePassword,version,updatedAt) VALUES(?,?,?,?,1,?) ON CONFLICT(userId) DO UPDATE SET salt=excluded.salt,passwordHash=excluded.passwordHash,mustChangePassword=excluded.mustChangePassword,version=authCredentials.version+1,updatedAt=excluded.updatedAt').run(id,prepared.salt,prepared.passwordHash,mustChangePassword?1:0,Date.now());
  store.db.prepare('DELETE FROM authSessions WHERE userId=?').run(id);
 };
 const verify=async(password,c)=>{
  const input=typeof password==='string'&&password.length>0?password:'invalid password';
  const key=await derive(input,c?.salt||'00000000000000000000000000000000',64,SCRYPT_OPTIONS);
  return timingSafeEqual(key,Buffer.from(c?.passwordHash||'00'.repeat(64),'hex'))&&typeof password==='string'&&password.length>0&&!!c;
 };
 const cookieOptions=req=>({httpOnly:true,sameSite:'strict',secure:req.secure,path:'/'});
 const tokenFrom=req=>req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith(SESSION_COOKIE+'='))?.slice(SESSION_COOKIE.length+1);
 const issue=(req,res,user,remember=false)=>{
  prune();const token=randomBytes(32).toString('hex'),now=Date.now(),lifetime=remember?7*DAY:12*60*60*1000;
  store.db.prepare('INSERT INTO authSessions(tokenHash,userId,credentialVersion,expiresAt,createdAt) VALUES(?,?,?,?,?)').run(digest(token),user.id,credential(user.id)?.version||0,now+lifetime,now);
  res.cookie(SESSION_COOKIE,token,{...cookieOptions(req),...(remember?{maxAge:lifetime}:{})});
 };
 const sessionsForTests=new Map(),attempts=new Map();
 const checkRate=(req,username)=>{
  const now=Date.now();for(const [key,value] of attempts)if(value.until<=now)attempts.delete(key);
  const keys=[[`user:${digest(username)}`,8],[`ip:${digest(req.socket.remoteAddress||'unknown')}`,60]];
  if(keys.some(([key,max])=>(attempts.get(key)?.count||0)>=max)){req.authRetryAfter=900;error(429,'登录尝试过多，请15分钟后重试');}
  for(const [key] of keys){const value=attempts.get(key)||{count:0,until:now+LOGIN_WINDOW};value.count++;attempts.set(key,value)}
 };
 const refreshActor=req=>{
  const user=store.get('users',req.user.id),token=tokenFrom(req);
  if(!user||user.status!=='正常')error(401,'请重新登录');
  if(!(allowDemoAuth&&sessionsForTests.get(token)===user.id)){
   const session=token&&store.db.prepare('SELECT * FROM authSessions WHERE tokenHash=?').get(digest(token)),c=credential(user.id);
   if(!session||session.expiresAt<=Date.now()||session.credentialVersion!==c?.version)error(401,'请重新登录');
  }
  req.user=user;req.p=policy(store,user);
 };
 const authenticate=(req,res,next)=>{
  const token=tokenFrom(req);let user;
  if(allowDemoAuth&&sessionsForTests.has(token))user=store.get('users',sessionsForTests.get(token));
  else if(typeof token==='string'&&/^[a-f0-9]{64}$/.test(token)){
   prune();const session=store.db.prepare('SELECT * FROM authSessions WHERE tokenHash=?').get(digest(token));
   if(session){const c=credential(session.userId);if(c&&c.version===session.credentialVersion){user=store.get('users',session.userId);req.authSession=session;req.mustChangePassword=!!c.mustChangePassword;}}
  }
  if(!user||user.status!=='正常')return res.status(401).json({error:'请登录后继续',code:'AUTH_REQUIRED'});
  req.user=user;req.p=policy(store,user);next();
 };
 function installPublic(app){
  app.use('/api/auth',(req,res,next)=>{req.authSensitive=true;next()});
  app.get('/api/auth/status',(req,res)=>{const ready=initialized();res.json({initialized:ready,needsSetup:!ready,organizationName:store.get('departments','D0')?.name||'澄见工作台',...(!ready&&isLoopback(req.socket.remoteAddress)?{adminUsername:store.all('users').find(u=>admin(u)&&u.status==='正常')?.username}:{})})});
  app.post('/api/auth/setup',asyncRoute(async(req,res)=>{
   if(!isLoopback(req.socket.remoteAddress))error(403,'首次管理员设置请在服务器本机完成');
   if(initialized())error(409,'管理员已经初始化，请直接登录');
   const username=typeof req.body.username==='string'?req.body.username.trim():'';
   const user=store.all('users').find(u=>u.username===username&&admin(u)&&u.status==='正常');
   if(!user)error(400,'请填写现有管理员的登录账号');
   const prepared=await preparePassword(req.body.password);
   store.transaction(()=>{if(initialized())error(409,'管理员已经初始化，请直接登录');const current=store.get('users',user.id);if(!admin(current)||current.status!=='正常'||current.username!==username)error(409,'管理员资料已变化，请重试');savePassword(user.id,prepared,false);issue(req,res,current);audit({...req,user:current},'users','初始化管理员登录',current.name)});
   res.json({user:userSummary(user),mustChangePassword:false});
  }));
  app.post('/api/auth/login',asyncRoute(async(req,res)=>{
   const username=typeof req.body.username==='string'?req.body.username.trim().slice(0,101):'';
   checkRate(req,username);
   const user=store.all('users').find(u=>u.username===username),c=user&&credential(user.id),valid=await verify(req.body.password,c);
   if(!valid||!user||user.status!=='正常')error(401,'账号或密码错误');
   store.transaction(()=>{const current=store.get('users',user.id),latest=credential(user.id);if(current?.status!=='正常'||latest?.version!==c.version||current.username!==username)error(401,'账号或密码错误');issue(req,res,current,req.body.remember===true)});
   attempts.delete(`user:${digest(username)}`);
   res.json({user:userSummary(store.get('users',user.id)),mustChangePassword:!!c.mustChangePassword});
  }));
  if(allowDemoAuth){
   app.get('/api/demo-accounts',(req,res)=>res.json(store.all('users').filter(u=>u.status==='正常').map(u=>({id:u.id,name:u.name,position:u.position,department:store.get('departments',u.departmentId)?.name}))));
   app.post('/api/demo-session',(req,res)=>{const user=store.get('users',req.body.userId);if(!user||user.status!=='正常')return res.status(403).json({error:'账号不可用'});const token=randomBytes(32).toString('hex');sessionsForTests.set(token,user.id);res.cookie(SESSION_COOKIE,token,{...cookieOptions(req),maxAge:DAY});res.json({ok:true})});
  }else app.all(['/api/demo-accounts','/api/demo-session'],(req,res)=>res.status(404).json({error:'接口不存在'}));
 }
 function installPrivate(app){
  app.get('/api/auth/me',(req,res)=>res.json({user:userSummary(req.user),mustChangePassword:!!req.mustChangePassword}));
  app.post('/api/auth/logout',(req,res)=>{const token=tokenFrom(req);if(token){store.db.prepare('DELETE FROM authSessions WHERE tokenHash=?').run(digest(token));sessionsForTests.delete(token)}res.clearCookie(SESSION_COOKIE,cookieOptions(req));res.json({ok:true})});
  app.post('/api/auth/change-password',asyncRoute(async(req,res)=>{
   checkRate(req,`change:${req.user.id}`);const c=credential(req.user.id);
   if(!await verify(req.body.currentPassword,c))error(400,'当前密码不正确');
   const prepared=await preparePassword(req.body.password);
   store.transaction(()=>{refreshActor(req);if(credential(req.user.id)?.version!==c.version)error(409,'密码已更改，请重新登录');savePassword(req.user.id,prepared,false);issue(req,res,req.user);audit(req,'users','修改本人密码',req.user.name)});
   res.json({user:userSummary(req.user),mustChangePassword:false});
  }));
  app.use('/api',(req,res,next)=>req.mustChangePassword?res.status(403).json({error:'请先修改初始密码再使用系统',code:'PASSWORD_CHANGE_REQUIRED'}):next());
  app.post('/api/users/:id/password',asyncRoute(async(req,res)=>{
   req.authSensitive=true;const user=store.get('users',req.params.id);
   if(!user||user.id===req.user.id||!req.p.manage||!(req.p.canManageUser?req.p.canManageUser(user):req.p.admin))error(403,'只能为授权范围内的其他账号设置密码');
   const prepared=await preparePassword(req.body.password);
   store.transaction(()=>{refreshActor(req);const current=store.get('users',user.id);if(!current||!(req.p.canManageUser?req.p.canManageUser(current):req.p.admin))error(403,'账号管理范围已变化');savePassword(user.id,prepared,true);audit(req,'users','重置登录密码',current.name)});
   res.json({ok:true,user:userSummary(user)});
  }));
 }
 return {installPublic,authenticate,installPrivate,userSummary,preparePassword,savePassword,refreshActor,allowDemoAuth};
}
