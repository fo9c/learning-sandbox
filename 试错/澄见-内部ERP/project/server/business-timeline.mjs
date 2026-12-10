import {randomUUID} from 'node:crypto';
import {sensitive} from './schema.mjs';

const stages=new Set(['草稿','待审批','报价中','已成交','履约中','已完成','已作废','已取消']);
const terminalStages=new Set(['已完成','已作废','已取消']);
export const canonicalBusinessStatus=status=>({'待审批':'草稿','已成交':'履约中'}[status]||status);
const timestamp=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;
const kindFor=(action,approval)=>{
 if(action==='新增')return 'create';
 if(['修改','修改资料','编辑资料','上传附件'].includes(action))return 'edit';
 if(action==='删除')return 'delete';
 if(approval?.status==='待审批')return 'request';
 if(approval?.status==='已通过')return 'approve';
 if(approval?.status==='已退回')return 'reject';
 if(approval?.status==='已撤回')return 'withdraw';
 return 'stage';
};
const isCreationEvent=event=>event.fromStatus===null&&event.version===1&&event.snapshot?.version===1&&event.snapshot.status==='草稿'&&timestamp(event.snapshot.createdAt)===timestamp(event.at)&&!!timestamp(event.at);

// Keep the operation and its resulting version in the same transaction as the
// live record. An audit failure must roll all three back together.
export function saveBusinessEvent(store,{record,previous,user,action,approval,note,at}){
 const event={id:randomUUID(),businessId:record.id,at:timestamp(previous?at||record.updatedAt:record.createdAt||at||record.updatedAt),actorId:user.id,actor:user.name,action,kind:kindFor(action,approval),fromStatus:previous?.status||null,toStatus:record.status,version:record.version,note:typeof note==='string'?note.trim():'',snapshot:structuredClone(record),inferred:false,source:'businessEvents'};
 if(isCreationEvent(event))event.kind='create';
 if(approval)event.approval=structuredClone(approval);
 store.put('businessEvents',event);
 return event;
}

