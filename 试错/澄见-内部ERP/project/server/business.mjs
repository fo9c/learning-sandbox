import {existsSync} from 'node:fs';
import {today,schemas,sensitive} from './schema.mjs';
import {businessTimeline,saveBusinessEvent,canonicalBusinessStatus} from './business-timeline.mjs';
// A customer deal has one live record. Legacy documents remain immutable history.
export const businessMainStages=['草稿','报价中','履约中','已完成'];
export const businessStages=[...businessMainStages,'已作废','已取消'];
const quoteStage=s=>({'已审批':'报价中','已发送':'报价中','已转单':'报价中','已失效':'已作废'}[s]||s);
const saleStage=s=>({'待确认':'报价中','已确认':'已成交','采购中':'履约中','部分发货':'履约中'}[s]||s);
export function migrateBusiness(store,backupDir){
 if(store.db.prepare("SELECT value FROM meta WHERE key='businessMerge'").get()){migrateBusinessFlow(store,backupDir);return;}
 const backup=backupDir+'/chengjian-'+Date.now()+'.sqlite';
 store.db.exec(`VACUUM INTO '${backup.replaceAll("'","''")}'`);
 const quotes=store.all('quotes'),sales=store.all('sales'),used=new Set(),at=new Date().toISOString();
 store.transaction(()=>{
  const put=(q,s)=>{
   const base=s||q,id='YW-'+(q?.id||s.id),sources=[...(q?[{module:'quotes',id:q.id}]:[]),...(s?[{module:'sales',id:s.id}]:[])];
   const attachments=[...new Map([...(q?.attachments||[]),...(s?.attachments||[])].map(a=>[a.key,a])).values()];
   const r={...base,id,status:s?saleStage(s.status):quoteStage(q.status),date:q?.date||s.date,expiry:q?.expiry||'',dealDate:s&&s.status!=='待确认'?s.date:'',dueDate:s?.dueDate||'',legacySources:sources,attachments,version:1,updatedAt:at,source:q?'历史报价合并':'历史独立订单',createdAt:q?.createdAt||s.createdAt};
   if((q&&!s&&q.status==='已转单')||(!q&&s?.quoteId))r.mergeNotice='历史单据关联不完整，保留原资料；核对关联后才能继续推进。';
   delete r.quoteId;delete r.saleId;delete r.conversionVoidedAt;
   store.put('business',r);
   for(const source of sources){const original=store.get(source.module,source.id);store.put('businessHistory',{id:id+'-legacy-'+source.id,businessId:id,at:original.updatedAt||original.createdAt||at,actor:'历史记录',action:'合并前'+(source.module==='quotes'?'报价':'销售订单'),snapshot:original});store.put(source.module,{...original,businessId:id});}
   store.put('businessHistory',{id:id+'-migration',businessId:id,at,actor:'系统',action:'合并为客户业务单',snapshot:r});
   if(s)used.add(s.id);
  };
  for(const q of quotes){
   const matches=sales.filter(s=>!s.deletedAt&&!s.conversionVoidedAt&&s.quoteId===q.id&&q.saleId===s.id&&s.customerId===q.customerId&&s.ownerId===q.ownerId);
   put(q,!q.deletedAt&&matches.length===1?matches[0]:null);
  }
  for(const s of sales)if(!used.has(s.id)){
   // Voided conversion attempts are preserved as history of the existing deal.
   const q=quotes.find(q=>q.id===s.quoteId);
   if(s.conversionVoidedAt&&q&&s.customerId===q.customerId&&s.ownerId===q.ownerId){const id='YW-'+q.id;store.put('businessHistory',{id:id+'-legacy-'+s.id,businessId:id,at:s.updatedAt||at,actor:'历史记录',action:'历史撤销转单',snapshot:s});store.put('sales',{...s,businessId:id});}
   else put(null,s);
  }
  for(const role of store.all('roles')){
   const q=role.permissions?.quotes||[],s=role.permissions?.sales||[];
   const ops=['view','create','edit','delete','export'].filter(a=>q.includes(a)&&s.includes(a));
   if(ops.includes('view')&&q.includes('approve'))ops.push('approve');
   store.put('roles',{...role,permissions:{...role.permissions,business:ops}});
  }
  for(const user of store.all('users')){
   const grants=store.all('business').filter(r=>r.legacySources.every(s=>(user.recordGrants?.[s.module]||[]).includes(s.id))).map(r=>r.id);
   if(grants.length)store.put('users',{...user,recordGrants:{...user.recordGrants,business:grants}});
  }
  store.db.prepare('INSERT INTO meta VALUES(?,?)').run('businessMerge',JSON.stringify({at,backup}));
  store.audit({actor:'系统',at,module:'business',action:'合并迁移',object:'报价与销售订单',result:'成功',changes:{backup:{after:backup},records:{after:store.all('business').length}}});
 });
 migrateBusinessFlow(store,backupDir);
}
const actionNames={submit:'开始报价',deal:'确认成交',complete:'完成交付',void:'作废',rollback:'回退阶段',cancel:'取消业务',restore:'退回草稿，重新编辑',reopen:'恢复履约'};
const historicalActionNames={...actionNames,submit:'报价审批',deal:'确认成交',fulfil:'开始履约',reopen:'恢复到已成交'};
const reasonActions=['void','rollback','cancel','restore','reopen'];
export function pendingBusinessApproval(store,r){
 if(r.pendingApproval)return r.pendingApproval;
 if(r.status!=='待审批')return null;
 // Historical requests keep their recorded reviewer. Never silently redirect them.
 const requester=store.get('users',r.ownerId),approverId=r.approverId||requester?.managerId;
 return {id:r.id+'-legacy-approval',action:'submit',fromStatus:'草稿',targetStatus:'报价中',requesterId:r.ownerId,requesterName:requester?.name||r.ownerId,approverId,approverName:store.get('users',approverId||'')?.name||'未配置',requestedAt:r.updatedAt||r.createdAt,note:'',payload:{},legacy:true};
}
export function migrateBusinessFlow(store,backupDir){
 if(store.db.prepare("SELECT value FROM meta WHERE key='businessFlowFourStage'").get())return;
 const pendingRows=store.all('businessApprovals').filter(a=>a.status==='待审批');
 const affected=store.all('business').filter(r=>['待审批','已成交'].includes(r.status)||r.pendingApproval||pendingRows.some(a=>a.businessId===r.id));
 const at=new Date().toISOString();let backup=null;
 if(affected.length||pendingRows.length){let stamp=Date.now();while(existsSync(backupDir+'/chengjian-'+stamp+'.sqlite'))stamp++;backup=backupDir+'/chengjian-'+stamp+'.sqlite';}
 if(backup)store.db.exec(`VACUUM INTO '${backup.replaceAll("'","''")}'`);
 const note='客户业务改为草稿、报价中、履约中、已完成四阶段，员工可直接推进；此待审批申请由流程调整结束，原申请保留为历史。';
 store.transaction(()=>{
  const closed=new Map();
  for(const a of pendingRows){const r={...a,status:'已撤回',decidedBy:'system',decidedName:'系统',decidedAt:at,decisionNote:note,closedByFlowChange:true};store.put('businessApprovals',r);closed.set(a.id,r);}
  for(const old of affected){
   const pending=pendingBusinessApproval(store,old)||pendingRows.find(a=>a.businessId===old.id);
   let approval=pending&&closed.get(pending.id);
   if(pending&&!approval){approval={...pending,businessId:old.id,status:'已撤回',decidedBy:'system',decidedName:'系统',decidedAt:at,decisionNote:note,closedByFlowChange:true};store.put('businessApprovals',approval);}
   const r={...old,status:canonicalBusinessStatus(pending?.fromStatus||old.status),pendingApproval:null,approverId:null,version:(old.version||1)+1,updatedAt:at,updatedBy:'system'};
   if(approval)r.lastApproval=approval;
   store.put('businessHistory',{id:old.id+'-v'+old.version,businessId:old.id,at,actor:'系统',action:'调整为四阶段流程前的资料',snapshot:old});
   store.put('business',r);
   saveBusinessEvent(store,{record:r,previous:old,user:{id:'system',name:'系统'},action:'调整为四阶段流程',approval,note,at});
   store.audit({actorId:'system',actor:'系统',at,module:'business',action:'调整为四阶段流程',object:old.id,result:'成功',changes:{status:{before:old.status,after:r.status},pendingApproval:{before:pending?.id||null,after:null}}});
  }
  store.db.prepare('INSERT INTO meta VALUES(?,?)').run('businessFlowFourStage',JSON.stringify({at,backup,records:affected.length}));
 });
}
function terminalStageLimit(store,r){
 const explicit=businessMainStages.indexOf(r.terminalFromStatus);
 if(explicit>=0)return Math.min(explicit,2);
 const versions=[
  ...store.all('businessHistory').filter(h=>h.businessId===r.id&&h.snapshot?.id===r.id).map(h=>({status:canonicalBusinessStatus(h.snapshot.status),version:h.snapshot.version,at:h.at})),
  ...store.all('businessEvents').filter(e=>e.businessId===r.id&&e.snapshot?.id===r.id).map(e=>({status:canonicalBusinessStatus(e.snapshot.status),version:e.snapshot.version,at:e.at}))
 ].filter(e=>businessMainStages.includes(e.status)&&Number.isInteger(e.version)&&e.version<r.version).sort((a,b)=>b.version-a.version||(b.at||'').localeCompare(a.at||''));
 return versions.length?Math.min(businessMainStages.indexOf(versions[0].status),2):0;
}
function availableStages(store,r){
 const linked=store.all('purchases').some(x=>!x.deletedAt&&!['已取消','已完成'].includes(x.status)&&(r.legacySources||[]).some(s=>s.module==='sales'&&s.id===x.saleId));
 const options=[];
 const add=(action,target,actionGroup)=>options.push({action,label:actionNames[action],target,actionGroup});
 if(r.mergeNotice)return {options,notice:r.mergeNotice};
 if(r.status==='草稿')add('submit','报价中','forward');
 if(r.status==='报价中')add('deal','履约中','forward');
 if(r.status==='履约中')add('complete','已完成','forward');
 if(businessMainStages.includes(r.status)&&!linked)add('void','已作废','void');
 const currentIndex=businessMainStages.indexOf(r.status),terminal=['已作废','已取消'].includes(r.status);
 const targets=(terminal?businessMainStages.slice(0,terminalStageLimit(store,r)+1):businessMainStages.slice(0,Math.max(0,currentIndex))).filter(stage=>!linked||stage==='履约中').map(value=>({value,label:value}));
 if(targets.length)options.push({action:'rollback',label:terminal?'恢复阶段':'回退阶段',actionGroup:'rollback',targets});
 return {options,notice:linked?'保留的历史采购关联尚未结束，暂不能作废或退回草稿、报价中；可以继续交付或从完成回退到履约中。':''};
}
export function businessEditableFields(r){
 if(r.mergeNotice||r.pendingApproval)return [];
 if(['草稿','报价中'].includes(r.status))return schemas.business.fields.map(f=>f.key);
 if(r.status==='履约中')return ['contactId','deliveryMethod','address','notes'];
 return [];
}
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const hasText=v=>typeof v==='string'&&!!v.trim();
export function businessInformationIssues(store,r,{requireDeal=false}={}){
 const issues={};
 const customer=store.get('customers',r.customerId||''),owner=store.get('users',r.ownerId||'');
 if(!customer||customer.deletedAt)issues.customerId='请选择有效客户';
 if(!owner||owner.status!=='正常')issues.ownerId='请选择正常的内部负责人';
 if(!validDate(r.date))issues.date='请填写有效的报价日期';
 if(!Array.isArray(r.items)||!r.items.length||r.items.some(i=>!hasText(i.code)||!hasText(i.name)||!hasText(i.unit)||!Number.isFinite(Number(i.quantity))||Number(i.quantity)<=0||!Number.isFinite(Number(i.price))||Number(i.price)<0))issues.items='请完整填写产品编码、名称、单位、正数量和非负单价';
 if(r.expiry&&(!validDate(r.expiry)||validDate(r.date)&&r.expiry<r.date))issues.expiry='有效期需为有效日期，且不能早于报价日期';
 if(requireDeal||r.contactId){
  const contact=store.get('contacts',r.contactId||'');
  if(!contact||contact.deletedAt||contact.customerId!==r.customerId)issues.contactId='请选择属于此客户的有效联系人';
 }
 if(requireDeal){
  if(!hasText(r.address))issues.address='请填写收货地址';
  if(!hasText(r.deliveryMethod)||r.deliveryMethod.length>100)issues.deliveryMethod='请填写交货方式';
  if(!validDate(r.dealDate)||validDate(r.date)&&r.dealDate<r.date)issues.dealDate='请填写不早于报价日期的成交日期';
  if(!validDate(r.dueDate)||validDate(r.dealDate)&&r.dueDate<r.dealDate)issues.dueDate='请填写不早于成交日期的交货日期';
 }
 return issues;
}
function informationError(issues){
 const missingFields=Object.keys(issues);if(!missingFields.length)return;
 const error=new Error('请补充或修正'+missingFields.map(key=>({dealDate:'成交日期',dueDate:'交货日期',date:'报价日期',expiry:'报价有效期',contactId:'联系人',address:'收货地址',deliveryMethod:'交货方式',customerId:'客户',ownerId:'内部负责人',items:'产品明细'}[key]||key)).join('、')+'后继续');
 Object.assign(error,{status:400,needsInformation:true,missingFields,fieldErrors:issues});throw error;
}
export function businessOptions(store,p,r){
 const options=[],info=availableStages(store,r);
 if(p.can('business','edit'))for(const option of info.options)options.push({...option,requiresApproval:false,requiresReason:reasonActions.includes(option.action)});
 const dataIssues=businessInformationIssues(store,r,{requireDeal:['履约中','已完成'].includes(r.status)});
 const nextDataIssues=businessInformationIssues(store,r,{requireDeal:['报价中','履约中'].includes(r.status)});
 return {status:r.status,version:r.version,options,pending:null,notice:info.notice,editableFields:p.can('business','edit')?businessEditableFields(r):[],dataIssues,nextDataIssues};
}
function validateStage(store,r,action,note,error){
 if(typeof note!=='string'||note.length>1000)error(400,'变更说明最多1000字');
 if(reasonActions.includes(action)&&!note.trim())error(400,'请填写变更原因（最多1000字）');
 if(action==='submit')informationError(businessInformationIssues(store,r));
 if(['deal','complete'].includes(action))informationError(businessInformationIssues(store,r,{requireDeal:true}));
}
function applyStage(old,option,payload,note,actorId,now){
 const r={...old,...payload,status:option.target,pendingApproval:null,approverId:null,statusChangeReason:note.trim()};
 if(option.action==='submit'){r.quotedBy=actorId;r.quotedAt=now()}
 if(r.status==='草稿'){r.quotedBy=null;r.quotedAt=null;r.approvedBy=null;r.approvedAt=null;r.approvalNote=null;r.completedAt=null}
 if(r.status==='报价中')r.completedAt=null;
 if(r.status==='履约中')r.completedAt=null;
 if(option.action==='complete')r.completedAt=today(new Date(now()));
 r.terminalFromStatus=['void','cancel'].includes(option.action)?old.status:null;
 r.cancelReason=['void','cancel'].includes(option.action)?note.trim():null;
 return r;
}
function informationPatch(req,input,keys,error){
 const patch={},hidden=req.p.hiddenFor('business'),hiddenKeys=new Set([...hidden].flatMap(key=>sensitive[key]||[]));
 for(const key of keys){
  if(input[key]===undefined||hiddenKeys.has(key))continue;
  const value=input[key]??'';
  if(typeof value!=='string')informationError({[key]:'请填写文字或选择有效资料'});
  const text=key==='notes'?value:value.trim();
  if(key==='deliveryMethod'&&text.length>100)error(400,'交货方式最多100字');
  patch[key]=text;
 }
 return patch;
}
export function installBusinessRoutes(app,{store,clean,getRecord,allowed,audit,error,now,nextId,diff}){
 const save=(req,old,r,action,approval)=>store.transaction(()=>{
  if(old&&store.get('business',old.id)?.version!==old.version)error(409,'资料已更新，请重新打开');
  if(old)store.put('businessHistory',{id:r.id+'-v'+old.version,businessId:r.id,at:now(),actor:req.user.name,action:action+'前的资料',snapshot:old});
  store.put('business',r);
  if(approval)store.put('businessApprovals',approval);
  saveBusinessEvent(store,{record:r,previous:old,user:req.user,action,approval,note:req.body.note,at:r.deletedAt||r.updatedAt});
  audit(req,'business',action,r.id,diff(old,r));
 });
 const current=req=>{const r=getRecord(req,'business',req.params.id);if(req.body.version!==r.version)error(409,'资料已更新，请重新打开后操作');return r};
 app.get('/api/business-approvals',(req,res)=>{
  allowed(req,'business','view');
  const records=store.all('business');
  // Administrators retain the decision trail after a logical deletion. Deleted
  // records never return to the pending queue or gain ordinary record access.
  const historyRecords=new Map(records.filter(r=>req.p.visible('business',r)||req.p.admin&&r.deletedAt).map(r=>[r.id,r]));
  const history=store.all('businessApprovals').filter(a=>a.status!=='待审批'&&historyRecords.has(a.businessId));
  const rows=history.map(a=>{
   const r=historyRecords.get(a.businessId),customer=store.get('customers',r.customerId);
   const record=req.p.mask({...r,pendingApproval:a},'business'),safe=record.pendingApproval;
   if(req.p.hidden.has('notes')){delete safe.decisionNote;delete safe.note}
   return {...safe,businessId:r.id,version:r.version,currentStatus:r.status,recordDeleted:!!r.deletedAt,customerName:customer&&(req.p.admin||req.p.visible('customers',customer))?customer.name:'关联客户',actionLabel:historicalActionNames[a.action]||a.action,canReview:false,isRequester:a.requesterId===req.user.id};
  }).sort((a,b)=>(b.decidedAt||b.requestedAt||'').localeCompare(a.decidedAt||a.requestedAt||''));
  res.json(rows);
 });
 app.get('/api/records/business/:id/status-options',(req,res)=>res.json(businessOptions(store,req.p,getRecord(req,'business',req.params.id))));
 app.get('/api/records/business/:id/history',(req,res)=>{
  const r=getRecord(req,'business',req.params.id);
  const rows=store.all('businessHistory').filter(h=>h.businessId===r.id).sort((a,b)=>b.at.localeCompare(a.at)).map(h=>({...h,snapshot:req.p.mask(h.snapshot,'business')}));
  audit(req,'business','查看历史',r.id);res.json(rows);
 });
 app.get('/api/records/business/:id/timeline',(req,res)=>{
  const r=getRecord(req,'business',req.params.id);
  const result=businessTimeline(store,r,req.p,now());
  audit(req,'business','查看阶段时间线',r.id);res.json(result);
 });
 app.post('/api/records/business',(req,res)=>{
  allowed(req,'business','create');const out=clean(req,'business',req.body);
  const r={...out,id:nextId('business'),status:'草稿',ownerId:out.ownerId||req.user.id,createdAt:now(),updatedAt:now(),createdBy:req.user.id,updatedBy:req.user.id,version:1};save(req,null,r,'新增');res.json(req.p.mask(r,'business'));
 });
 app.put('/api/records/business/:id',(req,res)=>{
  allowed(req,'business','edit');const old=current(req),editable=businessEditableFields(old);
  if(!editable.length)error(409,old.mergeNotice||'此阶段的业务资料已锁定，请选择回退阶段后修改');
  let out;
  if(old.status==='履约中'){
   const restricted=schemas.business.fields.filter(f=>!editable.includes(f.key)&&req.body[f.key]!==undefined&&JSON.stringify(req.body[f.key])!==JSON.stringify(old[f.key]));
   if(restricted.length)error(409,'履约中可修改联系人、交货方式、收货地址和备注；修改报价或产品请回退至报价中或草稿');
   out=informationPatch(req,req.body,editable,error);
   if(out.contactId){const contact=store.get('contacts',out.contactId);if(!contact||contact.deletedAt||contact.customerId!==old.customerId)informationError({contactId:'请选择属于此客户的有效联系人'});}
  }else out=clean(req,'business',req.body,old);
  const r={...old,...out,updatedAt:now(),updatedBy:req.user.id,version:old.version+1};save(req,old,r,'修改');res.json(req.p.mask(r,'business'));
 });
 app.delete('/api/records/business/:id',(req,res)=>{
  allowed(req,'business','delete');const old=current(req);if(old.status!=='草稿'||old.pendingApproval)error(409,'只有没有待审批申请的草稿可以删除，请使用作废或取消申请');
  if(store.all('purchases').some(p=>!p.deletedAt&&(old.legacySources||[]).some(s=>s.module==='sales'&&p.saleId===s.id)))error(409,'存在历史采购关联，不能删除');
  save(req,old,{...old,deletedAt:now(),version:old.version+1},'删除');res.json({ok:true});
 });
 app.post('/api/records/business/:id/action',(req,res)=>{
  const old=current(req),{action}=req.body,note=req.body.note??'',info=businessOptions(store,req.p,old);
  let option=info.options.find(o=>o.action===action);
  const rollback=info.options.find(o=>o.action==='rollback');
  if(action==='rollback'){
   if(rollback?.targets.some(t=>t.value===req.body.targetStage))option={...rollback,target:req.body.targetStage};else option=null;
  }
  // Previous clients may still submit these names. They use exactly the same
  // restricted target list; only the grouped controls are exposed to new UI.
  if(action==='restore'&&rollback?.targets.some(t=>t.value==='草稿'))option={...rollback,action:'restore',target:'草稿'};
  if(action==='reopen'&&['已完成','已取消'].includes(old.status)&&rollback?.targets.some(t=>t.value==='履约中'))option={...rollback,action:'reopen',target:'履约中'};
  if(action==='cancel'&&old.status==='履约中'&&info.options.some(o=>o.action==='void'))option={action:'cancel',target:'已取消',actionGroup:'void'};
  if(!option)error(409,info.notice||'当前阶段或权限不允许此操作');
  if(typeof note!=='string'||note.length>1000)error(400,'变更说明最多1000字');
  const payload=informationPatch(req,req.body,action==='submit'?['date','expiry']:['deal','complete'].includes(action)?['contactId','address','deliveryMethod','dealDate','dueDate']:[],error);
  validateStage(store,{...old,...payload},action,note,error);
  const r={...applyStage(old,option,payload,note,req.user.id,now),updatedAt:now(),updatedBy:req.user.id,version:old.version+1};
  const label=action==='rollback'?(businessMainStages.includes(old.status)?'回退至':'恢复至')+option.target:actionNames[action];
  save(req,old,r,label);res.json({record:req.p.mask(r,'business'),message:'业务阶段已更新'});
 });
}
