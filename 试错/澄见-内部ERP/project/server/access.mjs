import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {actions,schemas,sensitive} from './schema.mjs';

export const customerModules=['customers','contacts','followups','business'];
export const supplierModules=['suppliers','purchases'];
const crud=['view','create','edit','delete'];
export const roleDefinitions=[
 {id:'admin',name:'管理员',code:'ADMIN',description:'管理全部资料、账号和权限，维护系统设置。',scope:'all',permissions:Object.fromEntries(Object.keys(schemas).map(m=>[m,m==='business'?actions.filter(a=>a!=='approve'):actions])),manage:true},
 {id:'supervisor',name:'主管',code:'SUPERVISOR',description:'管理本人和直属员工的客户资料与账号，在授权范围内推进客户业务。',scope:'team',permissions:Object.fromEntries(customerModules.map(m=>[m,m==='business'?crud:[...crud,'approve']])),manage:true},
 {id:'employee',name:'员工',code:'EMPLOYEE',description:'维护本人或明确授权的客户资料，直接推进可修改的客户业务单。',scope:'own',permissions:Object.fromEntries(customerModules.map(m=>[m,crud])),manage:false}
].map(r=>({...r,system:true,status:'启用',hidden:[]}));
export const accessScopeLabels={own:'本人数据',team:'本人及直属员工',custom:'指定人员',all:'全部数据'};
export const roleTier=user=>user?.roleIds?.find(id=>['admin','supervisor','employee'].includes(id))||'employee';
const rank={none:0,read:1,full:2};
const validArray=(v)=>Array.isArray(v)&&v.every(x=>typeof x==='string');
export const emptySupplierAccess=()=>({permissions:{suppliers:[],purchases:[]},scopes:['own'],hidden:[],approvedOnly:false,manage:false,customOwners:[],customDepartments:[]});

