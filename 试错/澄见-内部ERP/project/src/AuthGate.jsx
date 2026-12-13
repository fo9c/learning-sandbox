import React,{useEffect,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,CheckCircle2,Eye,EyeOff,KeyRound,Layers3,LoaderCircle,LockKeyhole,LogOut,ShieldCheck,UserRound} from 'lucide-react';
import './AuthGate.css';

async function authRequest(path,body){
 const res=await fetch('/api/auth/'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 const data=await res.json().catch(()=>({}));if(!res.ok){const error=Error(data.error||'暂时无法连接，请稍后重试');error.status=res.status;error.code=data.code;throw error}return data;
}
function Brand(){return <div className="login-brand"><span><Layers3 size={23}/></span><div><strong>澄见</strong><small>CHENGJIAN</small></div></div>}
function PasswordInput({label,value,onChange,autoComplete='current-password',placeholder='请输入密码'}){
 const [visible,setVisible]=useState(false);
 return <label className="login-field"><span>{label}</span><div><KeyRound size={16}/><input required autoComplete={autoComplete} type={visible?'text':'password'} value={value} placeholder={placeholder} onChange={e=>onChange(e.target.value)}/><button className="login-password-toggle" type="button" aria-label={(visible?'隐藏':'显示')+label} onClick={()=>setVisible(!visible)}>{visible?<EyeOff size={16}/>:<Eye size={16}/>}</button></div></label>
}
export function AuthGate({children}){
 const [status,setStatus]=useState(null),[user,setUser]=useState(null),[loading,setLoading]=useState(true),[mode,setMode]=useState('login');
 const [username,setUsername]=useState(''),[password,setPassword]=useState(''),[newPassword,setNewPassword]=useState(''),[confirmPassword,setConfirmPassword]=useState(''),[remember,setRemember]=useState(false);
 const [message,setMessage]=useState(''),[success,setSuccess]=useState(false),[busy,setBusy]=useState(false),[help,setHelp]=useState(false);const locked=useRef(false);
 const clearPasswords=()=>{setPassword('');setNewPassword('');setConfirmPassword('')};
 const initialize=async()=>{
  setLoading(true);setMessage('');
  try{const config=await authRequest('status');setStatus(config);
   if(config.needsSetup){setUser(null);setMode('setup');setUsername(config.adminUsername||'admin')}
   else{try{const result=await authRequest('me');setUser(result.user);setMode(result.mustChangePassword?'password':'workspace')}catch(e){if(e.status!==401)throw e;setUser(null);setMode('login')}}
  }catch(e){setMessage(e.message)}finally{setLoading(false)}
 };
 useEffect(()=>{initialize();const expired=()=>{setUser(null);setMode('login');clearPasswords();setSuccess(false);setMessage('登录状态已失效，请重新登录。')};const requirePassword=()=>{setUser(current=>current?{...current,mustChangePassword:true}:current);setMode('password');clearPasswords();setMessage('请先修改初始密码后继续。');setSuccess(false)};window.addEventListener('cj:auth-required',expired);window.addEventListener('cj:password-required',requirePassword);return()=>{window.removeEventListener('cj:auth-required',expired);window.removeEventListener('cj:password-required',requirePassword)}},[]);
 const loggedOut=()=>{setUser(null);setMode('login');clearPasswords();setMessage('');setSuccess(false);setHelp(false)};
 const logout=async()=>{if(locked.current)return;locked.current=true;setBusy(true);try{await authRequest('logout',{});loggedOut()}catch(e){if(e.status===401)loggedOut();else{setMessage(e.message);setMode('logout-error');clearPasswords()}}finally{locked.current=false;setBusy(false)}};
 const submit=async e=>{
  e.preventDefault();if(locked.current)return;setMessage('');setSuccess(false);
  if(mode!=='login'&&newPassword!==confirmPassword){setMessage('两次输入的密码不一致。');return}
  if(mode!=='login'&&!newPassword.length){setMessage('请输入密码。');return}
  locked.current=true;setBusy(true);
  try{
   let result;
   if(mode==='setup'){result=await authRequest('setup',{username:username.trim(),password:newPassword});setStatus(s=>({...s,needsSetup:false,initialized:true}))}
   else if(mode==='password')result=await authRequest('change-password',{currentPassword:password,password:newPassword});
   else result=await authRequest('login',{username:username.trim(),password,remember});
   if(mode==='login'||mode==='setup'||mode==='password'&&user?.mustChangePassword)window.location.hash='dashboard';
   setUser(result.user);clearPasswords();setMode(result.mustChangePassword?'password':'workspace');setHelp(false);
  }catch(e){setMessage(e.message)}finally{locked.current=false;setBusy(false)}
 };
 const changePassword=()=>{setMode('password');clearPasswords();setMessage('');setSuccess(false)};
 if(!loading&&user&&mode==='workspace')return children({user,logout,changePassword});
 const setup=mode==='setup',changing=mode==='password',forced=!!user?.mustChangePassword;
 return <div className="login-screen"><div className="login-ambient one"/><div className="login-ambient two"/>
  <section className="login-shell"><aside className="login-intro"><Brand/><div className="login-intro-copy"><span>TEAM RELATIONSHIP WORKSPACE</span><h2>让每一份业务，<br/>都有清晰的归属。</h2><p>客户与供应商资料集中管理，<br/>团队协作、权限与流程，井然有序。</p><div className="login-intro-roles"><span>员工录入</span><i/><span>主管审批</span><i/><span>管理员统筹</span></div></div><footer><ShieldCheck size={16}/><span>账号独立访问 · 关键操作留痕</span></footer></aside>
  <div className="login-panel"><div className="login-mobile-brand"><Brand/></div>
   {loading?<div className="login-loading"><LoaderCircle size={25}/><p>正在确认登录状态…</p></div>:!status?<div className="login-loading"><h1>暂时无法连接</h1><p role="alert">{message}</p><button className="login-submit" onClick={initialize}>重新连接</button></div>:mode==='logout-error'?<div className="login-loading"><h1>暂时无法退出</h1><p role="alert">{message}</p><button className="login-submit" disabled={busy} onClick={logout}>{busy?'正在退出…':'重试退出登录'}</button><button className="login-return" disabled={busy} onClick={()=>{setMessage('');setMode(user?.mustChangePassword?'password':'workspace')}}><ArrowLeft size={14}/>返回{user?.mustChangePassword?'密码设置':'工作台'}</button></div>:<form onSubmit={submit}>
    <header className="login-heading"><span>{setup||changing?<LockKeyhole size={21}/>:<UserRound size={21}/>}</span><small>{status.organizationName||'团队工作空间'}</small><h1>{setup?'设置管理员账号':changing?'设置你的新密码':'欢迎回来'}</h1><p>{setup?'为现有管理员设置登录密码，完成后即可进入工作台。':changing?forced?'首次登录请更换初始密码，再开始使用工作台。':'修改当前账号的密码，其他已登录会话将退出。':'使用分配给你的账号，进入团队工作台。'}</p></header>
    {!changing&&<label className="login-field"><span>{setup?'管理员账号':'登录账号'}</span><div><UserRound size={16}/><input required autoFocus autoComplete="username" maxLength={100} readOnly={setup&&!!status.adminUsername} value={username} placeholder="请输入登录账号" onChange={e=>setUsername(e.target.value)}/></div></label>}
    {!setup&&<PasswordInput label={changing?'当前密码':'登录密码'} value={password} onChange={setPassword} placeholder={forced?'请输入初始密码':'请输入密码'}/>}
    {(setup||changing)&&<><PasswordInput label="新密码" value={newPassword} onChange={setNewPassword} autoComplete="new-password" placeholder="请输入新密码"/><PasswordInput label="确认新密码" value={confirmPassword} onChange={setConfirmPassword} autoComplete="new-password" placeholder="再次输入新密码"/></>}
    {!setup&&!changing&&<div className="login-options"><label><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/>保持登录</label><button type="button" onClick={()=>setHelp(!help)}>忘记密码？</button></div>}
    {help&&<p className="login-help">请联系直属主管或管理员，在“员工与权限”中重置你的密码。重置后首次登录需要再次修改。</p>}
    {message&&<p className={'login-message '+(success?'success':'error')} role="alert">{message}</p>}
    <button className="login-submit" disabled={busy} type="submit">{busy?<><LoaderCircle size={17}/>正在处理…</>:<>{setup?'设置密码并进入':changing?'保存新密码':'登录工作台'}<ArrowRight size={17}/></>}</button>
    {changing?<div className="login-bottom-actions">{!forced&&<button type="button" disabled={busy} onClick={()=>{setMode('workspace');clearPasswords()}}><ArrowLeft size={14}/>返回工作台</button>}<button type="button" disabled={busy} onClick={logout}><LogOut size={14}/>退出登录</button></div>:<div className="login-account-hint"><ShieldCheck size={14}/><p>{setup?'员工及主管账号由管理员创建和分配。':'员工、主管和管理员共用此入口，权限由账号决定。'}</p></div>}
   </form>}
  </div></section><p className="login-copyright">澄见 · 客户与供应商工作台</p>
 </div>
}
