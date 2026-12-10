import {sensitive,schemas} from './schema.mjs';
import {customerModules,supplierModules,roleDefinitions,roleTier} from './access.mjs';
function legacyPolicy(store,user){
 const roles=user.roleIds.map(id=>store.get('roles',id)).filter(r=>r?.status==='启用');
 const admin=roles.some(r=>r.id==='admin');
 const descendants=(id)=>{const ids=new Set([id]);let changed=true;while(changed){changed=false;for(const d of store.all('departments'))if(ids.has(d.parentId)&&!ids.has(d.id)){ids.add(d.id);changed=true}}return ids};
 const departments=descendants(user.departmentId);
 const scopes=user.scopeOverride?[user.scopeOverride]:roles.map(r=>r.scope);
 const scopeOwn=id=>{const target=store.get('users',id);return scopes.some(s=>s==='all'||(s==='own'&&id===user.id)||(s==='department'&&target?.departmentId===user.departmentId)||(s==='descendants'&&departments.has(target?.departmentId))||(s==='custom'&&((user.customOwners||[]).includes(id)||(user.customDepartments||[]).includes(target?.departmentId))))};
 const can=(module,action)=>{if(module==='business'&&action==='approve')return false;if(!admin&&!roles.some(r=>r.permissions?.[module]?.includes(action)))return false;if(['create','edit','approve'].includes(action)&&['business','quotes','sales','purchases'].includes(module)&&hidden.has('amount'))return false;if(action==='create'&&schemas[module]?.fields.some(f=>f.required&&[...hidden].some(k=>sensitive[k].includes(f.key))))return false;return true};
 const hidden=new Set([...Object.keys(sensitive).filter(k=>roles.length&&roles.every(r=>(r.hidden||[]).includes(k))),...(user.hidden||[])]);
 const approvedOnly=roles.length>0&&roles.every(r=>r.approvedOnly);
 const owner=r=>r.customerId&&['LX','GJ'].some(p=>r.id.startsWith(p))?store.get('customers',r.customerId)?.ownerId:r.ownerId;
 const granted=(module,r)=>(user.recordGrants?.[module]||[]).includes(r.id)||(r.customerId&&['contacts','followups'].includes(module)&&(user.recordGrants?.customers||[]).includes(r.customerId));
 const visible=(module,r)=>!r.deletedAt&&can(module,'view')&&(scopeOwn(owner(r))||granted(module,r))&&(!approvedOnly||(module==='business'?['报价中','履约中','已完成'].includes(r.status):!!r.approvedBy&&r.status!=='已取消'&&r.status!=='已作废'));
 const mask=r=>{const copy=structuredClone(r);for(const k of hidden)for(const key of sensitive[k]||[])delete copy[key];if(hidden.size)delete copy.attachments;return copy};
 return {user,admin,roles,can,hidden,hiddenFor:()=>hidden,approvedOnly,departments,scopeOwn,visible,mask,manage:admin||roles.some(r=>r.manage),scopes};
}

export function policy(store,user){
 if(!Object.hasOwn(user,'customerAccess')||!user.supplierAccess)return legacyPolicy(store,user);
 const tier=roleTier(user),admin=tier==='admin',roles=roleDefinitions.filter(r=>r.id===tier);
 const teamIds=new Set([user.id,...store.all('users').filter(u=>u.managerId===user.id&&roleTier(u)==='employee').map(u=>u.id)]);
 const descendants=id=>{const ids=new Set([id]);let changed=true;while(changed){changed=false;for(const d of store.all('departments'))if(ids.has(d.parentId)&&!ids.has(d.id)){ids.add(d.id);changed=true}}return ids};
 const departments=descendants(user.departmentId),supplier=user.supplierAccess;
 const hidden=new Set((user.hidden||[]).filter(k=>Object.hasOwn(sensitive,k)));
 const hiddenFor=module=>new Set([...hidden,...(supplierModules.includes(module)?supplier.hidden||[]:[])]);
 const scopes=[user.scopeOverride||(admin?'all':tier==='supervisor'?'team':'own')];
 const scopeOwn=(id,module='customers')=>{
  if(!id)return false;
  if(admin)return true;
  const target=store.get('users',id);if(!target)return false;
  if(supplierModules.includes(module)){
   const departmentId=supplier.departmentId||user.departmentId,subdepartments=descendants(departmentId);
   return (supplier.scopes||[]).some(s=>s==='all'||s==='own'&&id===user.id||s==='department'&&target.departmentId===departmentId||s==='descendants'&&subdepartments.has(target.departmentId)||s==='custom'&&((supplier.customOwners||[]).includes(id)||(supplier.customDepartments||[]).includes(target.departmentId)));
  }
  if(id===user.id)return true;
  return scopes.includes('team')&&tier==='supervisor'&&teamIds.has(id)||scopes.includes('custom')&&(user.customOwners||[]).includes(id);
 };
 const can=(module,action)=>{
  if(module==='business'&&action==='approve')return false;
  const moduleHidden=hiddenFor(module);
  let permitted=admin;
  if(!admin&&supplierModules.includes(module))permitted=(supplier.permissions?.[module]||[]).includes(action);
  else if(!admin&&(customerModules.includes(module)||['quotes','sales'].includes(module))){
   const access=user.customerAccess||'none';
   permitted=access==='full'&&(roles[0].permissions[module]||roles[0].permissions.business).includes(action)||access==='read'&&action==='view';
  }
  if(!permitted)return false;
  if(['create','edit','approve'].includes(action)&&['business','quotes','sales','purchases'].includes(module)&&moduleHidden.has('amount'))return false;
  if(action==='create'&&schemas[module]?.fields.some(f=>f.required&&[...moduleHidden].some(k=>(sensitive[k]||[]).includes(f.key))))return false;
  return true;
 };
 const owner=(module,r)=>['contacts','followups'].includes(module)?store.get('customers',r.customerId)?.ownerId:r.ownerId;
 const granted=(module,r)=>(user.recordGrants?.[module]||[]).includes(r.id)||['contacts','followups'].includes(module)&&(user.recordGrants?.customers||[]).includes(r.customerId);
 const approvedOnlyFor=module=>supplierModules.includes(module)?supplier.approvedOnly:user.customerApprovedOnly;
 const visible=(module,r)=>!!r&&!r.deletedAt&&can(module,'view')&&(scopeOwn(owner(module,r),module)||granted(module,r))&&(!approvedOnlyFor(module)||(module==='business'?['报价中','履约中','已完成'].includes(r.status):!!r.approvedBy&&!['已取消','已作废'].includes(r.status)));
 const mask=(r,module)=>{
  const copy=structuredClone(r),moduleHidden=hiddenFor(typeof module==='string'?module:r.supplierId?'purchases':r.id?.startsWith('GYS')?'suppliers':'customers');
  for(const k of moduleHidden)for(const key of sensitive[k]||[])delete copy[key];
  if(moduleHidden.size)delete copy.attachments;
  if(moduleHidden.has('notes')){for(const key of ['statusChangeReason','cancelReason','approvalNote','quoteNote'])delete copy[key];for(const key of ['pendingApproval','lastApproval'])if(copy[key]){delete copy[key].note;delete copy[key].decisionNote;}}
  return copy;
 };
 const canManageUser=target=>!!target&&(admin||tier==='supervisor'&&target.id!==user.id&&target.managerId===user.id&&roleTier(target)==='employee');

 return {user,tier,admin,roles,teamIds,can,hidden,hiddenFor,approvedOnly:!!user.customerApprovedOnly,departments,scopeOwn,visible,mask,manage:admin||tier==='supervisor',scopes,canManageUser};
}