export function migrateThreeLevelRoles(store,backupDir){
 if(store.db.prepare("SELECT value FROM meta WHERE key='threeLevelRolesV1'").get())return;
 const backup=join(backupDir,`chengjian-${Date.now()}${randomBytes(2).readUInt16BE()}.sqlite`);
 store.db.exec(`VACUUM INTO '${backup.replaceAll("'","''")}'`);
 const oldRoles=store.all('roles'),users=store.all('users'),at=new Date().toISOString();
 const byUser=new Map(users.map(user=>{
  const roles=(user.roleIds||[]).map(id=>oldRoles.find(r=>r.id===id)).filter(r=>r?.status==='启用');
  const tier=roles.some(r=>r.id==='admin')?'admin':roles.some(r=>r.manage)?'supervisor':'employee';
  const customerOps=customerModules.flatMap(m=>roles.flatMap(r=>r.permissions?.[m]||[]));
  const customerAccess=tier==='admin'||customerOps.some(a=>['create','edit','delete'].includes(a))?'full':customerOps.includes('view')?'read':'none';
  const hidden=[...new Set([...Object.keys(sensitive).filter(k=>roles.length&&roles.every(r=>(r.hidden||[]).includes(k))),...(user.hidden||[])])];
  const supplierAccess={permissions:Object.fromEntries(supplierModules.map(m=>[m,[...new Set(roles.flatMap(r=>r.permissions?.[m]||[]))]])),scopes:user.scopeOverride?[user.scopeOverride]:roles.map(r=>r.scope),hidden,approvedOnly:roles.length>0&&roles.every(r=>r.approvedOnly),manage:roles.some(r=>r.manage),departmentId:user.departmentId,customOwners:user.customOwners||[],customDepartments:user.customDepartments||[]};
  return [user.id,{...user,roleIds:[tier],customerAccess,customerApprovedOnly:roles.length>0&&roles.every(r=>r.approvedOnly),supplierAccess,hidden,legacyRoleIds:user.roleIds,scopeOverride:['own','custom'].includes(user.scopeOverride)?user.scopeOverride:'',customDepartments:[],managerId:''}];
 }));
 const mapped=[...byUser.values()],admin=mapped.find(u=>roleTier(u)==='admin'&&u.status==='正常')||mapped.find(u=>roleTier(u)==='admin');
 if(!admin)throw new Error('三级角色迁移需要至少一个管理员');
 for(const user of mapped){
  if(roleTier(user)==='admin')continue;
  if(roleTier(user)==='supervisor'){user.managerId=admin.id;continue;}
  const old=users.find(u=>u.id===user.id),preferred=old.roleIds?.includes('purchase')||user.customerAccess==='none'&&Object.values(user.supplierAccess.permissions).some(ops=>ops.includes('edit'))?'purchase-lead':'sales-lead';
  const distance=departmentId=>{let current=old.departmentId,n=0;const seen=new Set();while(current&&!seen.has(current)){if(current===departmentId)return n;seen.add(current);current=store.get('departments',current)?.parentId;n++}return Infinity};
  const manager=mapped.filter(u=>u.status==='正常'&&roleTier(u)==='supervisor'&&u.legacyRoleIds?.includes(preferred)).sort((a,b)=>distance(a.departmentId)-distance(b.departmentId))[0];
  user.managerId=manager?.id||admin.id;
 }
 for(const user of mapped.filter(u=>u.customerAccess==='read')){
  const old=users.find(u=>u.id===user.id),roles=oldRoles.filter(r=>old.roleIds.includes(r.id)&&r.status==='启用');
  const departmentIds=new Set([old.departmentId]);let changed=true;while(changed){changed=false;for(const d of store.all('departments'))if(departmentIds.has(d.parentId)&&!departmentIds.has(d.id)){departmentIds.add(d.id);changed=true}}
  const scopes=old.scopeOverride?[old.scopeOverride]:roles.map(r=>r.scope);
  const inScope=id=>{const target=users.find(u=>u.id===id);return scopes.some(s=>s==='all'||s==='own'&&id===old.id||s==='department'&&target?.departmentId===old.departmentId||s==='descendants'&&departmentIds.has(target?.departmentId)||s==='custom'&&((old.customOwners||[]).includes(id)||(old.customDepartments||[]).includes(target?.departmentId)))};
  user.recordGrants={...(user.recordGrants||{})};
  for(const m of customerModules){
   if(!roles.some(r=>r.permissions?.[m]?.includes('view')))continue;
   const ids=store.all(m).filter(r=>!r.deletedAt&&inScope(r.ownerId)&&(!user.customerApprovedOnly||(m==='business'?['报价中','履约中','已完成','已成交'].includes(r.status):r.approvedBy&&!['已作废','已取消'].includes(r.status)))).map(r=>r.id);
   user.recordGrants[m]=[...new Set([...(user.recordGrants[m]||[]),...ids])];
  }
 }
 store.transaction(()=>{
  for(const role of oldRoles)store.put('legacyRoles',role);
  store.db.prepare("DELETE FROM records WHERE module='roles'").run();
  for(const role of roleDefinitions)store.put('roles',role);
  for(const user of mapped)store.put('users',user);
  store.db.prepare('INSERT INTO meta VALUES(?,?)').run('threeLevelRolesV1',JSON.stringify({at,backup}));
  store.audit({actor:'系统',at,module:'roles',action:'三级角色迁移',object:'管理员 / 主管 / 员工',result:'成功',changes:{backup:{after:backup},users:{after:mapped.length},legacyRoles:{after:oldRoles.length}}});
 });
}