function recoverEvents(store,record){
 const native=store.all('businessEvents').filter(e=>e.businessId===record.id&&timestamp(e.at)&&e.snapshot&&stages.has(e.snapshot.status)).map(e=>{
  // Earlier example events used descriptive action labels with kind=stage.
  // Correct their display from preserved creation metadata, without rewriting
  // stored events or assuming that any first observed version was a creation.
  const event={...e,version:e.version??e.snapshot.version};
  if(isCreationEvent(event))event.kind='create';
  else if(kindFor(event.action,event.approval)==='edit')event.kind='edit';
  return event;
 });
 const histories=store.all('businessHistory').filter(h=>h.businessId===record.id&&h.snapshot&&h.snapshot.id===record.id&&stages.has(h.snapshot.status));
 const approvals=store.all('businessApprovals').filter(a=>a.businessId===record.id);
 const snapshots=new Map(histories.filter(h=>Number.isInteger(h.snapshot.version)).map(h=>[h.snapshot.version,h.snapshot]));
 for(const e of native)if(Number.isInteger(e.snapshot.version))snapshots.set(e.snapshot.version,e.snapshot);
 snapshots.set(record.version,record);
 const byVersion=new Map(native.map(e=>[e.snapshot.version,e]));
 const legacy=!!record.legacySources?.length||histories.some(h=>h.action==='合并为客户业务单');
 const events=[...native];
 const versions=[...snapshots.keys()].filter(Number.isInteger).sort((a,b)=>a-b);
 const first=snapshots.get(versions[0]);
 if(first&&!byVersion.has(first.version)){
  const migration=histories.find(h=>h.action==='合并为客户业务单'&&h.snapshot.version===first.version);
  const creation=!legacy&&first.version===1&&first.status==='草稿'&&!!timestamp(first.createdAt);
  const start=timestamp(migration?.at)||(creation?timestamp(first.createdAt):timestamp(first.updatedAt))||(!legacy?timestamp(first.createdAt):null);
  if(start){
   const actorId=migration?null:creation?first.createdBy:first.updatedBy;
   events.push({id:record.id+'-baseline-v'+first.version,businessId:record.id,at:start,actorId:actorId||null,actor:migration?'系统':store.get('users',actorId||'')?.name||'未记录',action:creation?'历史创建记录':migration?'历史合并记录':'首次可验证资料',kind:'baseline',fromStatus:null,toStatus:first.status,version:first.version,note:'',snapshot:first,inferred:true,source:'businessHistory'});
  }
 }
 for(const h of histories){
  if(h.action==='合并为客户业务单'||!Number.isInteger(h.snapshot.version))continue;
  const version=h.snapshot.version+1,after=snapshots.get(version);
  if(!after||byVersion.has(version)||!timestamp(h.at))continue;
  const action=(h.action||'历史更新').replace(/前的资料$/,'');
  const pendingChanged=after.pendingApproval&&JSON.stringify(after.pendingApproval)!==JSON.stringify(h.snapshot.pendingApproval);
  const decisionChanged=after.lastApproval&&JSON.stringify(after.lastApproval)!==JSON.stringify(h.snapshot.lastApproval);
  const approval=pendingChanged?after.pendingApproval:decisionChanged?after.lastApproval:null;
  const operationAt=timestamp(after.updatedAt)||timestamp(h.at);
  const event={id:h.id+'-after',businessId:record.id,at:operationAt,actorId:after.updatedBy||null,actor:h.actor||'未记录',action,kind:kindFor(action,approval),fromStatus:h.snapshot.status,toStatus:after.status,version,note:decisionChanged?approval.decisionNote||'':approval?.note||after.statusChangeReason||'',snapshot:after,inferred:true,source:'businessHistory'};
  if(approval)event.approval=approval;
  events.push(event);byVersion.set(version,event);
 }
 // A record predating event logging may have only a current state. Never
 // fabricate a draft, approval, or deal before that first known state.
 if(!events.length){
  const start=timestamp(record.updatedAt)||(!legacy?timestamp(record.createdAt):null);
  if(start)events.push({id:record.id+'-current-baseline',businessId:record.id,at:start,actorId:record.updatedBy||null,actor:store.get('users',record.updatedBy||'')?.name||'未记录',action:'首次可验证资料',kind:'baseline',fromStatus:null,toStatus:record.status,version:record.version,note:'',snapshot:record,inferred:true,source:'current'});
 }
 // Approval rows can retain a verifiable stage boundary even when its full
 // business version is missing. Such events carry no invented snapshot.
 for(const a of approvals){
  const requestAt=timestamp(a.requestedAt),decisionAt=timestamp(a.decidedAt);
  if(requestAt&&!events.some(e=>e.approval?.id===a.id&&e.kind==='request')){
   const snapshot=[...snapshots.values()].find(s=>s.pendingApproval?.id===a.id)||null;
   const status=a.action==='submit'?'待审批':a.fromStatus;
   if(stages.has(status))events.push({id:a.id+'-request',businessId:record.id,at:requestAt,actorId:a.requesterId||null,actor:a.requesterName||'未记录',action:a.action==='submit'?'提交审批':'申请阶段变更',kind:'request',fromStatus:a.fromStatus,toStatus:status,version:snapshot?.version??null,note:a.note||'',snapshot,inferred:true,source:'businessApprovals',approval:{...a,status:'待审批',decidedBy:undefined,decidedName:undefined,decidedAt:undefined,decisionNote:undefined}});
  }
  const decisionKind=({'已通过':'approve','已退回':'reject','已撤回':'withdraw'})[a.status];
  if(decisionAt&&decisionKind&&!events.some(e=>e.approval?.id===a.id&&e.kind===decisionKind)){
   const snapshot=[...snapshots.values()].find(s=>s.lastApproval?.id===a.id&&s.lastApproval.status===a.status)||null;
   const status=a.status==='已通过'?a.targetStatus:a.fromStatus;
   if(stages.has(status))events.push({id:a.id+'-decision',businessId:record.id,at:decisionAt,actorId:a.decidedBy||null,actor:a.decidedName||'未记录',action:a.status,kind:decisionKind,fromStatus:a.action==='submit'?'待审批':a.fromStatus,toStatus:status,version:snapshot?.version??null,note:a.decisionNote||'',snapshot,inferred:true,source:'businessApprovals',approval:a});
  }
 }
 return {events:events.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)||(a.version??0)-(b.version??0)),legacy};
}

