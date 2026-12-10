import {randomBytes} from 'node:crypto';

export function installDepartmentRoutes(app,{store,error,audit,now,diff}){
 const rootId='D0';
 const view=record=>({...record,version:record.version||1});
 const admin=req=>{if(!req.p.admin)error(403,'仅管理员可管理组织架构')};
 const clean=(input,old)=>{
  const record={...old};
  for(const key of ['name','code','description','parentId','status'])if(input[key]!==undefined)record[key]=input[key];
  for(const [key,label,max] of [['name','组织名称',100],['code','组织编码',60],['description','组织说明',1000]]){
   if(key==='description'&&record[key]===undefined){record[key]='';continue}
   if(typeof record[key]!=='string'||record[key].trim().length>max||key!=='description'&&!record[key].trim())error(400,`${label}请填写${key==='description'?'0':'1'}至${max}个字符`);
   record[key]=record[key].trim();
  }
  if(store.all('departments').some(d=>d.id!==old.id&&d.code.toLowerCase()===record.code.toLowerCase()))error(409,'组织编码已存在');
  if(!['启用','禁用'].includes(record.status))error(400,'组织状态无效');
  if(old.id===rootId){
   if(record.parentId)error(400,'根组织不能设置上级');
   if(record.status!=='启用')error(400,'根组织需保持启用，可修改名称、编码与说明');
   record.parentId='';
  }else{
   const parent=store.get('departments',record.parentId);
   if(!parent||parent.status!=='启用')error(400,'请选择有效且启用的上级组织');
   const seen=new Set([old.id]);let current=parent;
   while(current){if(seen.has(current.id))error(400,'组织层级不能形成循环');seen.add(current.id);current=current.parentId?store.get('departments',current.parentId):null;}
   if(record.status==='禁用'&&(store.all('departments').some(d=>d.parentId===old.id&&d.status==='启用')||store.all('users').some(u=>u.departmentId===old.id&&u.status==='正常')))error(409,'该组织仍有启用的下级或正常员工，请先调整归属');
  }
  return record;
 };
 app.get('/api/admin/departments',(req,res)=>{admin(req);res.json(store.all('departments').map(view))});
 app.post('/api/admin/departments',(req,res)=>{
  admin(req);const r=clean(req.body,{id:'D'+randomBytes(5).toString('hex'),parentId:rootId,status:'启用',system:false,version:1,createdAt:now()});
  r.updatedAt=now();store.transaction(()=>{store.put('departments',r);audit(req,'departments','新增组织',r.name,diff(null,r))});res.json(r);
 });
 app.put('/api/admin/departments/:id',(req,res)=>{
  admin(req);const old=store.get('departments',req.params.id);if(!old)error(404,'组织不存在');
  if(req.body.version!==(old.version||1))error(409,'组织资料已被更新，请重新打开后修改');
  const r={...clean(req.body,old),version:(old.version||1)+1,updatedAt:now()};
  store.transaction(()=>{store.put('departments',r);audit(req,'departments',old.id===rootId?'修改根组织':'修改组织',r.name,diff(old,r))});res.json(r);
 });
}
