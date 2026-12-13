import React,{useId,useState} from 'react';
import {Check,Search} from 'lucide-react';

const statusClasses={'潜在':'potential','跟进中':'following','已成交':'won','持续合作':'ongoing','流失':'lost','待准入':'following','合格':'ongoing','冻结':'potential','淘汰':'lost'};
const gradeOf=value=>/^[ABCD]/.test(value||'')?value[0]:'';
const gradeDescription=value=>/^[ABCD]级$/.test(value||'')?'级':value?.replace(/^[ABCD]级[（(]?/,'').replace(/[）)]$/,'')||value||'未分级';

// Read-only indicators stay quiet; the form owns the selection treatment.
export function CustomerBadge({kind,value,labelled=false,entityLabel='客户'}){
 const grade=gradeOf(value),description=kind==='level'?gradeDescription(value):value||'未设置';
 return <span className={`customer-badge customer-${kind} ${kind==='level'?'grade-'+(grade||'none'):'status-'+(statusClasses[value]||'potential')} ${labelled?'is-labelled':''}`} aria-label={`${entityLabel}${kind==='level'?'等级':'状态'}：${value||(kind==='level'?'未分级':'未设置')}`}>
  {labelled&&<small>{entityLabel}{kind==='level'?'等级':'状态'}</small>}
  <span className="customer-badge-value">{kind==='level'?<b className="grade-letter" aria-hidden="true">{grade||'—'}</b>:<i className="customer-status-dot" aria-hidden="true"/>}<span>{description}</span></span>
 </span>;
}
export function CustomerChoices({field,value,onChange}){
 const name=useId(),options=field.key==='level'?['',...field.options]:field.options;
 return <div className="customer-choice-group" role="radiogroup" aria-label={field.label}>{options.map(option=><label className="customer-choice" key={option}>
  <input type="radio" name={name} aria-label={option||'未分级'} value={option} checked={(value||'')===option} onChange={()=>onChange(option)}/>
  <span className="customer-choice-body">{field.key==='level'&&gradeOf(option)&&<b className="customer-choice-code" aria-hidden="true">{gradeOf(option)}</b>}<span>{field.key==='level'?gradeDescription(option):option}</span><Check size={14} className="choice-check" aria-hidden="true"/></span>
 </label>)}</div>;
}
function Person({user,data}){
 const department=data.departments.find(d=>d.id===user?.departmentId)?.name;
 return <><span className="internal-person-avatar">{user?.name?.slice(-2)||'员工'}</span><span className="internal-person-text"><b>{user?.name||'当前负责人'}</b><small>{[department,user?.position].filter(Boolean).join(' · ')||'公司内部成员'}</small></span></>;
}
export function CustomerOwnerPicker({data,value,onChange,module='customers'}){
 const entityLabel=module==='suppliers'?'供应商':'客户';
 const [query,setQuery]=useState(''),name=useId(),users=(data.assignableUsersByModule?.[module]||(module==='customers'?data.assignableUsers:null)||data.users).filter(u=>u.status==='正常'),current=data.users.find(u=>u.id===value);
 const options=users.filter(u=>[u.name,u.position,data.departments.find(d=>d.id===u.departmentId)?.name].join(' ').includes(query.trim()));
 return <section className="internal-owner-section" aria-label="内部负责人选择"><div className="internal-owner-title"><div><h3>内部负责人 <em>*</em></h3><p>选择负责维护此{entityLabel}的团队成员</p></div></div>{users.length>8&&<label className="internal-owner-search"><Search size={16}/><input type="search" aria-label="搜索内部负责人" placeholder="搜索姓名、部门或职位" value={query} onChange={e=>setQuery(e.target.value)}/></label>}
  <div className="internal-person-options" role="radiogroup" aria-label="内部负责人" aria-required="true">{options.map(user=><label className="internal-person-option" key={user.id}><input type="radio" name={name} aria-label={`内部负责人：${user.name}`} checked={value===user.id} onChange={()=>onChange(user.id)}/><span className="internal-person-card"><Person user={user} data={data}/><Check size={16} className="choice-check" aria-hidden="true"/></span></label>)}</div>
  {!options.length&&<p className="muted">没有匹配的内部成员</p>}{value&&!users.some(u=>u.id===value)&&<div className="internal-person-card"><Person user={current} data={data}/><small>保留当前归属</small></div>}
 </section>;
}
export function CustomerOwnerDetail({ctx,r,module='customers'}){
 const entityLabel=module==='suppliers'?'供应商':'客户';
 const [editing,setEditing]=useState(false),[owner,setOwner]=useState(r.ownerId),[error,setError]=useState('');
 const user=ctx.data.users.find(u=>u.id===r.ownerId);
 const save=async()=>{setError('');try{const updated=await ctx.mutate(`/records/${module}/${r.id}`,'PUT',{ownerId:owner,version:r.version});await ctx.openDetail(module,updated);ctx.notify('内部负责人已更新');setEditing(false)}catch(e){setError(e.message)}};
 return <section className="customer-owner-detail" aria-label={`${entityLabel}的内部负责人`}>{editing?<><CustomerOwnerPicker data={ctx.data} module={module} value={owner} onChange={setOwner}/><p className="owner-transfer-note">{module==='customers'?'客户的联系人和跟进记录会同步归属新负责人，变更会记录审计。':'变更供应商的内部负责人，并保留审计记录。'}</p><div className="owner-detail-actions"><button type="button" className="btn small" onClick={()=>{setEditing(false);setOwner(r.ownerId)}}>取消</button><button type="button" className="btn primary small" disabled={ctx.busy||!owner||owner===r.ownerId} onClick={save}>保存负责人</button></div>{error&&<p className="form-error">{error}</p>}</>:<><div className="internal-owner-title"><div><h3>内部负责人</h3><p>负责此{entityLabel}的团队成员</p></div>{ctx.can(module,'edit')&&<button type="button" className="btn small" onClick={()=>setEditing(true)}>更换负责人</button>}</div><div className="internal-person-card current-owner"><Person user={user} data={ctx.data}/><span className="internal-member-label">内部成员</span></div></>}</section>;
}