export function installAccessRoutes(app,{store,error,audit,now,diff,auth}){
 const check=(req,input,old)=>{
  if(typeof input.name!=='string'||!input.name.trim()||input.name.trim().length>100)error(400,'请填写有效姓名（最多100字）');
  if(typeof input.username!=='string'||!input.username.trim()||input.username.trim().length>100)error(400,'请填写有效登录账号（最多100字）');
  if(!Array.isArray(input.roleIds)||input.roleIds.length!==1||!roleDefinitions.some(r=>r.id===input.roleIds[0]))error(400,'每个账号必须且只能选择管理员、主管、员工中的一个角色');
  if(typeof input.departmentId!=='string'||!store.get('departments',input.departmentId))error(400,'部门不存在');
  if(roleTier(input)==='admin'&&input.managerId==null)input.managerId='';
  if(typeof input.managerId!=='string')error(400,'直属上级格式无效');
  if(!['正常','禁用','已离职'].includes(input.status))error(400,'账号状态无效');
  if(!Object.hasOwn(rank,input.customerAccess))error(400,'客户功能授权无效');
  const tier=roleTier(input),manager=store.get('users',input.managerId),allowedManagers=tier==='employee'?['supervisor','admin']:['admin'];
  if(tier==='admin'){if(input.managerId)error(400,'管理员不设置上级');}
  else if(!manager||manager.status!=='正常'||manager.id===input.id||!allowedManagers.includes(roleTier(manager)))error(400,tier==='employee'?'员工上级必须为正常的主管或管理员':'主管上级必须为正常的管理员');
  if(!req.p.admin){
   if(tier!=='employee'||input.managerId!==req.user.id)error(403,'主管只能管理自己的直属员工');
   if(rank[input.customerAccess]>rank[req.user.customerAccess||'none'])error(403,'不能授予超出主管自身的客户功能权限');
  }
  const scopes=tier==='admin'?['','own','custom','team','all']:tier==='supervisor'?['','own','custom','team']:['','own','custom'];
  if(!scopes.includes(input.scopeOverride))error(400,'所选角色不能使用该数据范围');
  for(const key of ['customOwners','customDepartments','hidden'])if(!validArray(input[key]))error(400,'权限列表格式无效');
  if(input.customDepartments.length)error(400,'三级角色按人员授权，不支持通过整个部门扩大范围');
  if(input.hidden.some(k=>!Object.hasOwn(sensitive,k)))error(400,'隐藏字段选项无效');
  if(!req.p.admin&&[...req.p.hidden].some(k=>!input.hidden.includes(k)))error(403,'员工不能获得主管已隐藏的字段');
  if(input.customOwners.some(id=>!store.get('users',id)||!req.p.scopeOwn(id)))error(403,'指定人员超出管理范围');
  if(!input.recordGrants||typeof input.recordGrants!=='object'||Array.isArray(input.recordGrants))error(400,'指定记录授权格式无效');
  for(const [m,ids] of Object.entries(input.recordGrants)){
   if(!schemas[m]||!validArray(ids))error(400,'指定记录授权格式无效');
   if(!customerModules.includes(m)){if(JSON.stringify(ids)!==JSON.stringify(old?.recordGrants?.[m]||[]))error(403,'供应商兼容授权暂不可在此修改');continue;}
   if(ids.some(id=>{const r=store.get(m,id);return !r||!req.p.visible(m,r)}))error(403,'指定记录超出管理范围');
  }
  input.recordGrants={...Object.fromEntries(Object.entries(old?.recordGrants||{}).filter(([m])=>!customerModules.includes(m))),...input.recordGrants};
  if(old){
   const changingAuthority=roleTier(old)!==tier||old.managerId!==input.managerId||old.customerAccess!==input.customerAccess||input.status!=='正常'||old.scopeOverride!==input.scopeOverride||JSON.stringify(old.hidden)!==JSON.stringify(input.hidden)||JSON.stringify(old.customOwners)!==JSON.stringify(input.customOwners)||JSON.stringify(old.recordGrants||{})!==JSON.stringify(input.recordGrants||{});
   const children=store.all('users').filter(u=>u.managerId===old.id);
   if((tier!=='admin'&&tier!=='supervisor'||input.status!=='正常')&&children.length||tier!=='admin'&&children.some(u=>roleTier(u)==='supervisor'))error(409,'此账号仍有下属，请先由管理员调整下属的直属上级');
   if(changingAuthority&&tier!=='admin'&&children.some(u=>rank[u.customerAccess||'none']>rank[input.customerAccess]||input.hidden.some(k=>!(u.hidden||[]).includes(k))))error(409,'下属现有授权超出调整后的主管权限，请先调整下属授权或直属上级');
   if(roleTier(old)==='admin'&&(tier!=='admin'||input.status!=='正常')&&store.all('users').filter(u=>roleTier(u)==='admin'&&u.status==='正常').length<=1)error(400,'必须保留一个正常管理员');
  }
  return {...input,name:input.name.trim(),username:input.username.trim(),managerId:tier==='admin'?'':input.managerId,customerApprovedOnly:input.customerAccess==='read'&&!!old?.customerApprovedOnly};
 };
 app.get('/api/team',(req,res)=>{
  if(!req.p.manage)error(403,'无账号管理权限');
  res.json({users:store.all('users').filter(u=>u.id===req.user.id||req.p.canManageUser(u)).map(auth.userSummary),roles:roleDefinitions,assignableRoles:roleDefinitions.filter(r=>req.p.admin||r.id==='employee'),managers:store.all('users').filter(u=>u.status==='正常'&&['admin','supervisor'].includes(roleTier(u))&&(req.p.admin||u.id===req.user.id)).map(u=>({id:u.id,name:u.name,roleIds:u.roleIds,departmentId:u.departmentId})),scopeLabels:accessScopeLabels,customerAccessOptions:req.p.admin?['full','read','none']:['full','read','none'].filter(a=>rank[a]<=rank[req.user.customerAccess||'none'])});
 });
 app.post('/api/users',async(req,res,nextMiddleware)=>{try{
  if(!req.p.manage)error(403,'无账号管理权限');
  if(req.body.supplierAccess!==undefined||req.body.legacyRoleIds!==undefined)error(403,'不能通过账号接口指定供应商兼容权限');
  const body=req.body,keys=['name','username','departmentId','roleIds','position','phone','email','status','managerId','customerAccess','scopeOverride','customOwners','customDepartments','recordGrants','hidden'];
  const defaults={id:'u'+randomBytes(4).toString('hex'),position:'员工',phone:'',email:'',status:'正常',managerId:req.p.admin?'':req.user.id,customerAccess:'full',scopeOverride:'',customOwners:[],customDepartments:[],recordGrants:{},hidden:req.p.admin?[]:[...req.p.hidden],supplierAccess:emptySupplierAccess(),createdAt:now(),demo:auth.allowDemoAuth};
  const next=check(req,{...defaults,...Object.fromEntries(keys.filter(k=>body[k]!==undefined).map(k=>[k,body[k]]))});
  if(store.all('users').some(u=>u.username===next.username))error(409,'登录账号已存在');
  const prepared=body.password!==undefined||!auth.allowDemoAuth?await auth.preparePassword(body.password):null;
  store.transaction(()=>{auth.refreshActor(req);if(!req.p.manage)error(403,'无账号管理权限');check(req,next);if(store.all('users').some(u=>u.username===next.username))error(409,'登录账号已存在');store.put('users',next);if(prepared)auth.savePassword(next.id,prepared,true);audit(req,'users','新增账号',next.name,diff(null,next))});res.json(auth.userSummary(next));
 }catch(err){nextMiddleware(err)}
 });
 app.put('/api/users/:id',(req,res)=>{
  if(!req.p.manage)error(403,'无账号管理权限');
  const old=store.get('users',req.params.id);if(!old||!req.p.canManageUser(old))error(403,'只能管理授权范围内的下属员工');
  if(old.id===req.user.id)error(400,'请由其他管理员修改当前账号权限');
  if(req.body.supplierAccess!==undefined&&JSON.stringify(req.body.supplierAccess)!==JSON.stringify(old.supplierAccess)||req.body.legacyRoleIds!==undefined&&JSON.stringify(req.body.legacyRoleIds)!==JSON.stringify(old.legacyRoleIds))error(403,'不能通过账号接口修改供应商兼容权限');
  const keys=['name','departmentId','roleIds','position','phone','email','status','managerId','customerAccess','scopeOverride','customOwners','customDepartments','recordGrants','hidden'];
  const next=check(req,{...old,...Object.fromEntries(keys.filter(k=>req.body[k]!==undefined).map(k=>[k,req.body[k]]))},old);
  store.transaction(()=>{store.put('users',next);if(next.status!=='正常')store.db.prepare('DELETE FROM authSessions WHERE userId=?').run(next.id);audit(req,'users','权限变更',next.name,diff(old,next))});res.json(auth.userSummary(next));
 });
}
