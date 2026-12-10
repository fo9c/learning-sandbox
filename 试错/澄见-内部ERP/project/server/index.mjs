import express from 'express';
import {randomBytes} from 'node:crypto';
import {mkdirSync,writeFileSync,existsSync,statSync,readdirSync,unlinkSync} from 'node:fs';
import {resolve,basename,dirname} from 'node:path';
import XLSX from 'xlsx';
import {createStore} from './store.mjs';
import {createAuth} from './auth.mjs';
import {policy} from './policy.mjs';
import {installDepartmentRoutes} from './departments.mjs';
import {schemas,modules,actions,actionLabels,scopeLabels,sensitive,regions,totals,score,today} from './schema.mjs';
import {migrateBusiness,installBusinessRoutes} from './business.mjs';
import {saveBusinessEvent} from './business-timeline.mjs';
import {statusOptions} from './status-options.mjs';
import {migrateCustomerNotes} from './customer-notes.mjs';
import {migrateThreeLevelRoles,installAccessRoutes,roleDefinitions,accessScopeLabels} from './access.mjs';
export function createApp({file,production=false,mergeBusiness=true,allowDemoAuth=false}={}){
 const app=express(),store=createStore(file);const backupDir=resolve(dirname(store.file),'backups'),uploadDir=resolve(dirname(store.file),'uploads');mkdirSync(backupDir,{recursive:true});mkdirSync(uploadDir,{recursive:true});
 if(mergeBusiness)migrateBusiness(store,backupDir);
 migrateCustomerNotes(store,backupDir);
 if(mergeBusiness)migrateThreeLevelRoles(store,backupDir);
 const activeSchemas=Object.fromEntries(Object.entries(schemas).filter(([m])=>mergeBusiness?!['quotes','sales'].includes(m):m!=='business'));
 if(mergeBusiness)activeSchemas.purchases={...schemas.purchases,fields:schemas.purchases.fields.filter(f=>!['saleId','source'].includes(f.key))};
 app.disable('x-powered-by');app.use(express.json({limit:'12mb'}));
 const error=(status,msg,details={})=>{const e=new Error(msg);e.status=status;Object.assign(e,details);throw e};
 const now=()=>new Date().toISOString();
 const audit=(req,module,action,object,changes={},result='成功')=>store.audit({actorId:req.user?.id,actor:req.user?.name||'访客',department:store.get('departments',req.user?.departmentId)?.name,at:now(),module,action,object,changes,result,ip:req.ip});
 const allowed=(req,m,a)=>{if(!req.p.can(m,a))error(403,'没有此操作权限')};
 app.use('/api',(req,res,next)=>{res.set('Cache-Control','no-store');if(req.method!=='GET'&&req.headers.origin){try{if(new URL(req.headers.origin).host!==req.headers.host)return res.status(403).json({error:'来源校验失败'})}catch{return res.status(403).json({error:'来源校验失败'})}}next()});
 const auth=createAuth({store,backupDir,error,audit,allowDemoAuth});
 auth.installPublic(app);app.use('/api',auth.authenticate);auth.installPrivate(app);
 const publicUser=u=>({id:u.id,name:u.name,departmentId:u.departmentId,position:u.position,status:u.status,roleIds:u.roleIds,managerId:u.managerId});
 const roster=req=>store.all('users').filter(u=>req.p.admin||req.p.scopeOwn(u.id)||(req.p.can('suppliers','view')&&req.p.scopeOwn(u.id,'suppliers')||req.p.can('purchases','view')&&req.p.scopeOwn(u.id,'purchases'))||u.id===req.user.id||u.id===req.user.managerId).map(publicUser);
 app.get('/api/bootstrap',(req,res)=>{
  const records={};for(const m of Object.keys(activeSchemas))records[m]=store.all(m).filter(r=>req.p.visible(m,r)).map(r=>req.p.mask(m==='suppliers'?{...r,score:score(r)}:r,m));
  const assignableUsersByModule=Object.fromEntries(Object.keys(activeSchemas).map(m=>[m,store.all('users').filter(u=>u.status==='正常'&&req.p.scopeOwn(u.id,m)).map(publicUser)]));
  res.json({organization:Object.fromEntries(['id','name','code'].map(key=>[key,store.get('departments','D0')?.[key]])),user:auth.userSummary(req.user),roles:req.p.roles,roleTier:req.p.tier,roleDefinitions:mergeBusiness?roleDefinitions:undefined,permissions:Object.fromEntries(Object.keys(activeSchemas).map(m=>[m,actions.filter(a=>req.p.can(m,a))])),hidden:[...req.p.hidden],hiddenByModule:Object.fromEntries(Object.keys(activeSchemas).map(m=>[m,[...req.p.hiddenFor(m)]])),manage:req.p.manage,admin:req.p.admin,scopes:req.p.scopes,schemas:activeSchemas,modules:Object.fromEntries(Object.entries(activeSchemas).map(([m,s])=>[m,s.title])),actionLabels,scopeLabels:mergeBusiness?accessScopeLabels:scopeLabels,regions,records,users:roster(req),assignableUsers:assignableUsersByModule.customers,assignableUsersByModule,departments:store.all('departments').filter(d=>req.p.admin||req.p.departments.has(d.id)||d.id===req.user.departmentId),today:today()});
 });
 const getRecord=(req,m,id)=>{if(!schemas[m])error(404,'模块不存在');const r=store.get(m,id);if(!r||!req.p.visible(m,r))error(404,'记录不存在或不在授权范围内');return r};
 app.get('/api/records/:module/:id',(req,res)=>{const r=getRecord(req,req.params.module,req.params.id);audit(req,req.params.module,'查看',r.name||r.id);res.json(req.p.mask(r))});
 app.use('/api',(req,res,next)=>{const m=req.path.split('/')[2];if(mergeBusiness&&req.method!=='GET'&&((req.path.startsWith('/records/')&&['quotes','sales'].includes(m))||(req.path==='/upload'&&['quotes','sales'].includes(req.body.module))))return res.status(409).json({error:'该单据已合并，请到客户业务单继续操作'});next()});
 const clean=(req,m,input,old)=>{const out={},fieldHidden=req.p.hiddenFor(m);for(const f of schemas[m].fields){if(fieldHidden.has('amount')&&sensitive.amount.includes(f.key)||[...fieldHidden].some(k=>(sensitive[k]||[]).includes(f.key))){if(old&&old[f.key]!==undefined)out[f.key]=old[f.key];continue}if(input[f.key]!==undefined)out[f.key]=input[f.key];else if(old&&old[f.key]!==undefined)out[f.key]=old[f.key];}
  if(mergeBusiness&&m==='purchases'){out.source=old?.source||'独立采购';if(old?.saleId)out.saleId=old.saleId;else delete out.saleId;}
  if(['customers','suppliers'].includes(m)){
   out.status=out.status||'潜在';
   if(out.region!==undefined){
    if(out.region!==null&&typeof out.region!=='string')error(400,'所在地区格式无效');
    const parts=(out.region||'').split('/').map(p=>p.trim());
    while(parts.length&&!parts.at(-1))parts.pop();
    if(parts.length>3||parts.some(p=>!p))error(400,'所在地区请从省份开始依次填写，可只填省或市');
    out.region=parts.join(' / ');
   }
  }
  for(const f of schemas[m].fields){let v=out[f.key];
   if(f.type==='select'&&f.allowCustom&&v!==undefined&&v!==null&&v!==''){
    if(typeof v!=='string')error(400,`${f.label}请填写文字`);
    v=v.trim();if(!v||v.length>(f.maxLength||100))error(400,`${f.label}请填写1至${f.maxLength||100}个字符`);out[f.key]=v;
   }
   if(f.required&&(v===undefined||v===null||v===''||Array.isArray(v)&&!v.length))error(400,`请填写${f.label}`);if(f.type==='select'&&v&&!f.allowCustom&&!(f.options||[]).includes(String(v)))error(400,`${f.label}选项无效`);if(f.type==='number'&&v!==undefined&&v!==null&&v!==''){const n=Number(v);if(!Number.isFinite(n)||n<(f.min??0)||n>(f.max??1e12))error(400,`${f.label}数值无效`);out[f.key]=n}if(f.type==='email'&&v&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))error(400,'邮箱格式不正确')}
  if(out.name){out.name=out.name.trim();if(!out.name)error(400,'名称不能为空')}
  if(out.creditCode&&!/^[0-9A-Z]{18}$/.test(out.creditCode))error(400,'统一社会信用代码需为18位大写字母或数字');
  if(['customers','suppliers'].includes(m)&&store.all(m).some(r=>!r.deletedAt&&r.id!==old?.id&&(r.name.trim().toLowerCase()===out.name.toLowerCase()||out.creditCode&&r.creditCode===out.creditCode)))error(409,'已存在同名或相同信用代码的档案');
  if(out.customerId){const parent=store.get('customers',out.customerId);if(!parent||parent.deletedAt||!(mergeBusiness?req.p.visible('customers',parent):req.p.scopeOwn(parent.ownerId)))error(403,'关联客户不在授权范围内');if(['contacts','followups'].includes(m))out.ownerId=parent.ownerId;}
  if(out.supplierId){const parent=store.get('suppliers',out.supplierId);if(!parent||parent.deletedAt||!req.p.scopeOwn(parent.ownerId,'suppliers'))error(403,'关联供应商不在授权范围内')}
  if(out.contactId){const c=store.get('contacts',out.contactId);if(!c||c.deletedAt||c.customerId!==out.customerId)error(400,'联系人不属于所选客户')}
  if(out.ownerId&&out.ownerId!==old?.ownerId&&!req.p.scopeOwn(out.ownerId,m)&&!(mergeBusiness&&['contacts','followups'].includes(m)&&req.p.visible('customers',store.get('customers',out.customerId))))error(403,'不能分配至授权范围外的员工');
  if(out.ownerId&&store.get('users',out.ownerId)?.status!=='正常')error(400,'负责人账号不可用');
  if(out.quoteId){const q=store.get('quotes',out.quoteId);if(!q||q.deletedAt||!req.p.scopeOwn(q.ownerId)||q.customerId!==out.customerId)error(400,'关联报价单无效')}
  if(out.saleId&&out.saleId!==old?.saleId){const s=store.get('sales',out.saleId);if(!s||s.deletedAt||(!req.p.admin&&!req.p.scopeOwn(s.ownerId)))error(400,'关联销售订单不在授权范围内')}
  if(out.items){if(!Array.isArray(out.items)||out.items.length>100)error(400,'产品明细无效');out.items=out.items.map(i=>{if(!i.code?.trim()||!i.name?.trim()||!i.unit?.trim()||!Number.isFinite(Number(i.quantity))||Number(i.quantity)<=0||!Number.isFinite(Number(i.price))||Number(i.price)<0)error(400,'请完整填写产品编码、名称、单位、正数量和非负单价');const previous=old?.items?.find(x=>x.code===i.code);return {code:i.code.trim(),name:i.name.trim(),unit:i.unit.trim(),quantity:Number(i.quantity),price:Number(i.price),standardPrice:Number(i.standardPrice||0),notes:i.notes||'',received:previous?.received||0}});Object.assign(out,totals(out));if(Number(out.discount||0)>out.subtotal)error(400,'折扣金额不能超过产品总额')}
  if(out.expiry&&out.expiry<out.date)error(400,'有效期不能早于报价日期');if(out.dueDate&&out.dueDate<out.date)error(400,'交货日期不能早于下单日期');
  return out;
 };
 const nextId=m=>schemas[m].prefix+today().slice(0,7).replace('-','')+randomBytes(3).toString('hex').toUpperCase();
 const diff=(before,after)=>Object.fromEntries(Object.keys(after).filter(k=>!['updatedAt','updatedBy','version'].includes(k)&&JSON.stringify(before?.[k])!==JSON.stringify(after[k])).map(k=>[k,{before:before?.[k]??null,after:after[k]}]));
 const purchaseReviewer=record=>{
  const users=store.all('users'),managerId=store.get('users',record.ownerId)?.managerId;
  const candidates=[users.find(u=>u.id===managerId),...users.filter(u=>(u.legacyRoleIds||u.roleIds||[]).includes('purchase-lead')),...users.filter(u=>u.roleIds?.includes('admin'))];
  return candidates.find(user=>{
   if(!user||user.status!=='正常'||[record.ownerId,record.createdBy].includes(user.id))return false;
   const p=policy(store,user);return p.can('purchases','approve')&&p.visible('purchases',record);
  });
 };
 if(mergeBusiness){installBusinessRoutes(app,{store,clean,getRecord,allowed,audit,error,now,nextId,diff});installAccessRoutes(app,{store,error,audit,now,diff,auth});}
 app.get('/api/records/:module/:id/status-options',(req,res)=>{const m=req.params.module,r=getRecord(req,m,req.params.id);allowed(req,m,'edit');res.json(statusOptions(store,req.p,m,r))});

 app.post('/api/records/:module',(req,res)=>{const m=req.params.module;if(!schemas[m])error(404,'模块不存在');allowed(req,m,'create');const out=clean(req,m,req.body);const r={...out,id:nextId(m),ownerId:out.ownerId||req.user.id,status:out.status||(['quotes','purchases'].includes(m)?'草稿':m==='sales'?'待确认':undefined),createdAt:now(),updatedAt:now(),createdBy:req.user.id,updatedBy:req.user.id,version:1};store.transaction(()=>{if(m==='contacts'&&r.primary)for(const c of store.all(m).filter(c=>c.customerId===r.customerId&&c.primary&&!c.deletedAt)){store.put(m,{...c,primary:false,version:(c.version||1)+1});audit(req,m,'修改',c.name,{primary:{before:true,after:false}})}store.put(m,r);audit(req,m,'新增',r.name||r.id,diff(null,r))});res.json(req.p.mask(r))});
 app.put('/api/records/:module/:id',(req,res)=>{const {module:m,id}=req.params;const old=getRecord(req,m,id);allowed(req,m,'edit');if(req.body.version!==old.version)error(409,'资料已被其他人更新，请关闭后重新打开再修改');if(['quotes','purchases'].includes(m)&&old.status!=='草稿')error(409,'已提交的单据不能直接修改，请先撤回草稿');if(m==='sales'&&old.status!=='待确认')error(409,'仅待确认订单可直接编辑');if(m==='followups'&&!mergeBusiness&&!req.p.admin&&old.createdBy!==req.user.id)error(403,'只能修改本人创建的跟进');const out=clean(req,m,req.body,old);const r={...old,...out,updatedAt:now(),updatedBy:req.user.id,version:old.version+1};store.transaction(()=>{if(m==='contacts'&&r.primary)for(const c of store.all(m).filter(c=>c.id!==id&&c.customerId===r.customerId&&c.primary&&!c.deletedAt)){store.put(m,{...c,primary:false,version:c.version+1});audit(req,m,'修改',c.name,{primary:{before:true,after:false}})}store.put(m,r);if(m==='customers'&&old.ownerId!==r.ownerId){for(const childModule of ['contacts','followups'])for(const child of store.all(childModule).filter(c=>c.customerId===id&&!c.deletedAt)){store.put(childModule,{...child,ownerId:r.ownerId,version:child.version+1,updatedAt:now(),updatedBy:req.user.id});audit(req,childModule,'交接归属',child.name||child.id,{ownerId:{before:child.ownerId,after:r.ownerId}})}}audit(req,m,old.ownerId!==r.ownerId?'转移':'修改',r.name||r.id,diff(old,r))});res.json(req.p.mask(r))});
 app.delete('/api/records/:module/:id',(req,res)=>{const {module:m,id}=req.params;const r=getRecord(req,m,id);allowed(req,m,'delete');if(['quotes','purchases','sales'].includes(m)&&!['草稿','待确认'].includes(r.status))error(409,'流转中的单据请使用取消或作废');if(m==='followups'&&!mergeBusiness&&!req.p.admin&&r.createdBy!==req.user.id)error(403,'只能删除本人创建的跟进');const refs={customers:[['business','customerId'],['contacts','customerId'],['followups','customerId'],['quotes','customerId'],['sales','customerId']],suppliers:[['purchases','supplierId']],contacts:[['business','contactId'],['followups','contactId'],['quotes','contactId'],['sales','contactId']],quotes:[['sales','quoteId']],sales:[['purchases','saleId']]};if((refs[m]||[]).some(([m,k])=>store.all(m).some(r=>!r.deletedAt&&r[k]===id)))error(409,'存在关联资料或单据，请先处理关联记录');store.transaction(()=>{store.put(m,{...r,deletedAt:now(),version:r.version+1});audit(req,m,'删除',r.name||id,{deleted:{before:false,after:true}})});res.json({ok:true})});
 app.post('/api/records/:module/:id/action',(req,res)=>{const {module:m,id}=req.params;const old=getRecord(req,m,id),action=req.body.action;let r={...old},created;
  if(req.body.version!==undefined&&req.body.version!==old.version)error(409,'单据已被其他人更新，请重新打开详情后操作');
  if(action==='restore'){
   allowed(req,m,'edit');
   if(req.body.version!==old.version)error(409,'单据版本已变化，请重新打开详情后操作');
   if(typeof req.body.note!=='string'||!req.body.note.trim()||req.body.note.length>1000)error(400,'请填写状态修改原因（最多1000字）');
   const info=statusOptions(store,req.p,m,old),option=info.options.find(o=>o.value===req.body.target);
   if(!option)error(409,info.notice||'当前状态不允许该修改，请重新打开详情');
   const reason=req.body.note.trim();let linked,linkedNext;
   if(option.value==='undo-conversion'){
    linked=store.get('sales',info.related[0].id);
    if(req.body.linkedVersion!==linked.version)error(409,'关联销售订单已更新，请重新打开状态修改窗口');
    linkedNext={...linked,status:'已取消',cancelReason:'撤销报价转单：'+reason,conversionVoidedAt:now(),updatedAt:now(),updatedBy:req.user.id,version:linked.version+1};
    r.status=info.restoredStatus;r.saleId=null;r.statusBeforeConversion=null;
   }else r.status=option.value;
   if(r.status==='草稿'){r.approvedBy=null;r.approvedAt=null;r.approverId=null;r.approvalNote=null;}
   r.cancelReason=null;r.completedAt=null;r.statusChangeReason=reason;r.updatedAt=now();r.updatedBy=req.user.id;r.version=old.version+1;
   store.transaction(()=>{
    const current=store.get(m,id),latestInfo=statusOptions(store,req.p,m,current);
    if(current.version!==old.version||!latestInfo.options.some(o=>o.value===option.value))error(409,'单据或关联记录已变化，请重新打开详情后操作');
    if(linked&&store.get('sales',linked.id)?.version!==linked.version)error(409,'关联销售订单已更新，请重新打开状态修改窗口');
    if(linkedNext){store.put('sales',linkedNext);audit(req,'sales','撤销转单',linked.id,{...diff(linked,linkedNext),reason:{after:reason}});}
    store.put(m,r);audit(req,m,linkedNext?'撤销转单':'状态恢复',id,{...diff(old,r),reason:{after:reason}});
   });
   return res.json({record:req.p.mask(r)});
  }
  if(['approve','reject'].includes(action)&&m==='purchases'){
   allowed(req,m,'approve');
   if([old.ownerId,old.createdBy].includes(req.user.id))error(403,'采购单负责人或创建人不能审批自己的单据');
   if(!req.p.admin&&old.approverId!==req.user.id)error(403,'仅指派的审批人或管理员可审批该采购单');
  }
  if(action==='approve'){allowed(req,m,'approve');if(old.status!=='待审批')error(409,'该单据不在待审批状态');r.status=m==='quotes'?'已审批':'已发送';r.approvedBy=req.user.id;r.approvalNote=req.body.note||'同意';r.approvedAt=now()}
  else if(action==='reject'){allowed(req,m,'approve');if(old.status!=='待审批')error(409,'该单据不在待审批状态');r.status='草稿';r.approvalNote=req.body.note||'退回修改';r.approvedBy=null;r.approvedAt=null}
  else {allowed(req,m,'edit');const transitions={quotes:{submit:['草稿','待审批'],withdraw:['待审批','草稿'],send:['已审批','已发送']},sales:{confirm:['待确认','已确认'],purchase:['已确认','采购中'],ship:['已确认|采购中','部分发货'],complete:['部分发货|已确认|采购中','已完成']},purchases:{submit:['草稿','待审批'],withdraw:['待审批','草稿'],confirm:['已发送','供应商已确认']},followups:{complete:['待跟进','已完成']}};
   if(action==='convert'){if(m!=='quotes'||!['已审批','已发送'].includes(old.status))error(409,'仅已审批或已发送报价可以转单');allowed(req,'sales','create');if(store.all('sales').some(s=>!s.deletedAt&&!s.conversionVoidedAt&&s.quoteId===id&&s.status!=='已取消'))error(409,'该报价已有有效销售订单，请先处理关联订单');if(!old.contactId||!old.address||!old.deliveryMethod||!old.payment)error(400,'转单前需完整填写联系人、交货地址、交货和付款方式');created={...old,id:nextId('sales'),quoteId:id,status:'待确认',source:'报价单转入',dueDate:old.expiry,date:today(),createdAt:now(),createdBy:req.user.id,version:1};r.statusBeforeConversion=old.status;r.status='已转单';r.saleId=created.id}
   else if(action==='receive'){if(m!=='purchases'||!['供应商已确认','部分到货'].includes(old.status))error(409,'当前状态不可登记到货');const quantities=req.body.quantities;if(!Array.isArray(quantities)||quantities.length!==r.items.length)error(400,'请填写每行到货数量');r.items=r.items.map((i,idx)=>{const q=Number(quantities[idx]);if(!Number.isFinite(q)||q<0||q>i.quantity-i.received)error(400,'到货数量超出未到货数量');return {...i,received:i.received+q}});r.status=r.items.every(i=>i.received===i.quantity)?'已完成':'部分到货';if(r.status==='已完成')r.actualArrival=today()}
   else if(action==='cancel'){if(!['quotes','sales','purchases'].includes(m)||['已完成','已转单','已取消','已作废'].includes(old.status))error(409,'当前状态不能取消');if(!req.body.note?.trim())error(400,'请填写取消原因');r.status=m==='quotes'?'已作废':'已取消';r.cancelReason=req.body.note}
   else {const t=transitions[m]?.[action];if(!t||!t[0].split('|').includes(old.status))error(409,'当前状态不支持此操作');r.status=t[1];if(action==='submit'){
    if(m==='purchases'){const reviewer=purchaseReviewer(old);if(!reviewer)error(400,'没有可审批此采购单的有效上级，请先调整负责人或审批权限');r.approverId=reviewer.id;r.approvedBy=null;r.approvedAt=null;r.approvalNote=null;}
    else r.approverId=store.all('users').find(u=>u.status==='正常'&&(mergeBusiness?u.legacyRoleIds:u.roleIds)?.includes('sales-lead'))?.id;
   }if(r.status==='已完成')r.completedAt=today()}
  }
  r.updatedAt=now();r.updatedBy=req.user.id;r.version=old.version+1;store.transaction(()=>{store.put(m,r);if(created){store.put('sales',created);audit(req,'sales','报价转单',created.id,{quoteId:{after:id}})}audit(req,m,({approve:'审批',reject:'退回',convert:'转单',receive:'到货',cancel:'取消'})[action]||'状态更新',id,diff(old,r))});res.json({record:req.p.mask(r),created:created?.id})
 });
 if(!mergeBusiness){
 app.get('/api/team',(req,res)=>{if(!req.p.manage)error(403,'无账号管理权限');res.json({users:store.all('users').filter(u=>req.p.admin||req.p.departments.has(u.departmentId)),roles:store.all('roles').filter(r=>req.p.admin||!r.manage&&r.id!=='admin'&&Object.entries(r.permissions).every(([m,ops])=>ops.every(a=>req.p.can(m,a))))})});
 app.post('/api/users',(req,res)=>{if(!req.p.manage)error(403,'无账号管理权限');const {name,username,departmentId,roleIds}=req.body;if(!name?.trim()||!username?.trim()||!roleIds?.length)error(400,'请填写姓名、账号和角色');if(store.all('users').some(u=>u.username===username))error(409,'登录账号已存在');checkUser(req,req.body);const u={id:'u'+randomBytes(3).toString('hex'),name:name.trim(),username:username.trim(),departmentId,roleIds,position:req.body.position||'员工',phone:req.body.phone||'',email:req.body.email||'',status:'正常',scopeOverride:req.body.scopeOverride||'',customOwners:req.body.customOwners||[],customDepartments:req.body.customDepartments||[],recordGrants:req.body.recordGrants||{},hidden:req.body.hidden||[],createdAt:now(),demo:true};store.transaction(()=>{store.put('users',u);audit(req,'users','新增账号',u.name,{roleIds:{after:u.roleIds}})});res.json(u)});
 function checkUser(req,input){if(!store.get('departments',input.departmentId))error(400,'部门不存在');const roles=(input.roleIds||[]).map(id=>store.get('roles',id));if(!roles.length||roles.some(r=>!r))error(400,'请选择有效角色');if(!req.p.admin){if(!req.p.departments.has(input.departmentId)||roles.some(r=>r.manage||r.id==='admin'||Object.entries(r.permissions).some(([m,ops])=>ops.some(a=>!req.p.can(m,a)))))error(403,'授权不能超出主管自身范围');if(input.scopeOverride==='all')error(403,'不能授予全公司范围');if((input.customOwners||[]).some(id=>!req.p.scopeOwn(id)))error(403,'指定人员超出管理范围')}if(!req.p.admin&&(input.customDepartments||[]).some(id=>!req.p.departments.has(id)))error(403,'指定部门超出主管范围');for(const [m,ids] of Object.entries(input.recordGrants||{})){if(!schemas[m]||!Array.isArray(ids)||ids.some(id=>{const r=store.get(m,id);return !r||!req.p.visible(m,r)}))error(403,'指定记录超出授权范围')}if(input.scopeOverride&&!scopeLabels[input.scopeOverride])error(400,'数据范围无效');}
 app.put('/api/users/:id',(req,res)=>{if(!req.p.manage)error(403,'无账号管理权限');const old=store.get('users',req.params.id);if(!old||!req.p.admin&&!req.p.departments.has(old.departmentId))error(403,'账号不在管理范围内');if(old.id===req.user.id)error(400,'请由其他管理员修改当前账号权限');const keys=['name','departmentId','roleIds','position','phone','email','status','scopeOverride','customOwners','customDepartments','recordGrants','hidden'];const next={...old,...Object.fromEntries(keys.filter(k=>req.body[k]!==undefined).map(k=>[k,req.body[k]]))};checkUser(req,next);if(old.roleIds.includes('admin')&&(!next.roleIds.includes('admin')||next.status!=='正常')&&store.all('users').filter(u=>u.status==='正常'&&u.roleIds.includes('admin')).length<=1)error(400,'必须保留一个正常管理员');store.transaction(()=>{store.put('users',next);audit(req,'users','权限变更',next.name,diff(old,next))});res.json(next)});
 }
 installDepartmentRoutes(app,{store,error,audit,now,diff});
 app.get('/api/admin/:module',(req,res)=>{if(!req.p.admin)error(403,'仅管理员可访问');if(!['roles','departments'].includes(req.params.module))error(404,'模块不存在');res.json(store.all(req.params.module))});
 app.post('/api/admin/:module',(req,res)=>{if(!req.p.admin)error(403,'仅管理员可操作');const m=req.params.module;if(mergeBusiness&&m==='roles')error(403,'当前固定为管理员、主管、员工三级，不可新增或修改角色模板');if(!['roles','departments'].includes(m))error(404,'模块不存在');if(!req.body.name?.trim()||!req.body.code?.trim())error(400,'名称和编码必填');if(store.all(m).some(r=>r.code===req.body.code))error(409,'编码已存在');const r={...req.body,id:randomBytes(5).toString('hex'),system:false,status:'启用'};if(m==='departments'&&r.parentId&&!store.get(m,r.parentId))error(400,'上级部门不存在');if(m==='roles'){r.manage=false;r.permissions=r.permissions||{};r.scope=r.scope||'own'}store.transaction(()=>{store.put(m,r);audit(req,m,'新增',r.name)});res.json(r)});
 app.put('/api/admin/:module/:id',(req,res)=>{if(!req.p.admin)error(403,'仅管理员可操作');const m=req.params.module;if(mergeBusiness&&m==='roles')error(403,'当前固定为管理员、主管、员工三级，不可新增或修改角色模板');if(!['roles','departments'].includes(m))error(404,'模块不存在');const old=store.get(m,req.params.id);if(!old)error(404,'记录不存在');if(old.id==='admin'||old.id==='D0')error(400,'根管理员角色和根部门不可修改');if(m==='departments'){let p=req.body.parentId;const seen=new Set([old.id]);while(p){if(seen.has(p))error(400,'上级部门不能形成循环');seen.add(p);p=store.get(m,p)?.parentId}}const r={...old,...req.body,id:old.id,system:old.system};store.transaction(()=>{store.put(m,r);audit(req,m,'修改',r.name,diff(old,r))});res.json(r)});
 app.get('/api/audit',(req,res)=>{if(!req.p.admin)error(403,'仅管理员可查看操作审计');res.json(store.logs())});
 app.get('/api/storage',(req,res)=>{if(!req.p.admin)error(403,'仅管理员可查看数据设置');res.json({engine:'SQLite · WAL',path:store.file,schemaVersion:mergeBusiness?2:1,size:statSync(store.file).size,recordCount:Object.keys(activeSchemas).reduce((n,m)=>n+store.all(m).filter(r=>!r.deletedAt).length,0),auditCount:store.logs().length,backups:readdirSync(backupDir).filter(f=>f.endsWith('.sqlite')).map(name=>({name,size:statSync(resolve(backupDir,name)).size,at:statSync(resolve(backupDir,name)).mtime.toISOString()})),attachmentCount:readdirSync(uploadDir).length,mode:'本地演示',automaticBackup:false})});
 app.post('/api/backups',(req,res)=>{if(!req.p.admin)error(403,'仅管理员可备份');const name='chengjian-'+Date.now()+'.sqlite';store.db.exec(`VACUUM INTO '${resolve(backupDir,name).replaceAll("'","''")}'`);audit(req,'system','备份',name);res.json({name})});
 app.get('/api/backups/:name',(req,res)=>{if(!req.p.admin)error(403,'仅管理员可下载备份');const name=basename(req.params.name);if(!/^chengjian-\d+\.sqlite$/.test(name)||!existsSync(resolve(backupDir,name)))error(404,'备份不存在');audit(req,'system','下载备份',name);res.download(resolve(backupDir,name))});
 app.post('/api/upload',(req,res)=>{
  const {module:m,id,name,content,version}=req.body;const r=getRecord(req,m,id);allowed(req,m,'edit');
  if(req.p.hiddenFor(m).size)error(403,'字段受限账号不允许访问附件');
  if(version!==r.version)error(409,'资料已被更新，请重新打开详情后上传附件');
  const editable=record=>{
   if(m==='business'&&(!['草稿','报价中'].includes(record.status)||record.pendingApproval||record.mergeNotice))error(409,'草稿和报价中可以上传附件；其他阶段请先选择回退阶段。');
   if(['quotes','purchases'].includes(m)&&record.status!=='草稿')error(409,'已提交的单据不能修改附件，请先撤回草稿');
   if(m==='sales'&&record.status!=='待确认')error(409,'仅待确认订单可修改附件');
  };
  editable(r);
  if(typeof name!=='string'||!name.trim()||typeof content!=='string'||!content)error(400,'请选择有效文件');
  const b=Buffer.from(content,'base64');if(!b.length)error(400,'文件内容不能为空');if(b.length>5*1024*1024)error(400,'单文件不能超过5MB');
  const key=randomBytes(16).toString('hex'),path=resolve(uploadDir,key),item={key,name:basename(name),size:b.length};let wrote=false;
  try{
   writeFileSync(path,b,{flag:'wx'});wrote=true;
   store.transaction(()=>{
    const current=getRecord(req,m,id);if(current.version!==version)error(409,'资料已被更新，请重新打开详情后上传附件');editable(current);
    if(m==='business')store.put('businessHistory',{id:r.id+'-v'+r.version,businessId:r.id,at:now(),actor:req.user.name,action:'上传附件前的资料',snapshot:r});
    const updated={...r,attachments:[...(r.attachments||[]),item],updatedAt:now(),updatedBy:req.user.id,version:r.version+1};
    store.put(m,updated);
    if(m==='business')saveBusinessEvent(store,{record:updated,previous:r,user:req.user,action:'上传附件'});
    audit(req,m,'上传附件',r.id,{file:{after:item.name}});
   });
  }catch(err){if(wrote&&existsSync(path))unlinkSync(path);throw err}
  res.json({...item,version:r.version+1});
 });
 app.get('/api/files/:module/:id/:key',(req,res)=>{const {module:m,id,key}=req.params;const r=getRecord(req,m,id);if(req.p.hiddenFor(m).size)error(403,'字段受限账号不允许访问附件');const a=r.attachments?.find(a=>a.key===key);if(!a||!existsSync(resolve(uploadDir,key)))error(404,'附件不存在');res.set('X-Content-Type-Options','nosniff');res.download(resolve(uploadDir,key),a.name)});
 app.post('/api/export/:module',(req,res)=>{const m=req.params.module;let rows;if(m==='audit'){if(!req.p.admin)error(403,'仅管理员可导出审计');rows=store.logs()}else {allowed(req,m,'export');rows=store.all(m).filter(r=>req.p.visible(m,r)).map(req.p.mask)}if(req.body.ids)rows=rows.filter(r=>req.body.ids.includes(r.id));if(rows.length>10000)error(400,'导出最多10000条，请缩小筛选范围');const labels=Object.fromEntries((schemas[m]?.fields||[]).map(f=>[f.key,f.label]));const flat=rows.map(r=>Object.fromEntries(Object.entries(r).filter(([k])=>!['attachments','version'].includes(k)).map(([k,v])=>[labels[k]||({id:'编号',total:'含税总价',status:'状态',createdAt:'创建时间'})[k]||k,typeof v==='object'?JSON.stringify(v):v])));const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(flat),'数据');audit(req,m,'导出',`${rows.length} 条记录`,{filter:{after:req.body.filters||{}},count:{after:rows.length}});res.set({'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':`attachment; filename="${m}-${today()}.xlsx"`});res.send(XLSX.write(wb,{type:'buffer',bookType:'xlsx'}))});
 app.use('/api',(req,res)=>res.status(404).json({error:'接口不存在'}));
 app.use('/api',(err,req,res,next)=>{if(req.authRetryAfter)res.set('Retry-After',String(req.authRetryAfter));if(req.user&&!req.authSensitive)audit(req,req.params.module||'system','请求失败',req.originalUrl,{reason:{after:err.message}},'失败');res.status(err.status||500).json({error:err.status?err.message:'服务处理失败，请重试',...(err.status&&err.needsInformation?{needsInformation:true,missingFields:err.missingFields||[],fieldErrors:err.fieldErrors||{}}:{})})});
 return {app,store};
}
if(process.argv[1]&&resolve(process.argv[1])===resolve('server/index.mjs')){const {app}=createApp();if(existsSync('dist/index.html')){app.use(express.static('dist'));app.get('*',(req,res)=>res.sendFile(resolve('dist/index.html')))}else{const {createServer}=await import('vite');const vite=await createServer({server:{middlewareMode:true},appType:'spa'});app.use(vite.middlewares)}app.listen(Number(process.env.PORT||8318),process.env.HOST||'127.0.0.1',()=>console.log('Chengjian demo http://127.0.0.1:'+(process.env.PORT||8318)))}