function maskEvent(event,p){
 const hidden=p.hiddenFor?.('business')||p.hidden||new Set();
 const keys=new Set([...hidden].flatMap(k=>sensitive[k]||[]));
 if(hidden.has('contact'))keys.add('contactId');
 if(hidden.has('notes'))for(const key of ['note','decisionNote','statusChangeReason','cancelReason','approvalNote'])keys.add(key);
 if(hidden.size)keys.add('attachments');
 // Existing policy masking is the authority; recurse afterward because nested
 // item notes and approval payloads must not reintroduce restricted fields.
 const scrub=value=>{
  if(Array.isArray(value))return value.map(scrub);
  if(!value||typeof value!=='object')return value;
  return Object.fromEntries(Object.entries(value).filter(([key])=>!keys.has(key)).map(([key,v])=>[key,scrub(v)]));
 };
 const safe={...event,fromStatus:canonicalBusinessStatus(event.fromStatus),toStatus:canonicalBusinessStatus(event.toStatus),snapshot:event.snapshot?scrub(p.mask(event.snapshot,'business')):null};
 if(event.toStatus!==safe.toStatus)safe.legacyStatus=event.toStatus;
 if(event.fromStatus!==safe.fromStatus)safe.legacyFromStatus=event.fromStatus;
 if(hidden.has('notes'))delete safe.note;
 if(event.approval){
  const wrapper=p.mask({pendingApproval:event.approval},'business');
  safe.approval=scrub(wrapper.pendingApproval);
 }
 return safe;
}

export function businessTimeline(store,record,p,asOf=new Date().toISOString()){
 const observedAt=timestamp(asOf)||new Date().toISOString();
 const {events:raw,legacy}=recoverEvents(store,record);
 const events=raw.map(e=>maskEvent(e,p)),segments=[];
 for(const event of events){
  let segment=segments.at(-1);
  if(!segment||segment.status!==event.toStatus){
   if(segment)segment.endAt=event.at;
   segment={id:record.id+'-segment-'+segments.length,status:event.toStatus,label:terminalStages.has(event.toStatus)?event.toStatus+' · 状态持续':event.toStatus,startAt:event.at,endAt:event.at,current:false,terminal:terminalStages.has(event.toStatus),inferred:!!event.inferred,durationMs:0,eventIds:[],events:[]};
   segments.push(segment);
  }
  segment.inferred||=!!event.inferred;
  segment.eventIds.push(event.id);segment.events.push(event);
 }
 const current=segments.at(-1);
 if(current){current.current=true;current.endAt=observedAt;}
 for(const segment of segments)segment.durationMs=Math.max(0,Date.parse(segment.endAt)-Date.parse(segment.startAt));
 const recordedVersions=new Set(raw.map(e=>e.version));
 const complete=!legacy&&raw.some(e=>e.kind==='create'&&e.version===1)&&!raw.some(e=>e.inferred)&&Array.from({length:record.version},(_,i)=>i+1).every(v=>recordedVersions.has(v));
 const inferred=raw.some(e=>e.inferred);
 const coverage={complete,legacy,inferred,fromAt:segments[0]?.startAt||null,message:complete?'从草稿创建起的操作和阶段已完整记录。':legacy?'此业务单由历史单据合并，合并前的阶段时长不可验证；仅展示可验证的记录。':inferred?'此业务单包含启用时间线之前的资料，部分操作由历史快照重建；未记录的阶段不补造。':'部分历史操作缺少记录，仅展示可验证的时间和资料。'};
 return {businessId:record.id,asOf:observedAt,segments,events,coverage};
}
