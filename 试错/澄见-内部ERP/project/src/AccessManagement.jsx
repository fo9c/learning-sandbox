import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowRight, Check, ChevronDown, Eye, KeyRound, Lock, Plus, RefreshCw, Search, Settings2, ShieldCheck, UserRound, Users, X} from 'lucide-react';
import Select from './Select.jsx';
import './AccessManagement.css';

const ROLE_ORDER = ['admin', 'supervisor', 'employee'];
const ROLE_INFO = {
  admin: {name: '管理员', subtitle: '全局管理', Icon: ShieldCheck, description: '管理所有客户数据、团队账号与权限，直接维护客户业务阶段。', scope: '全部客户数据', workflow: '直接推进业务，保留操作记录', account: '管理主管与员工账号'},
  supervisor: {name: '主管', subtitle: '团队协作与管理', Icon: Users, description: '维护自己及下属的客户资料，管理直属员工并推进授权业务。', scope: '自己及下属客户数据', workflow: '直接推进授权范围内业务', account: '创建与管理直属员工'},
  employee: {name: '员工', subtitle: '客户数据录入与维护', Icon: UserRound, description: '在授权范围内维护客户资料，直接推进具有修改权限的客户业务单。', scope: '自己及指定授权数据', workflow: '按修改权限推进业务阶段', account: '不管理其他账号'},
};
const ACCESS_LABELS = {full: '增删改查', read: '仅查看', none: '不可访问'};
const ACCESS_RANK = {none: 0, read: 1, full: 2};
const SCOPE_LABELS = {own: '自己负责', team: '自己及直属员工', all: '全部数据', custom: '自己负责 + 指定授权'};
const RECORD_MODULES = [['customers', '客户'], ['contacts', '联系人'], ['followups', '跟进记录'], ['business', '客户业务单']];
const HIDDEN_FIELDS = [['contact', '联系方式与地址', '电话、邮箱、微信、地址及对接人'], ['bank', '银行账户', '供应商银行账户信息'], ['amount', '金额与产品价格', '产品明细、折扣、税额和总价'], ['notes', '备注与沟通内容', '备注、跟进正文及评估说明']];

