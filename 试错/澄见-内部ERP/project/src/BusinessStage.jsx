import React,{useEffect,useId,useRef,useState} from 'react';
import {X,ArrowRight,History,Check,Info,LoaderCircle,Undo2,Ban} from 'lucide-react';
import Select from './Select.jsx';
import './BusinessStage.css';
const formatTime=v=>!v?'—':v.endsWith('Z')?new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date(v)):v.replace('T',' ').slice(0,19);
const stages=['草稿','报价中','履约中','已完成'];
const dateValid=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const fieldLabels={contactId:'客户联系人',address:'收货地址',deliveryMethod:'交货方式',dealDate:'成交日期',dueDate:'要求交货日期',expiry:'报价有效期'};
async function get(path){const response=await fetch('/api'+path);const data=await response.json().catch(()=>({}));if(!response.ok){if(response.status===401)window.dispatchEvent(new Event('cj:auth-required'));if(data.code==='PASSWORD_CHANGE_REQUIRED')window.dispatchEvent(new Event('cj:password-required'));throw Error(data.error||'无法读取业务单阶段，请重试')}return data;}
export function BusinessStage({ctx,r}){
 const [info,setInfo]=useState(null),[error,setError]=useState(''),[selected,setSelected]=useState(null),[values,setValues]=useState({}),[note,setNote]=useState('');
 const [fieldErrors,setFieldErrors]=useState({}),[submitError,setSubmitError]=useState(''),[submitting,setSubmitting]=useState(false);
 const requestPending=useRef(false),busyRef=useRef(false),formRef=useRef(null),triggerRef=useRef(null),dialogId=useId();
 const busy=ctx.busy||submitting;busyRef.current=busy;
 useEffect(()=>{let active=true;setInfo(null);setError('');get(`/records/business/${encodeURIComponent(r.id)}/status-options`).then(v=>{if(active)setInfo(v)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[r.id,r.version]);
 useEffect(()=>{
  if(!selected)return;
  const oldOverflow=document.body.style.overflow;document.body.style.overflow='hidden';
  formRef.current?.querySelector('button[role="combobox"],input,textarea')?.focus();
  const keyboard=e=>{
   if(document.querySelector('.select-menu'))return;
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(!requestPending.current&&!busyRef.current)setSelected(null)}
   if(e.key==='Tab'){
    const nodes=[...formRef.current?.closest('[role="dialog"]').querySelectorAll('button:not(:disabled),input:not(:disabled):not([tabindex="-1"]),textarea:not(:disabled)')||[]];
    if(!nodes.length)return;const first=nodes[0],last=nodes.at(-1);
    if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
    else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
   }
  };
  document.addEventListener('keydown',keyboard,true);
  return()=>{document.body.style.overflow=oldOverflow;document.removeEventListener('keydown',keyboard,true);triggerRef.current?.focus()};
 },[selected]);
 const set=(key,value)=>{setValues(v=>({...v,[key]:value}));setFieldErrors(old=>{const next={...old};delete next[key];return next})};
 const close=()=>{if(!requestPending.current&&!busy)setSelected(null)};
 const rollback=selected?.actionGroup==='rollback'||selected?.action==='rollback';
 const isDeal=selected?.action==='deal',isComplete=selected?.action==='complete',requiresReason=selected?.requiresReason||rollback||selected?.actionGroup==='void';
 const target=rollback?values.targetStage:selected?.target;
 const contacts=ctx.data.records.contacts.filter(c=>c.customerId===r.customerId);
 const options=info?.options||[];
 const forward=options.find(o=>o.actionGroup==='forward'||['submit','deal','complete'].includes(o.action));
 const voidOption=options.find(o=>o.actionGroup==='void'||o.action==='void');
 const rollbackOption=options.find(o=>o.actionGroup==='rollback'||o.action==='rollback');
 const missing=Object.keys({...info?.dataIssues,...(r.status==='报价中'?Object.fromEntries(Object.entries(info?.nextDataIssues||{}).filter(([key])=>!['dealDate','dueDate'].includes(key))):{})});
 const showContact=(isDeal||isComplete)&&(!r.contactId||!contacts.some(c=>c.id===r.contactId)||fieldErrors.contactId);
 const showAddress=(isDeal||isComplete)&&(!r.address?.trim()||fieldErrors.address);
 const showDelivery=(isDeal||isComplete)&&(!r.deliveryMethod?.trim()||fieldErrors.deliveryMethod);
 const showDates=isDeal||isComplete&&(!dateValid(r.dealDate)||!dateValid(r.dueDate)||r.dueDate<r.dealDate||r.dealDate<r.date||fieldErrors.dealDate||fieldErrors.dueDate);
 const open=(option,event)=>{triggerRef.current=event.currentTarget;setSelected(option);setNote('');setSubmitError('');setFieldErrors({});setValues({targetStage:option.targets?.at(-1)?.value||'',contactId:r.contactId||'',address:r.address||'',deliveryMethod:r.deliveryMethod||'',dealDate:r.dealDate||new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'}),dueDate:r.dueDate||'',expiry:r.expiry||''})};
 const focusError=errors=>{const key=Object.keys(errors)[0];formRef.current?.querySelector(`[data-stage-field="${key}"] input:not([aria-hidden]),[data-stage-field="${key}"] textarea,[data-stage-field="${key}"] button[role="combobox"]`)?.focus()};
 const submit=async e=>{
  e.preventDefault();if(!selected||requestPending.current||busy)return;
  const errors={};
  if(requiresReason&&!note.trim())errors.note='请填写本次变更的原因。';
  if(rollback&&!selected.targets?.some(t=>t.value===values.targetStage))errors.targetStage='请选择可回退的阶段。';
  if(showContact&&(!values.contactId||!contacts.some(c=>c.id===values.contactId)))errors.contactId='请选择该客户的联系人。';
  if(showAddress&&!values.address.trim())errors.address='请填写实际收货地址。';
  if(showDelivery&&!values.deliveryMethod.trim())errors.deliveryMethod='请选择或填写交货方式。';
  if(showDates){if(!dateValid(values.dealDate))errors.dealDate='请选择有效的成交日期。';else if(r.date&&values.dealDate<r.date)errors.dealDate='成交日期不能早于报价日期。';if(!dateValid(values.dueDate))errors.dueDate='请选择有效的要求交货日期。';else if(dateValid(values.dealDate)&&values.dueDate<values.dealDate)errors.dueDate='交货日期不能早于成交日期。'}
  setFieldErrors(errors);setSubmitError('');if(Object.keys(errors).length){focusError(errors);return}
  const payload={note:note.trim()};if(rollback)payload.targetStage=values.targetStage;
  if(isDeal||isComplete){if(showContact)payload.contactId=values.contactId;if(showAddress)payload.address=values.address.trim();if(showDelivery)payload.deliveryMethod=values.deliveryMethod.trim();if(showDates){payload.dealDate=values.dealDate;payload.dueDate=values.dueDate}}
  requestPending.current=true;setSubmitting(true);
  try{const result=await ctx.workflow('business',r,selected.action,payload);if(result)setSelected(null);else setSubmitError('未保存，请根据页面提示重试。')}
  catch(e){setSubmitError(e.message||'保存失败，请重试。');if(e.fieldErrors){setFieldErrors(e.fieldErrors);setTimeout(()=>focusError(e.fieldErrors),0)}}
  finally{requestPending.current=false;setSubmitting(false)}
 };
 const fieldError=key=>fieldErrors[key]&&<small id={`${dialogId}-${key}-error`} className="business-stage-field-error" role="alert">{fieldErrors[key]}</small>;
 const current=stages.indexOf(r.status);
 return <section className="business-stage">
  <div className="business-steps" aria-label="业务阶段">{stages.map((stage,i)=><span key={stage} aria-current={i===current?'step':undefined} className={i===current?'current':i<current?'past':''}><i>{i<current?<Check size={12} aria-hidden="true"/>:i+1}</i>{stage}{i<stages.length-1&&<ArrowRight size={12} aria-hidden="true"/>}</span>)}</div>
  {current<0&&<p className="business-ended">当前为{r.status}。可选择恢复阶段并填写原因，继续处理这份业务单。</p>}
  <p className="business-stage-help">每次推进、作废和回退都会保存操作人、时间与资料版本。回退可选择前面的阶段，保留已填写的业务资料。</p>
  <div className="business-stage-actions business-stage-three-actions">
   {forward&&<button type="button" className="btn small primary" disabled={busy} onClick={e=>open(forward,e)}>{forward.label}<ArrowRight size={14} aria-hidden="true"/></button>}
   {voidOption&&<button type="button" className="btn small business-void" disabled={busy} onClick={e=>open(voidOption,e)}><Ban size={14} aria-hidden="true"/>作废</button>}
   {rollbackOption&&<button type="button" className="btn small" disabled={busy} onClick={e=>open(rollbackOption,e)}><Undo2 size={14} aria-hidden="true"/>{['已作废','已取消'].includes(r.status)?'恢复阶段':'回退阶段'}</button>}
  </div>
  {!info&&!error&&<p className="muted" role="status">正在检查阶段操作…</p>}
  {missing.length>0&&<p className="business-stage-data-note"><Info size={14} aria-hidden="true"/>资料需补充：{missing.map(k=>fieldLabels[k]||ctx.data.schemas.business.fields.find(f=>f.key===k)?.label||k).join('、')}。草稿和报价中可编辑资料；履约中可编辑交货资料。成交或完成窗口可直接补填缺失的交货信息。</p>}
  {info?.notice&&<p className="business-stage-data-note">{info.notice}</p>}{error&&<p className="form-error" role="alert">{error}</p>}
  {selected&&<div className="overlay business-stage-overlay" onMouseDown={e=>e.target===e.currentTarget&&close()}><section className="modal business-stage-modal" role="dialog" aria-modal="true" aria-labelledby={`${dialogId}-title`} aria-describedby={`${dialogId}-description`} aria-busy={busy}>
   <header><div><span className="business-stage-eyebrow">业务阶段变更</span><h2 id={`${dialogId}-title`}>{rollback?'选择'+(['已作废','已取消'].includes(r.status)?'恢复':'回退')+'阶段':selected.label}</h2></div><button type="button" className="icon-btn" aria-label="关闭" disabled={busy} onClick={close}><X size={19} aria-hidden="true"/></button></header>
   <form ref={formRef} noValidate onSubmit={submit}><div className="modal-body business-stage-body">
    <div className="business-stage-transition"><div><span>当前阶段</span><strong>{r.status}</strong></div><ArrowRight size={20} aria-hidden="true"/><div className="business-stage-target"><span>变更后</span><strong>{target||'请选择'}</strong></div></div>
    <div className="business-stage-explanation"><Info size={16} aria-hidden="true"/><p id={`${dialogId}-description`}>{rollback?'选择要返回的阶段并填写原因。客户、联系人、产品及已填交货资料会保留，旧操作和版本继续可查。':isDeal?'确认客户已接受报价，填写成交和约定交货日期后直接进入履约中。缺失的交货资料可以在这里补齐。':isComplete?'确认本单已交付。若旧资料有缺项，在此补齐后即可完成，无需先退回草稿。':selected.action==='submit'?'开始报价后可导出报价文件并自行发送给客户。报价阶段仍可以编辑资料，修改会保存历史版本。':'作废后结束本次业务处理，需说明原因。资料和历史保留，后续仍可通过恢复阶段重新处理。'}</p></div>
    {rollback&&<label className="field business-stage-input-group" data-stage-field="targetStage" htmlFor={`${dialogId}-target`}><span>目标阶段 <em>*</em></span><Select id={`${dialogId}-target`} aria-label="目标阶段" name="targetStage" aria-invalid={Boolean(fieldErrors.targetStage)} aria-describedby={fieldErrors.targetStage?`${dialogId}-targetStage-error`:undefined} disabled={busy} required value={values.targetStage||''} onChange={e=>set('targetStage',e.target.value)}>{selected.targets?.map(t=><option key={t.value} value={t.value}>{t.label||t.value}</option>)}</Select>{fieldError('targetStage')}</label>}
    {showContact&&<label className="field business-stage-input-group" data-stage-field="contactId" htmlFor={`${dialogId}-contact`}><span>客户联系人 <em>*</em></span><Select id={`${dialogId}-contact`} aria-label="客户联系人" name="contactId" aria-invalid={Boolean(fieldErrors.contactId)} aria-describedby={fieldErrors.contactId?`${dialogId}-contactId-error`:undefined} disabled={busy} required value={values.contactId||''} onChange={e=>set('contactId',e.target.value)}><option value="">请选择客户联系人</option>{contacts.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</Select>{!contacts.length&&<small>该客户暂无联系人，请先在客户档案添加联系人。</small>}{fieldError('contactId')}</label>}
    {showDelivery&&<label className="field business-stage-input-group" data-stage-field="deliveryMethod" htmlFor={`${dialogId}-delivery`}><span>交货方式 <em>*</em></span><input id={`${dialogId}-delivery`} name="deliveryMethod" autoComplete="off" aria-invalid={Boolean(fieldErrors.deliveryMethod)} aria-describedby={fieldErrors.deliveryMethod?`${dialogId}-deliveryMethod-error`:undefined} type="text" maxLength={100} required disabled={busy} placeholder="例如：客户自提、快递或物流…" value={values.deliveryMethod||''} onChange={e=>set('deliveryMethod',e.target.value)}/>{fieldError('deliveryMethod')}</label>}
    {showAddress&&<label className="field business-stage-input-group" data-stage-field="address" htmlFor={`${dialogId}-address`}><span>收货地址 <em>*</em></span><input id={`${dialogId}-address`} name="address" autoComplete="off" aria-invalid={Boolean(fieldErrors.address)} aria-describedby={fieldErrors.address?`${dialogId}-address-error`:undefined} type="text" required disabled={busy} placeholder="请输入本次业务的实际收货地址…" value={values.address||''} onChange={e=>set('address',e.target.value)}/>{fieldError('address')}</label>}
    {showDates&&<div className="business-stage-dates">{['dealDate','dueDate'].map(key=><label className="field" key={key} data-stage-field={key} htmlFor={`${dialogId}-${key}`}><span>{fieldLabels[key]} <em>*</em></span><input id={`${dialogId}-${key}`} name={key} autoComplete="off" type="date" required min={key==='dealDate'?r.date:values.dealDate||r.date} disabled={busy} aria-invalid={Boolean(fieldErrors[key])} aria-describedby={fieldErrors[key]?`${dialogId}-${key}-error`:undefined} value={values[key]||''} onChange={e=>set(key,e.target.value)}/>{fieldError(key)}</label>)}</div>}
    <label className="field business-stage-note" data-stage-field="note" htmlFor={`${dialogId}-note`}><span>{requiresReason?'变更原因':'操作说明'} {requiresReason?<em>*</em>:<small>选填</small>}</span><textarea id={`${dialogId}-note`} name="note" autoComplete="off" aria-describedby={fieldErrors.note?`${dialogId}-note-error`:undefined} required={requiresReason} maxLength={1000} rows={3} disabled={busy} placeholder={requiresReason?'请说明本次作废或回退的原因…':'可补充本次操作的说明…'} aria-invalid={Boolean(fieldErrors.note)} value={note} onChange={e=>{setNote(e.target.value);setFieldErrors(old=>({...old,note:undefined}))}}/>{fieldError('note')}</label>
    <div className="business-stage-note-meta"><small>随本次操作保存，便于追溯。</small><small>{note.length} / 1000</small></div>
    {submitError&&<p className="business-stage-submit-error" role="alert">{submitError}</p>}
   </div><footer className="business-stage-footer"><button type="button" className="btn" disabled={busy} onClick={close}>取消</button><button type="submit" className="btn primary" disabled={busy}>{busy&&<LoaderCircle className="business-stage-spinner" size={15} aria-hidden="true"/>}{busy?'正在保存…':rollback?'确认'+(['已作废','已取消'].includes(r.status)?'恢复':'回退'):isDeal?'确认成交并开始履约':isComplete?'确认完成交付':selected.action==='submit'?'开始报价':'确认作废'}</button></footer></form>
  </section></div>}
 </section>;
}
export function BusinessHistory({ctx,r}){
 const [rows,setRows]=useState(null),[error,setError]=useState('');
 useEffect(()=>{get(`/records/business/${r.id}/history`).then(setRows).catch(e=>setError(e.message))},[r.id,r.version]);
 return <div className="business-history"><p className="muted">保留合并前的单据，以及每次修改或阶段变化前的资料。当前资料见“基本信息”。</p>{error&&<p className="form-error">{error}</p>}{rows===null&&!error&&<p>正在读取历史…</p>}{rows?.length===0&&<p>暂无历史版本。</p>}{rows?.map(h=><details key={h.id}><summary><History size={16} aria-hidden="true"/><span><b>{h.action}</b><small>{formatTime(h.at)} · {h.actor} · {h.snapshot.status}</small></span></summary><dl>{Object.entries(h.snapshot).filter(([k,v])=>v!==null&&v!==undefined&&!['attachments','items','legacySources','deletedAt','pendingApproval','lastApproval'].includes(k)).map(([k,v])=><div key={k}><dt>{ctx.data.schemas.business.fields.find(f=>f.key===k)?.label||({id:'编号',status:'当时状态',dealDate:'成交日期',dueDate:'要求交货日期',total:'含税总价',subtotal:'产品总金额',net:'折后金额',tax:'税额',version:'版本',createdAt:'创建时间',updatedAt:'更新时间',createdBy:'创建人',updatedBy:'修改人',approvedBy:'历史审批人',approvedAt:'历史审批时间',approvalNote:'历史审批意见',quotedBy:'报价操作人',quotedAt:'开始报价时间',quoteNote:'报价说明',approverId:'指定审批人',completedAt:'完成日期',cancelReason:'取消原因',statusChangeReason:'变更原因',source:'来源',mergeNotice:'关联核对说明',quoteId:'原报价编号',saleId:'原销售编号',businessId:'合并业务编号',statusBeforeConversion:'转单前状态',conversionVoidedAt:'撤销转单时间'})[k]||k}</dt><dd>{k==='customerId'?ctx.data.records.customers.find(c=>c.id===v)?.name||v:k==='contactId'?ctx.data.records.contacts.find(c=>c.id===v)?.name||v:['ownerId','createdBy','updatedBy','approvedBy','approverId','quotedBy'].includes(k)?ctx.data.users.find(u=>u.id===v)?.name||v:typeof v==='object'?JSON.stringify(v):typeof v==='string'&&v.endsWith('Z')?formatTime(v):String(v)||'—'}</dd></div>)}</dl>{h.snapshot.items&&<div className="table-scroll"><table><thead><tr><th>产品</th><th>数量</th><th>单价</th><th>小计</th></tr></thead><tbody>{h.snapshot.items.map((i,n)=><tr key={n}><td>{i.code} · {i.name}</td><td>{i.quantity} {i.unit}</td><td>{i.price}</td><td>{(i.quantity*i.price).toFixed(2)}</td></tr>)}</tbody></table></div>}{h.snapshot.attachments?.map(a=><a className="related-row" key={a.key} href={`/api/files/business/${r.id}/${a.key}`} download>{a.name}</a>)}</details>)}</div>
}
