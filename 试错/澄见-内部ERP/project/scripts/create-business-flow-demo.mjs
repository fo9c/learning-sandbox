import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {today,totals} from '../server/schema.mjs';
import {saveBusinessEvent} from '../server/business-timeline.mjs';

export const demoBusinessId='YW-DEMO-FLOW-001';
export function createBusinessFlowDemo(store,{day=today()}={}){
 const existing=store.get('business',demoBusinessId);
 if(existing)return {record:existing,created:false};
 const customer=store.all('customers').find(c=>!c.deletedAt&&store.all('contacts').some(p=>!p.deletedAt&&p.customerId===c.id));
 if(!customer)throw new Error('示例需要一位已有客户和其联系人，不会自动添加客户档案。');
 const contact=store.all('contacts').find(p=>!p.deletedAt&&p.customerId===customer.id);
 const owner=store.get('users',customer.ownerId);
 if(!owner||owner.status!=='正常')throw new Error('示例客户需要一位正常的内部负责人。');
 const hour=3600000,dayMs=24*hour,start=Date.parse(day+'T09:00:00+08:00')-4*dayMs;
 const at=offset=>new Date(start+offset).toISOString();
 const sampleNotice='示例业务单：操作时间、产品和收货资料为虚构，用于展示草稿重入、重新报价和交付过程，不代表真实经营业务。';
 const base={id:demoBusinessId,demo:true,customerId:customer.id,contactId:contact.id,ownerId:owner.id,date:today(new Date(start)),expiry:day,items:[{code:'DEMO-CP001',name:'示例保温杯 450ml',unit:'个',quantity:500,price:38}],discount:0,taxRate:'13',deliveryMethod:'物流',address:'示例收货地点（非真实地址）',payment:'仅供示例',notes:sampleNotice,attachments:[],createdAt:at(0),createdBy:owner.id,pendingApproval:null,approverId:null};
 const steps=[
  {offset:0,status:'草稿',action:'新增示例草稿',note:'准备向所选客户联系人报价。'},
  {offset:5*hour,status:'报价中',action:'开始报价',note:'首次报价：500个，未税单价38元。'},
  {offset:dayMs+2*hour,status:'草稿',action:'退回草稿，重新编辑',note:'客户调整数量，退回草稿重新核价。'},
  {offset:dayMs+3*hour,status:'草稿',action:'修改资料',note:'调整为600个，未税单价36元。',items:[{code:'DEMO-CP001',name:'示例保温杯 450ml',unit:'个',quantity:600,price:36}]},
  {offset:dayMs+6*hour,status:'报价中',action:'开始报价',note:'第二次报价：600个，未税单价36元。'},
  {offset:2*dayMs+hour,status:'履约中',action:'确认成交并开始履约',note:'客户已确认修订报价，约定交期后直接进入履约。'},
  {offset:3*dayMs+7*hour,status:'已完成',action:'完成交付',note:'示例产品已交付，客户确认收货。'}
 ];
 let previous=null;
 store.transaction(()=>{
  for(const [index,step] of steps.entries()){
   const eventAt=at(step.offset);
   let record={...(previous||base),...totals({...previous,...base,items:step.items||previous?.items||base.items}),status:step.status,version:index+1,updatedAt:eventAt,updatedBy:owner.id,statusChangeReason:step.note,notes:sampleNotice+'\n'+step.note};
   if(step.items)record.items=step.items;
   if(step.status==='报价中'){record.quotedBy=owner.id;record.quotedAt=eventAt;}
   if(step.status==='草稿'){record.quotedBy=null;record.quotedAt=null;record.dealDate='';record.dueDate='';record.completedAt=null;}
   if(step.status==='履约中'){record.dealDate=today(new Date(eventAt));record.dueDate=day;}
   if(step.status==='已完成')record.completedAt=today(new Date(eventAt));
   if(previous)store.put('businessHistory',{id:record.id+'-v'+previous.version,businessId:record.id,at:eventAt,actor:owner.name+'（示例）',action:step.action+'前的资料',snapshot:previous});
   store.put('business',record);
   saveBusinessEvent(store,{record,previous,user:{...owner,name:owner.name+'（示例）'},action:step.action,note:step.note,at:eventAt});
   previous=record;
  }
  store.audit({actorId:'system',actor:'系统',at:new Date().toISOString(),module:'business',action:'新增示例业务单',object:demoBusinessId,result:'成功',changes:{说明:{after:sampleNotice}}});
 });
 return {record:previous,created:true};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const {createApp}=await import('../server/index.mjs');
 const {store}=createApp();
 try{const result=createBusinessFlowDemo(store);process.stdout.write(JSON.stringify({id:result.record.id,created:result.created,status:result.record.status})+'\n');}finally{store.db.close();}
}