function tierOf(user) { return user?.roleTier || ROLE_ORDER.find(id => user?.roleIds?.includes(id)) || 'employee'; }
function idsOf(values) { return (values || []).map(value => typeof value === 'string' ? value : value.id); }
function roleName(role) { return ROLE_INFO[role]?.name || '员工'; }
function Title({title,description,children}) { return <div className="page-title"><div><div className="eyebrow">TEAM & ACCESS</div><h1>{title}</h1><p>{description}</p></div><div className="title-actions">{children}</div></div>; }
function RoleBadge({tier}) { return <span className={`access-role-badge ${tier}`}>{roleName(tier)}</span>; }
function Empty({children}) { return <div className="access-empty"><Users size={28} aria-hidden="true"/><p>{children}</p></div>; }
function LoginStatus({user}) {
  return <span className={`access-login-status ${user.hasPassword ? 'configured' : 'unconfigured'}`}><b>{user.hasPassword ? '已设置密码' : '待设置密码'}</b><small>{!user.hasPassword ? '设置后可登录' : user.mustChangePassword ? '首次登录需更换' : '可使用账号登录'}</small></span>;
}
function AccountPasswordDialog({user,ctx,onClose,onSaved}) {
  const [password,setPassword] = useState(''), [confirmation,setConfirmation] = useState(''), [error,setError] = useState(''), [saving,setSaving] = useState(false);
  const dialog = useRef(null), saveLock = useRef(false), closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement, overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.querySelector('input')?.focus();
    const handleKeys = event => {
      if (event.key === 'Escape' && !saveLock.current) {event.preventDefault(); closeRef.current();}
      if (event.key !== 'Tab') return;
      const focusable = [...dialog.current.querySelectorAll('button:not(:disabled),input:not(:disabled)')].filter(node => node.getClientRects().length);
      const first = focusable[0], last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) {event.preventDefault(); last?.focus();}
      else if (!event.shiftKey && document.activeElement === last) {event.preventDefault(); first?.focus();}
    };
    document.addEventListener('keydown',handleKeys);
    return () => {document.body.style.overflow = overflow; document.removeEventListener('keydown',handleKeys); previous?.focus?.();};
  }, []);
  const close = () => {if (!saveLock.current && !ctx.busy) {setPassword(''); setConfirmation(''); onClose();}};
  const save = async event => {
    event.preventDefault();
    if (saveLock.current || ctx.busy) return;
    if (!password.length) {setError('请输入新密码'); dialog.current.querySelector('[name="reset-password"]')?.focus(); return;}
    if (password !== confirmation) {setError('两次输入的密码不一致'); dialog.current.querySelector('[name="reset-password-confirm"]')?.focus(); return;}
    saveLock.current = true; setSaving(true); setError('');
    try {
      await ctx.mutate('/users/' + encodeURIComponent(user.id) + '/password','POST',{password});
      setPassword(''); setConfirmation('');
      ctx.notify(user.hasPassword ? '密码已重置，该员工下次登录需更换密码' : '初始密码已设置，该员工首次登录需更换密码');
      await onSaved();
    } catch (err) {setError(err.message || '密码保存失败，请重试');}
    finally {saveLock.current = false; setSaving(false);}
  };
  return <div className="overlay access-overlay" onMouseDown={event => {if (event.target === event.currentTarget) close();}}><section ref={dialog} className="modal access-modal access-password-modal" role="dialog" aria-modal="true" aria-labelledby="access-password-title"><header><div><span className="access-modal-eyebrow">ACCOUNT SECURITY</span><h2 id="access-password-title">{user.hasPassword ? '重置登录密码' : '设置初始密码'}</h2><p>{user.name} · @{user.username}</p></div><button type="button" className="icon-btn" aria-label="关闭密码设置" disabled={saving || ctx.busy} onClick={close}><X size={19} aria-hidden="true"/></button></header><form onSubmit={save} noValidate><div className="modal-body access-modal-body"><fieldset className="access-fieldset" disabled={saving || ctx.busy}><p className="access-password-notice"><Lock size={16} aria-hidden="true"/><span>保存后，此账号已登录的会话将退出。员工需使用新密码登录，并在首次登录时更换密码。</span></p><label className="field"><span>新密码<em> *</em></span><input type="password" name="reset-password" autoComplete="new-password" value={password} placeholder="请输入密码" onChange={event => {setPassword(event.target.value); setError('');}}/></label><label className="field"><span>确认新密码<em> *</em></span><input type="password" name="reset-password-confirm" autoComplete="new-password" value={confirmation} placeholder="再次输入新密码" onChange={event => {setConfirmation(event.target.value); setError('');}}/></label></fieldset>{error && <div className="access-error" role="alert">{error}</div>}</div><footer className="access-modal-footer"><button type="button" className="btn" disabled={saving || ctx.busy} onClick={close}>取消</button><button type="submit" className="btn primary" disabled={saving || ctx.busy}>{saving ? '正在保存…' : '保存密码'}</button></footer></form></section></div>;
}

export function RoleManagement({data}) {
  const definitions = Array.isArray(data.roleDefinitions) ? data.roleDefinitions : Object.values(data.roleDefinitions || {});
  return <div className="access-page">
    <Title title="角色管理" description="三级分工：员工维护客户，主管管理团队，管理员负责全局。"/>
    <div className="access-role-cards">{ROLE_ORDER.map((id,index) => {
      const role = ROLE_INFO[id], Icon = role.Icon, definition = definitions.find(item => item?.id === id);
      return <section className={`access-role-card ${id}`} key={id}><div className="access-role-card-top"><span className="access-role-icon"><Icon size={22} aria-hidden="true"/></span><span className="access-level">{['一级', '二级', '三级'][index]}</span></div><h2>{definition?.name || role.name}</h2><span className="access-role-subtitle">{role.subtitle}</span><p>{role.description}</p><ul><li><Eye size={15} aria-hidden="true"/>{role.scope}</li><li><ShieldCheck size={15} aria-hidden="true"/>{role.workflow}</li><li><Users size={15} aria-hidden="true"/>{role.account}</li></ul></section>;
    })}</div>
    <section className="panel access-matrix"><div className="panel-title"><div><h3>客户功能与权限</h3><p>角色决定职责，账号设置进一步限定数据范围与可见字段。</p></div><Lock size={18} aria-hidden="true"/></div><div className="table-scroll"><table><thead><tr><th>功能</th><th>管理员</th><th>主管</th><th>员工</th></tr></thead><tbody>
      {[
        ['客户 / 联系人 / 跟进记录', '增删改查', '授权范围内增删改查', '授权范围内增删改查'],
        ['客户业务单资料', '维护业务单', '授权范围内维护', '授权范围内维护'],
        ['客户业务单阶段变化', '直接推进并记录审计', '授权范围内直接推进', '有修改权限时直接推进'],
        ['旧客户审批历史', '查看保留历史', '查看授权业务历史', '查看授权业务历史'],
        ['账号与权限分配', '管理主管与员工', '管理直属员工', '无账号管理权限'],
        ['操作审计与备份', '全局管理', '无全局管理权限', '无全局管理权限'],
      ].map(row => <tr key={row[0]}>{row.map((cell,index) => <td key={index}>{cell}</td>)}</tr>)}
    </tbody></table></div><div className="access-matrix-note">客户资料维护与业务阶段推进无需上级审批。账号如被设为「仅查看」或「不可访问」，相应操作会同步收紧。</div></section>
    <section className="access-flow"><div><ShieldCheck size={18} aria-hidden="true"/><h3>客户业务单四阶段</h3></div><p><span>草稿</span><ArrowRight size={16} aria-hidden="true"/><span>报价中</span><ArrowRight size={16} aria-hidden="true"/><span>履约中</span><ArrowRight size={16} aria-hidden="true"/><span>已完成</span></p><small>确认成交后直接进入履约中。各阶段记录操作人和资料版本，旧审批历史继续保留。</small></section>
  </div>;
}

export function TeamAccess(ctx) {
  const {data, mutate, notify, busy} = ctx;
  const [team, setTeam] = useState(null), [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState(''), [roleFilter, setRoleFilter] = useState('');
  const [form, setForm] = useState(null), [error, setError] = useState(''), [saving, setSaving] = useState(false);
  const [passwordUser,setPasswordUser] = useState(null);
  const [recordQuery, setRecordQuery] = useState(''), [recordModule, setRecordModule] = useState('customers');
  const saveLock = useRef(false), dialog = useRef(null), opener = useRef(null);
  const currentTier = data.roleTier || tierOf(data.user), isAdmin = currentTier === 'admin';
  const inheritedHidden = isAdmin ? [] : (data.hidden || data.user.hidden || []);
  const accessCeiling = isAdmin ? 2 : (ACCESS_RANK[data.user.customerAccess || 'none'] ?? 0);
  const customerAccessOptions = team?.customerAccessOptions || Object.keys(ACCESS_RANK).filter(value => ACCESS_RANK[value] <= accessCeiling);
  const loadingRef = useRef(false);

  async function load(signal) {
    const response = await fetch('/api/team', {credentials: 'same-origin', signal});
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401) window.dispatchEvent(new Event('cj:auth-required'));
      if (result.code === 'PASSWORD_CHANGE_REQUIRED') window.dispatchEvent(new Event('cj:password-required'));
      throw new Error(result.error || '无法读取团队账号，请重试');
    }
    if (!Array.isArray(result.users)) throw new Error('团队账号数据格式异常，请重试');
    setTeam(result); setLoadError('');
    return result;
  }
  useEffect(() => {
    const controller = new AbortController();
    setTeam(null); setLoadError(''); setForm(null); setPasswordUser(null);
    load(controller.signal).catch(err => {if (err.name !== 'AbortError') setLoadError(err.message);});
    return () => controller.abort();
  }, [data.user.id]);

  useEffect(() => {
    if (!form) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.querySelector('input')?.focus();
    const handleKeys = event => {
      if (event.key === 'Escape' && !saveLock.current) { event.preventDefault(); setForm(null); }
      if (event.key !== 'Tab' || document.querySelector('.select-menu')) return;
      const focusable = [...dialog.current.querySelectorAll('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]')].filter(node => node.getClientRects().length && node.tabIndex >= 0);
      const first = focusable[0], last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) {event.preventDefault(); last?.focus();}
      else if (!event.shiftKey && document.activeElement === last) {event.preventDefault(); first?.focus();}
    };
    document.addEventListener('keydown', handleKeys);
    return () => {document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', handleKeys); opener.current?.focus();};
  }, [!!form]);

  const roleOptions = idsOf(team?.assignableRoles || (isAdmin ? ROLE_ORDER : ['employee'])).filter(id => ROLE_INFO[id]);
  const allUsers = useMemo(() => {
    const users = [...(data.users || []), data.user, ...(team?.users || []), ...(team?.managers || []).filter(item => typeof item === 'object')];
    return [...new Map(users.filter(Boolean).map(user => [user.id, user])).values()];
  }, [team, data.users, data.user]);
  const managers = (team?.managers || []).map(value => typeof value === 'string' ? allUsers.find(user => user.id === value) : value).filter(Boolean);
  const canEdit = user => user.id !== data.user.id && (isAdmin || (user.managerId === data.user.id && tierOf(user) === 'employee'));
  const rows = (team?.users || []).filter(user => (!roleFilter || tierOf(user) === roleFilter) && [user.name,user.username,user.position,allUsers.find(manager => manager.id === user.managerId)?.name].filter(Boolean).join(' ').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const selectedTier = form?.roleIds?.[0] || 'employee';
  const availableManagers = managers.filter(user => user.id !== form?.id && (!user.status || user.status === '正常') && (selectedTier === 'supervisor' ? tierOf(user) === 'admin' : ['supervisor','admin'].includes(tierOf(user))));
  const selectedCount = form ? RECORD_MODULES.reduce((count,[module]) => count + (form.recordGrants?.[module]?.length || 0), 0) : 0;
  const missingRecordIds = (form?.recordGrants?.[recordModule] || []).filter(id => !(data.records?.[recordModule] || []).some(record => record.id === id));
  const visibleRecords = (data.records?.[recordModule] || []).filter(record => [record.id, record.name, record.title, record.content, record.summary, (data.records?.customers || []).find(customer => customer.id === record.customerId)?.name].filter(Boolean).join(' ').toLocaleLowerCase().includes(recordQuery.trim().toLocaleLowerCase()));

  function set(key, value) { setForm(previous => ({...previous, [key]: value})); setError(''); }
  function edit(user, event) {
    opener.current = event.currentTarget;
    const id = user ? tierOf(user) : 'employee';
    const defaultScope = {admin: 'all', supervisor: 'team', employee: 'own'}[id];
    setForm(user ? {...structuredClone(user), roleIds: [id], managerId: user.managerId || '', customerAccess: id === 'admin' ? 'full' : user.customerAccess || 'none', scopeOverride: id === 'admin' ? 'all' : user.scopeOverride || defaultScope, hidden: [...new Set([...(user.hidden || []), ...inheritedHidden])], recordGrants: structuredClone(user.recordGrants || {})} : {
      name: '', username: '', phone: '', email: '', position: '', departmentId: data.user.departmentId || '', roleIds: [id], managerId: isAdmin ? '' : data.user.id,
      customerAccess: customerAccessOptions[0] || 'none', scopeOverride: defaultScope, customOwners: [], customDepartments: [], hidden: [...inheritedHidden], recordGrants: {}, status: '正常', password: '', confirmPassword: '',
    });
    setError(''); setRecordQuery(''); setRecordModule('customers');
  }
  function changeRole(id) {
    setForm(previous => ({...previous, roleIds: [id], managerId: id === 'admin' ? '' : !isAdmin ? data.user.id : '', scopeOverride: {admin: 'all', supervisor: 'team', employee: 'own'}[id], customerAccess: id === 'admin' ? 'full' : previous.customerAccess, customOwners: [], customDepartments: []}));
    setError('');
  }
  function close() { if (!saveLock.current && !busy) setForm(null); }
  async function save(event) {
    event.preventDefault();
    if (saveLock.current || busy) return;
    if (!form.name.trim()) {setError('请填写员工姓名'); dialog.current.querySelector('[name="name"]')?.focus(); return;}
    if (!form.username.trim()) {setError('请填写登录账号'); dialog.current.querySelector('[name="username"]')?.focus(); return;}
    if (!form.id && !form.password?.length) {setError('请输入初始密码'); dialog.current.querySelector('[name="initial-password"]')?.focus(); return;}
    if (!form.id && form.password !== form.confirmPassword) {setError('两次输入的初始密码不一致'); dialog.current.querySelector('[name="confirm-initial-password"]')?.focus(); return;}
    if (!form.departmentId) {setError('请选择所属部门'); dialog.current.querySelector('[role="combobox"][aria-label="所属部门"]')?.focus(); return;}
    if (selectedTier !== 'admin' && !form.managerId) {setError('请选择直属上级，用于确定团队管理归属'); dialog.current.querySelector('[role="combobox"][aria-label="直属上级"]')?.focus(); return;}
    saveLock.current = true; setSaving(true); setError('');
    const body = Object.fromEntries(['name','username','phone','email','position','departmentId','roleIds','managerId','customerAccess','scopeOverride','customOwners','customDepartments','hidden','recordGrants','status'].map(key => [key, form[key]]));
    for (const key of ['name','username','phone','email','position']) body[key] = (body[key] || '').trim();
    body.managerId = selectedTier === 'admin' ? '' : form.managerId;
    if (!form.id) body.password = form.password;
    body.customOwners = form.scopeOverride === 'custom' ? (form.customOwners || []) : [];
    body.customDepartments = form.scopeOverride === 'custom' ? (form.customDepartments || []) : [];
    body.hidden = [...new Set([...(form.hidden || []), ...inheritedHidden])];
    try {
      await mutate('/users' + (form.id ? '/' + encodeURIComponent(form.id) : ''), form.id ? 'PUT' : 'POST', body);
      setForm(null); notify('账号与客户权限已保存');
      await load().catch(err => setLoadError('账号已保存，但列表刷新失败：' + err.message));
    } catch (err) { setError(err.message || '保存失败，请重试'); }
    finally {saveLock.current = false; setSaving(false);}
  }
  async function refreshTeam() {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {await load();} catch (err) {setLoadError(err.message);} finally {loadingRef.current = false;}
  }

  return <div className="access-page">
    <Title title="员工与权限" description="按直属上级分配账号，明确团队管理归属和客户数据范围。"><button className="btn" onClick={refreshTeam} disabled={busy || saving}><RefreshCw size={15} aria-hidden="true"/>刷新</button><button className="btn primary" onClick={event => edit(null,event)} disabled={!team || !roleOptions.length || busy}><Plus size={16} aria-hidden="true"/>新增员工账号</button></Title>
    <div className="access-team-summary"><div><Users size={20} aria-hidden="true"/><span>可管理团队<strong>{team?.users.length ?? '—'}<small> 人</small></strong></span></div><div><ShieldCheck size={20} aria-hidden="true"/><span>当前角色<strong>{roleName(currentTier)}</strong></span></div><p>{isAdmin ? '分配主管与员工账号，管理全局客户权限。' : '管理直属员工；权限不能超出你自己的授权范围。'}<small>直属上级用于团队管理，客户业务阶段按修改权限直接推进。</small></p></div>
    {loadError && <div role="alert" className="access-error">{loadError}<button className="text-btn" onClick={refreshTeam}>重新加载</button></div>}
    <section className="panel access-team-list"><div className="filter-bar"><label className="search-field"><Search size={16} aria-hidden="true"/><input aria-label="搜索团队账号" placeholder="搜索姓名、账号、直属上级…" value={query} onChange={event => setQuery(event.target.value)}/></label><Select aria-label="筛选角色" value={roleFilter} onChange={event => setRoleFilter(event.target.value)}><option value="">全部角色</option>{ROLE_ORDER.map(id => <option key={id} value={id}>{roleName(id)}</option>)}</Select><span className="access-result-count">{rows.length} 个账号</span></div>
      {!team ? <Empty>{loadError ? '暂时无法显示账号列表' : '正在加载团队账号…'}</Empty> : <div className="table-scroll"><table><thead><tr><th>员工</th><th>角色</th><th>直属上级</th><th>客户权限</th><th>客户数据范围</th><th>登录配置</th><th>状态</th><th>操作</th></tr></thead><tbody>{rows.map(user => <tr key={user.id}><td><div className="owner-cell"><span className="avatar">{user.name?.slice(-2) || '—'}</span><div><b>{user.name}{user.id === data.user.id && <span className="access-self">本人</span>}</b><small className="block muted">@{user.username}{user.position ? ' · ' + user.position : ''}</small></div></div></td><td><RoleBadge tier={tierOf(user)}/></td><td>{allUsers.find(manager => manager.id === user.managerId)?.name || (tierOf(user) === 'admin' ? '—' : user.managerId || '未设置')}</td><td><span className={`access-permission ${user.customerAccess || 'full'}`}>{ACCESS_LABELS[tierOf(user) === 'admin' ? 'full' : user.customerAccess || 'none']}</span></td><td><span>{tierOf(user) === 'admin' ? '全部数据' : SCOPE_LABELS[user.scopeOverride] || SCOPE_LABELS[{supervisor:'team',employee:'own'}[tierOf(user)]]}</span>{RECORD_MODULES.some(([module]) => user.recordGrants?.[module]?.length > 0) && <small className="block muted">另有指定资料授权</small>}{user.hidden?.length > 0 && <small className="block muted">{user.hidden.length} 组字段受限</small>}</td><td><LoginStatus user={user}/></td><td><span className={`access-status ${user.status === '正常' ? 'active' : ''}`}><i/>{user.status}</span></td><td>{canEdit(user) ? <div className="access-user-actions"><button className="text-btn" disabled={busy || saving} onClick={event => edit(user,event)}><Settings2 size={14} aria-hidden="true"/>设置权限</button><button className="text-btn" disabled={busy || saving} onClick={() => setPasswordUser(user)}><KeyRound size={14} aria-hidden="true"/>{user.hasPassword ? "重置密码" : "设置密码"}</button></div> : <span className="muted">—</span>}</td></tr>)}</tbody></table>{!rows.length && <Empty>没有符合条件的账号</Empty>}</div>}
    </section>

    {passwordUser && <AccountPasswordDialog user={passwordUser} ctx={ctx} onClose={() => setPasswordUser(null)} onSaved={async () => {setPasswordUser(null); await load().catch(err => setLoadError('密码已保存，但列表刷新失败：' + err.message));}}/>}
    {form && <div className="overlay access-overlay" onMouseDown={event => {if (event.target === event.currentTarget) close();}}><section ref={dialog} className="modal wide access-modal" role="dialog" aria-modal="true" aria-labelledby="access-dialog-title"><header><div><span className="access-modal-eyebrow">TEAM ACCOUNT</span><h2 id="access-dialog-title">{form.id ? '员工资料与权限' : '新增员工账号'}</h2><p>设置一个角色和直属上级，再确定可以操作哪些客户资料。</p></div><button className="icon-btn" type="button" aria-label="关闭账号设置" onClick={close} disabled={saving || busy}><X size={19} aria-hidden="true"/></button></header><form onSubmit={save} noValidate><div className="modal-body access-modal-body"><fieldset disabled={saving || busy} className="access-fieldset">
      <section className="access-form-section"><div className="access-section-heading"><h3>基本信息</h3><span>姓名、登录账号与部门必填</span></div><div className="form-grid">{[['name','员工姓名','请输入姓名'],['username','登录账号','请输入唯一账号'],['phone','手机号码','选填'],['email','工作邮箱','选填'],['position','职位','选填']].map(([key,label,placeholder]) => <label className="field" key={key}><span>{label}{['name','username'].includes(key) && <em> *</em>}</span><input name={key} value={form[key] || ''} placeholder={placeholder} autoComplete="off" disabled={key === 'username' && !!form.id} onChange={event => set(key,event.target.value)}/></label>)}<label className="field"><span>所属部门<em> *</em></span><Select aria-label="所属部门" value={form.departmentId || ''} onChange={event => set('departmentId',event.target.value)}><option value="">请选择所属部门</option>{(data.departments || []).map(department => <option key={department.id} value={department.id}>{department.name}</option>)}</Select></label></div></section>
      <section className="access-form-section"><div className="access-section-heading"><h3>登录设置</h3><span>{form.id ? '登录密码仅支持重新设置' : '为员工设置独立的初始密码'}</span></div>{form.id ? <div className="access-login-configuration"><KeyRound size={18} aria-hidden="true"/><LoginStatus user={form}/></div> : <><div className="form-grid"><label className="field"><span>初始密码<em> *</em></span><input type="password" name="initial-password" autoComplete="new-password" value={form.password || ''} placeholder="请输入密码" onChange={event => set('password',event.target.value)}/></label><label className="field"><span>确认初始密码<em> *</em></span><input type="password" name="confirm-initial-password" autoComplete="new-password" value={form.confirmPassword || ''} placeholder="再次输入初始密码" onChange={event => set('confirmPassword',event.target.value)}/></label></div><p className="access-help">账号由管理员或直属主管分配，员工首次登录后需更换初始密码。</p></>}</section>
      <section className="access-form-section"><div className="access-section-heading"><h3>角色与直属上级</h3><span>每个账号对应一个角色</span></div><div className="access-role-choices" role="group" aria-label="账号角色">{roleOptions.map(id => {const role = ROLE_INFO[id], Icon = role.Icon; return <button type="button" key={id} className={selectedTier === id ? 'selected' : ''} aria-pressed={selectedTier === id} onClick={() => changeRole(id)}><Icon size={19} aria-hidden="true"/><span><b>{role.name}</b><small>{role.subtitle}</small></span>{selectedTier === id && <Check size={17} aria-hidden="true"/>}</button>;})}</div><div className="form-grid access-manager-row"><label className="field"><span>直属上级{selectedTier !== 'admin' && <em> *</em>}</span>{selectedTier === 'admin' ? <div className="access-fixed-value"><ShieldCheck size={16} aria-hidden="true"/>管理员无需指定上级</div> : !isAdmin ? <div className="access-fixed-value"><Users size={16} aria-hidden="true"/>{data.user.name}<span>当前主管</span></div> : <Select aria-label="直属上级" value={form.managerId || ''} onChange={event => set('managerId',event.target.value)}><option value="">请选择直属上级</option>{availableManagers.map(manager => <option key={manager.id} value={manager.id}>{manager.name} · {roleName(tierOf(manager))}</option>)}</Select>}</label><label className="field">账号状态<Select aria-label="账号状态" value={form.status} onChange={event => set('status',event.target.value)}>{['正常','禁用','已离职'].map(status => <option key={status} value={status}>{status}</option>)}</Select></label></div><p className="access-help">{selectedTier === 'admin' ? '管理员直接处理阶段变更，所有操作保留审计记录。' : '直属上级用于团队管理；有客户业务单修改权限时，可直接推进阶段。'}</p></section>
      <section className="access-form-section"><div className="access-section-heading"><h3>客户数据范围</h3><span>客户、联系人、跟进与客户业务单</span></div><div className="access-permission-choices" role="group" aria-label="客户操作权限">{(selectedTier === 'admin' ? ['full'] : ['full','read','none'].filter(value => customerAccessOptions.includes(value) || form.customerAccess === value)).map(value => <button type="button" key={value} disabled={!customerAccessOptions.includes(value)} aria-pressed={form.customerAccess === value} className={form.customerAccess === value ? 'selected' : ''} onClick={() => set('customerAccess',value)}>{form.customerAccess === value && <Check size={14} aria-hidden="true"/>}<b>{ACCESS_LABELS[value]}</b><small>{{full:'维护授权客户资料',read:'可检索和查看',none:'不显示客户业务'}[value]}</small></button>)}</div>
        {form.customerAccess !== 'none' && <><label className="field access-scope-field">可以访问的数据<Select aria-label="客户数据范围" value={form.scopeOverride} onChange={event => {set('scopeOverride',event.target.value);}}>{(selectedTier === 'admin' ? ['all'] : selectedTier === 'supervisor' ? ['team','own','custom'] : ['own','custom']).map(scope => <option key={scope} value={scope}>{SCOPE_LABELS[scope]}</option>)}</Select></label>
        {form.scopeOverride !== 'all' && <details className="access-record-details" open={form.scopeOverride === 'custom' ? true : undefined}><summary><span><Eye size={16} aria-hidden="true"/>{form.scopeOverride === 'custom' ? '指定可访问资料' : '额外授权指定资料'}<b>{selectedCount} 条</b></span><ChevronDown size={16} aria-hidden="true"/></summary><div className="access-record-content"><p className="access-help">指定授权在本人数据之外额外开放。选择客户会同步开放其联系人与跟进记录；客户业务单需单独选择。</p>{form.scopeOverride === 'custom' && form.customOwners?.length > 0 && <div className="access-legacy-grants"><p>保留的按人员授权（含其后续新增资料）</p>{form.customOwners.map(id => <label key={id}><input type="checkbox" checked onChange={() => set('customOwners',form.customOwners.filter(value => value !== id))}/>{allUsers.find(user => user.id === id)?.name || id}</label>)}</div>}<div className="access-record-tabs" role="group" aria-label="选择授权资料类型">{RECORD_MODULES.map(([module,label]) => <button type="button" key={module} className={recordModule === module ? 'active' : ''} aria-pressed={recordModule === module} onClick={() => {setRecordModule(module); setRecordQuery('');}}>{label}<span>{form.recordGrants?.[module]?.length || 0}</span></button>)}</div><label className="access-record-search"><Search size={15} aria-hidden="true"/><input aria-label="搜索可授权资料" placeholder="搜索名称、编号或关联客户…" value={recordQuery} onChange={event => setRecordQuery(event.target.value)}/></label><div className="access-record-options">{visibleRecords.map(record => {const parentName = (data.records?.customers || []).find(customer => customer.id === record.customerId)?.name; return <label key={record.id}><input type="checkbox" checked={(form.recordGrants?.[recordModule] || []).includes(record.id)} onChange={event => set('recordGrants',{...(form.recordGrants || {}), [recordModule]: event.target.checked ? [...new Set([...(form.recordGrants?.[recordModule] || []), record.id])] : (form.recordGrants?.[recordModule] || []).filter(id => id !== record.id)})}/><span><b>{record.name || record.title || record.summary || (recordModule === 'followups' ? record.content?.slice(0,35) : null) || record.id}</b><small>{record.id}{parentName ? ' · ' + parentName : ''}</small></span></label>;})}{missingRecordIds.map(id => <label key={id}><input type="checkbox" checked onChange={() => set('recordGrants',{...form.recordGrants,[recordModule]: form.recordGrants[recordModule].filter(value => value !== id)})}/><span><b>{id}</b><small>已有授权，资料目前不可见；可取消授权</small></span></label>)}{!visibleRecords.length && !missingRecordIds.length && <p className="access-record-empty">没有可选的资料</p>}</div></div></details>}</>}
      </section>
      <details className="access-field-details"><summary><span><Lock size={16} aria-hidden="true"/>可见字段<span className="access-summary-note">{form.hidden.length ? `${form.hidden.length} 组受限` : '无额外隐藏'}</span></span><ChevronDown size={16} aria-hidden="true"/></summary><p className="access-help">勾选需要隐藏的字段组。相关字段不会通过接口返回，附件访问同时受限。</p><div className="access-hidden-options">{HIDDEN_FIELDS.map(([id,label,description]) => <label key={id}><input type="checkbox" checked={form.hidden.includes(id)} disabled={inheritedHidden.includes(id)} onChange={event => set('hidden',event.target.checked ? [...new Set([...form.hidden,id])] : form.hidden.filter(value => value !== id))}/><span><b>隐藏{label}</b><small>{description}{inheritedHidden.includes(id) ? ' · 受上级权限限制' : ''}</small></span></label>)}</div></details>
      <div className="access-form-note"><Lock size={14} aria-hidden="true"/><p>供应商与采购权限保留原设置，本页仅调整客户业务权限。<br/>账号由管理员或直属主管分配，使用初始密码登录后需更换密码。</p></div>
    </fieldset>{error && <div className="access-error" role="alert">{error}</div>}</div><footer className="access-modal-footer"><span><ShieldCheck size={14} aria-hidden="true"/>权限由服务端校验</span><button type="button" className="btn" disabled={saving || busy} onClick={close}>取消</button><button type="submit" className="btn primary" disabled={saving || busy}>{saving ? '正在保存…' : '保存账号与权限'}</button></footer></form></section></div>}
  </div>;
}
