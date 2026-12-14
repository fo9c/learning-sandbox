import React, {useEffect, useId, useMemo, useRef, useState} from 'react';
import {AlertCircle, ArrowLeft, ArrowRight, CalendarClock, Clock3, Download, FileText, History, Info, Lock, Paperclip, Pencil, RefreshCw, ScanSearch, Trash2, Upload, UserRound} from 'lucide-react';
import {buildBusinessTimelineLayout} from './businessTimelineLayout.mjs';
import './BusinessTimeline.css';

const toTime = value => value ? Date.parse(value) : NaN;
const timeFormat = new Intl.DateTimeFormat('zh-CN', {timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false});
const dateFormat = new Intl.DateTimeFormat('zh-CN', {timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit'});
const boundaryClockFormat = new Intl.DateTimeFormat('zh-CN', {timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false});
const preciseBoundaryClockFormat = new Intl.DateTimeFormat('zh-CN', {timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3, hour12: false});
const preciseTimeFormat = new Intl.DateTimeFormat('zh-CN', {timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3, hour12: false});
const fullDateFormat = new Intl.DateTimeFormat('zh-CN', {timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'});
const formatTime = value => Number.isFinite(toTime(value)) ? timeFormat.format(new Date(value)) : '暂无记录';
const formatPreciseTime = value => Number.isFinite(toTime(value)) ? preciseTimeFormat.format(new Date(value)) : '暂无记录';
const formatDate = value => Number.isFinite(toTime(value)) ? fullDateFormat.format(new Date(value)) : String(value);
const formatDuration = value => {
  if (value === null || value === undefined || !Number.isFinite(Number(value)) || Number(value) < 0) return '无法确认';
  if (Number(value) === 0) return '0 秒';
  const seconds = Math.floor(Number(value) / 1000);
  if (seconds < 1) return `${Number(value)} 毫秒`;
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分 ${seconds % 60} 秒`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时 ${minutes % 60} 分`;
  const days = Math.floor(hours / 24);
  return `${days} 天 ${hours % 24} 小时`;
};
const hasValue = value => value !== undefined && value !== null && value !== '';
const eventKey = (event, index) => event.id || `${event.at}-${event.action}-${index}`;

async function fetchTimeline(id, signal) {
  const response = await fetch(`/api/records/business/${encodeURIComponent(id)}/timeline`, {signal});
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event('cj:auth-required'));
    if (result.code === 'PASSWORD_CHANGE_REQUIRED') window.dispatchEvent(new Event('cj:password-required'));
    throw new Error(result.error || '流程记录暂时无法读取，请重试。');
  }
  return result;
}

function TimelineEmpty({error, onRetry}) {
  return <div className={`business-timeline-state${error ? ' is-error' : ''}`} role={error ? 'alert' : 'status'}>
    {error ? <AlertCircle size={24} aria-hidden="true"/> : <History size={24} aria-hidden="true"/>}
    <strong>{error ? '流程记录读取失败' : '还没有可展示的流程记录'}</strong>
    <p>{error || '保存业务单后，创建时间、后续阶段变化和资料版本会在这里显示。'}</p>
    {error && <button type="button" className="btn" onClick={onRetry}><RefreshCw size={14} aria-hidden="true"/>重新读取</button>}
  </div>;
}

function Snapshot({ctx, event, currentRecord, record, canUpload}) {
  const snapshot = currentRecord || event?.snapshot;
  const data = ctx?.data || {};
  const fields = data.schemas?.business?.fields || [];
  const extraLabels = {status: '当时阶段', dealDate: '成交日期', dueDate: '要求交货日期', version: '资料版本', createdAt: '创建时间', updatedAt: '更新时间', createdBy: '创建人', updatedBy: '修改人', approvedBy: '历史审批人', approvedAt: '历史审批时间', approvalNote: '历史审批意见', approverId: '历史指定审批人', quotedBy: '报价操作人', quotedAt: '开始报价时间', quoteNote: '报价说明', completedAt: '完成日期', cancelReason: '取消原因', statusChangeReason: '阶段变更原因'};
  const labels = Object.fromEntries(fields.map(field => [field.key, field.label]));
  const hiddenKeys = new Set(['items', 'attachments', 'legacySources', 'pendingApproval', 'lastApproval', 'terminalFromStatus', 'id', 'version', 'status', 'createdAt', 'updatedAt', 'discount', 'taxRate']);
  const hiddenGroups = data.hiddenByModule?.business || data.hidden || [];
  const deniedFields = new Set(hiddenGroups.flatMap(group => ({contact: ['phone', 'email', 'wechat', 'officePhone', 'contactName', 'address', 'contactId'], amount: ['items', 'subtotal', 'discount', 'net', 'tax', 'total', 'taxRate'], notes: ['notes', 'content', 'feedback', 'nextTask', 'qualityNotes', 'deliveryNotes', 'commercialNotes', 'serviceNotes', 'quoteNote', 'approvalNote', 'cancelReason', 'statusChangeReason']})[group] || []));
  const restrictedAttachments = hiddenGroups.length > 0;
  const currentAttachmentKeys = new Set((record?.attachments || []).map(attachment => attachment.key));
  const moneyFormat = new Intl.NumberFormat('zh-CN', {style: 'currency', currency: 'CNY'});
  const uploadAttachment = async change => {
    const file = change.target.files?.[0];
    change.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {ctx.notify('单文件不能超过 5 MB', true); return;}
    try {
      const content = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(new Error('文件读取失败，请重新选择。'));
        reader.readAsDataURL(file);
      });
      await ctx.mutate('/upload', 'POST', {module: 'business', id: record.id, version: record.version, name: file.name, content});
      ctx.notify('附件已保存');
    } catch (cause) {
      if (!cause?.message) ctx.notify('附件未保存，请重试。', true);
      else if (cause.message === '文件读取失败，请重新选择。') ctx.notify(cause.message, true);
    }
  };
  const resolve = (key, value) => {
    if (key === 'customerId') return data.records?.customers?.find(row => row.id === value)?.name || value;
    if (key === 'contactId') return data.records?.contacts?.find(row => row.id === value)?.name || value;
    if (['ownerId', 'createdBy', 'updatedBy', 'approvedBy', 'approverId', 'quotedBy'].includes(key)) return data.users?.find(user => user.id === value)?.name || value;
    if (typeof value === 'boolean') return value ? '是' : '否';
    if (Array.isArray(value)) return value.join('、');
    if (typeof value === 'object') return Object.values(value).filter(hasValue).join('、');
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) return formatTime(value);
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return formatDate(value);
    return String(value);
  };
  if (!event && !currentRecord) return <div className="business-timeline-snapshot-empty"><FileText size={22} aria-hidden="true"/><p>选择一条操作，查看对应的资料版本。</p></div>;
  if (!snapshot) return <div className="business-timeline-snapshot-empty"><FileText size={22} aria-hidden="true"/><p>该操作的资料版本未保留。</p><small>操作时间、人员及说明已保留。</small></div>;
  const schemaEntries = [...fields, ...['dealDate', 'dueDate', 'completedAt'].filter(key => !labels[key]).map(key => ({key}))].filter(field => !hiddenKeys.has(field.key) && !deniedFields.has(field.key)).map(field => [field.key, snapshot[field.key]]);
  const entryKeys = new Set(schemaEntries.map(([key]) => key));
  const entries = [...schemaEntries, ...Object.entries(snapshot).filter(([key, value]) => hasValue(value) && !hiddenKeys.has(key) && !deniedFields.has(key) && !entryKeys.has(key) && !labels[key] && extraLabels[key])];
  return <div className="business-timeline-snapshot">
    <div className="business-timeline-snapshot-heading"><h4><FileText size={15} aria-hidden="true"/>{currentRecord ? '当前资料' : '当时资料'}</h4><div>{hasValue(snapshot.version) && <b>v{snapshot.version}</b>}{!currentRecord && snapshot.status && <span>{snapshot.status}</span>}</div></div>
    <p className="business-timeline-snapshot-note">{currentRecord ? '显示业务单最新保存的内容。' : event.inferred ? '此版本来自已保留的历史资料，仅显示可确认的内容。' : '显示这次操作后保存的内容，历史版本仅供查看。'}</p>
    <h5 className="business-timeline-data-heading">基本信息</h5>
    <dl className="business-timeline-snapshot-fields">{entries.map(([key, value]) => <div key={key} className={['notes', 'address', 'deliveryAddress', 'approvalNote', 'quoteNote', 'cancelReason', 'statusChangeReason'].includes(key) ? 'is-wide' : ''}><dt>{labels[key] || extraLabels[key]}</dt><dd className={!hasValue(value) ? 'is-empty' : undefined}>{hasValue(value) ? resolve(key, value) : !currentRecord && !Object.hasOwn(snapshot, key) ? '当时未记录' : '未填写'}</dd></div>)}</dl>
    <div className="business-timeline-snapshot-items"><h5 className="business-timeline-data-heading">产品明细 {!deniedFields.has('items') && <span>{snapshot.items?.length || 0} 项</span>}</h5>{deniedFields.has('items') ? <p className="business-timeline-inline-empty"><Lock size={14} aria-hidden="true"/>产品明细与金额已按当前账号权限隐藏。</p> : snapshot.items?.length ? <div className="business-timeline-items-scroll" tabIndex={0} role="region" aria-label="该资料版本的产品明细，可横向滚动"><table><thead><tr><th scope="col">产品</th><th scope="col">数量</th><th scope="col">未税单价</th><th scope="col">小计</th></tr></thead><tbody>{snapshot.items.map((item, index) => <tr key={`${item.code || 'item'}-${index}`}><td><b>{item.name || '未填写名称'}</b>{item.code && <small translate="no">{item.code}</small>}</td><td>{item.quantity} {item.unit}</td><td>{hasValue(item.price) ? moneyFormat.format(item.price) : '已隐藏'}</td><td>{hasValue(item.price) && hasValue(item.quantity) && Number.isFinite(Number(item.price)) && Number.isFinite(Number(item.quantity)) ? moneyFormat.format(Number(item.price) * Number(item.quantity)) : '已隐藏'}</td></tr>)}</tbody></table></div> : <p className="business-timeline-inline-empty">未填写产品明细。</p>}
      {hasValue(snapshot.total) && <dl className="business-timeline-amounts">{[['subtotal', '产品总金额'], ['discount', '折扣金额'], ['net', '折后金额'], ['taxRate', '税率'], ['tax', '税额'], ['total', '含税总金额']].filter(([key]) => hasValue(snapshot[key])).map(([key, label]) => <div key={key} className={key === 'total' ? 'is-total' : ''}><dt>{label}</dt><dd>{key === 'taxRate' ? `${snapshot[key]}%` : moneyFormat.format(snapshot[key])}</dd></div>)}</dl>}
    </div>
    <section className="business-timeline-snapshot-attachments" aria-label={currentRecord ? '当前附件' : '当时附件'}><div className="business-timeline-attachment-heading"><h5 className="business-timeline-data-heading">附件 {!restrictedAttachments && <span>{snapshot.attachments?.length || 0} 个</span>}</h5>{currentRecord && canUpload && !restrictedAttachments && <label className={`btn small business-timeline-upload${ctx.busy ? ' is-disabled' : ''}`}><Upload size={14} aria-hidden="true"/>上传附件<input type="file" name="businessAttachment" aria-label="上传业务单附件，单个文件不超过 5 MB" disabled={ctx.busy} onChange={uploadAttachment}/></label>}</div>
      {restrictedAttachments ? <p className="business-timeline-inline-empty"><Lock size={14} aria-hidden="true"/>当前账号的字段权限限制了附件访问。</p> : snapshot.attachments?.length ? <ul className="business-timeline-attachment-list">{snapshot.attachments.map((attachment, index) => <li key={attachment.key || index}>{currentAttachmentKeys.has(attachment.key) ? <a href={`/api/files/business/${encodeURIComponent(record.id)}/${encodeURIComponent(attachment.key)}`} download><Paperclip size={16} aria-hidden="true"/><span><b>{attachment.name || '附件'}</b>{hasValue(attachment.size) && <small>{new Intl.NumberFormat('zh-CN', {maximumFractionDigits: 1}).format(attachment.size / 1024)} KB</small>}</span><Download size={15} aria-hidden="true"/></a> : <div className="business-timeline-historical-file"><Paperclip size={16} aria-hidden="true"/><span><b>{attachment.name || '附件'}</b><small>历史附件记录，当前文件已不在这份业务单中。</small></span></div>}</li>)}</ul> : <p className="business-timeline-inline-empty">暂无附件。</p>}
    </section>
    {!currentRecord && <div className="business-timeline-snapshot-dates">{snapshot.createdAt && <span>创建于 {formatTime(snapshot.createdAt)}</span>}{snapshot.updatedAt && <span>版本保存于 {formatTime(snapshot.updatedAt)}</span>}</div>}
  </div>;
}

function EventDetails({event}) {
  if (!event) return null;
  const approval = event.approval;
  return <div className="business-timeline-event-details">
    <div className="business-timeline-event-title"><strong>{event.action || '操作记录'}</strong>{event.inferred && <span className="business-timeline-label is-muted">历史补建</span>}</div>
    <div className="business-timeline-event-meta"><span><UserRound size={13} aria-hidden="true"/>{event.actor || '系统记录'}</span><time dateTime={event.at}>{formatTime(event.at)}</time></div>
    {(event.legacyStatus || event.legacyFromStatus) && <p className="business-timeline-legacy-status">历史原阶段：{event.legacyFromStatus && `${event.legacyFromStatus} → `}{event.legacyStatus || event.toStatus}，按现有四阶段流程归类。</p>}
    {event.fromStatus && event.toStatus && event.fromStatus !== event.toStatus && <div className="business-timeline-event-transition"><span>{event.fromStatus}</span><ArrowRight size={13} aria-hidden="true"/><strong>{event.toStatus}</strong></div>}
    {event.note && <p className="business-timeline-event-note">{event.note}</p>}
    {approval && <dl className="business-timeline-approval">
      {approval.targetStatus && <div className="is-wide"><dt>申请的阶段变化</dt><dd className="business-timeline-approval-target"><span>{approval.fromStatus || '原阶段'}</span><ArrowRight size={12} aria-hidden="true"/><strong>{approval.targetStatus}</strong></dd></div>}
      {approval.requesterName && <div><dt>申请人</dt><dd>{approval.requesterName}</dd></div>}
      {approval.approverName && <div><dt>指定审批人</dt><dd>{approval.approverName}</dd></div>}
      {approval.status && <div><dt>审批结果</dt><dd>{approval.status}</dd></div>}
      {approval.decidedName && <div><dt>处理人</dt><dd>{approval.decidedName}</dd></div>}
      {approval.payload?.dealDate && <div><dt>申请成交日期</dt><dd>{formatDate(approval.payload.dealDate)}</dd></div>}
      {approval.payload?.dueDate && <div><dt>申请交货日期</dt><dd>{formatDate(approval.payload.dueDate)}</dd></div>}
      {approval.note && approval.note !== event.note && <div className="is-wide"><dt>申请说明</dt><dd>{approval.note}</dd></div>}
      {approval.decisionNote && approval.decisionNote !== event.note && <div className="is-wide"><dt>处理意见</dt><dd>{approval.decisionNote}</dd></div>}
    </dl>}
  </div>;
}

export default function BusinessTimeline({ctx, r, onEdit, onDelete, canEdit = false, canDelete = false, currentFooter}) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [eventId, setEventId] = useState(null);
  const [viewMode, setViewMode] = useState('segmented');
  const [focusId, setFocusId] = useState(null);
  const [focusNotice, setFocusNotice] = useState('');
  const chartRef = useRef(null);
  const loadedVersion = useRef(null);
  const pendingKeyboardFocus = useRef(null);
  const titleId = useId();
  const detailId = useId();

  useEffect(() => {setInfo(null); setSelectedId(null); setEventId(null); setViewMode('segmented'); setFocusId(null); setFocusNotice(''); loadedVersion.current = null;}, [r.id]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    fetchTimeline(r.id, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      const versionChanged = loadedVersion.current !== r.version;
      loadedVersion.current = r.version;
      setInfo(result);
      setSelectedId(previous => !versionChanged && result.segments?.some(segment => segment.id === previous) ? previous : (result.segments?.find(segment => segment.current)?.id || result.segments?.at(-1)?.id || null));
      if (versionChanged) {setEventId(null); setFocusId(null);}
      setLoading(false);
    }).catch(cause => {if (cause.name !== 'AbortError') {setError(cause.message); setLoading(false);}});
    return () => controller.abort();
  }, [r.id, r.version, refresh]);

  const segments = info?.segments || [];
  const selected = segments.find(segment => segment.id === selectedId) || segments.at(-1);
  const selectedEvents = selected?.events || [];
  const selectedEvent = selectedEvents.find((event, index) => eventKey(event, index) === eventId) || selectedEvents.at(-1);
  const showingCurrent = !!selected?.current && selectedEvent === selectedEvents.at(-1) && selected.status === r.status;
  const canUpload = canEdit && ['草稿', '报价中'].includes(r.status);
  const nextSegment = selected ? segments[segments.findIndex(segment => segment.id === selected.id) + 1] : null;
  const enteringEvent = selectedEvents.find(event => toTime(event.at) === toTime(selected?.startAt));
  const exitingEvent = nextSegment?.events?.find(event => toTime(event.at) === toTime(selected?.endAt));
  const layout = useMemo(() => buildBusinessTimelineLayout(segments, {mode: viewMode, focus: segments.find(segment => segment.id === focusId)}), [info, viewMode, focusId]);
  const selectedIndex = segments.findIndex(segment => segment.id === selected?.id);
  const selectedInterval = layout.intervals.find(interval => interval.id === selected?.id);
  useEffect(() => {
    if (pendingKeyboardFocus.current === null) return;
    chartRef.current?.querySelector(`[data-timeline-index="${pendingKeyboardFocus.current}"]`)?.focus();
    pendingKeyboardFocus.current = null;
  }, [selectedId, layout]);
  const selectSegment = segment => {setSelectedId(segment.id); setEventId(null); setFocusNotice(''); if (focusId) setFocusId(segment.id);};
  const focusSelected = () => {
    if (!selected) return;
    if (toTime(selected.endAt) <= toTime(selected.startAt)) {setViewMode('segmented'); setFocusId(null); setFocusNotice('该阶段发生于同一时刻，已切换到分段视图显示操作顺序。'); return;}
    setViewMode('proportional'); setFocusId(selected.id); setFocusNotice('');
  };
  const moveSelection = (event, index) => {
    let next = index;
    if (['ArrowDown', 'ArrowRight'].includes(event.key)) next = Math.min(segments.length - 1, index + 1);
    else if (['ArrowUp', 'ArrowLeft'].includes(event.key)) next = Math.max(0, index - 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = segments.length - 1;
    else return;
    event.preventDefault();
    if (next === index) return;
    pendingKeyboardFocus.current = next;
    selectSegment(segments[next]);
  };
  const recordFooter = <footer className="business-timeline-record-footer"><div className="business-timeline-footer-info">{currentFooter}</div><div className="business-timeline-record-actions">{canEdit && onEdit && <button type="button" className="btn primary small" disabled={ctx.busy} onClick={onEdit}><Pencil size={15} aria-hidden="true"/>{selected && !showingCurrent ? '编辑当前资料' : r.status === '履约中' ? '编辑交货资料' : '编辑资料'}</button>}{canDelete && onDelete && <button type="button" className="btn small business-delete-action" disabled={ctx.busy} onClick={onDelete}><Trash2 size={15} aria-hidden="true"/>删除业务单</button>}</div></footer>;

  return <section className="business-timeline" aria-labelledby={titleId}>
    <header className="business-timeline-header"><div><h2 id={titleId}><CalendarClock size={19} aria-hidden="true"/>流程甘特图</h2><p>四个主阶段固定成行，点选横条查看这次进入阶段的操作和资料版本。</p></div><button type="button" className="btn business-timeline-refresh" onClick={() => setRefresh(value => value + 1)} disabled={loading} aria-label={loading ? '正在刷新流程时间轴' : '刷新流程时间轴'}><RefreshCw size={14} aria-hidden="true"/>{loading && info ? '刷新中…' : '刷新'}</button></header>
    {loading && !info ? <div className="business-timeline-loading" role="status" aria-label="正在读取流程时间轴"><span className="business-timeline-skeleton-line"/>{[0, 1, 2, 3].map(index => <div key={index}><span/><i style={{width: `${26 + index * 13}%`, marginLeft: `${index * 11}%`}}/></div>)}<p>正在读取流程记录…</p></div> : error && !info ? <TimelineEmpty error={error} onRetry={() => setRefresh(value => value + 1)}/> : !segments.length ? <TimelineEmpty/> : <>
      {error && <div className="business-timeline-notice is-error" role="alert"><AlertCircle size={16} aria-hidden="true"/><p>刷新失败，以下仍是上次读取的记录。{error}</p></div>}
      {info.coverage?.message && (!info.coverage.complete || info.coverage.inferred || info.coverage.legacy) && <div className="business-timeline-notice"><Info size={16} aria-hidden="true"/><p>{info.coverage.message}</p></div>}
      <div className="business-timeline-summary"><span><small>已记录时间段</small><b>{segments.length}<em>段</em></b></span><span><small>操作记录</small><b>{info.events?.length || 0}<em>条</em></b></span><span><small>流程用时</small><b>{formatDuration(layout.elapsedMs)}</b></span><div><Clock3 size={13} aria-hidden="true"/>统计截至 <time dateTime={info.asOf}>{formatTime(info.asOf)}</time></div></div>
      {layout.archiveDurationMs > 0 && <p className="business-timeline-archive-note">当前结束状态已保留 {formatDuration(layout.archiveDurationMs)}，这段时间展示在横条中，不计入流程用时。</p>}
      <div className="business-timeline-chart-tools"><div className="business-timeline-view-switch" role="group" aria-label="时间轴显示方式"><button type="button" aria-pressed={layout.mode === 'segmented'} className={layout.mode === 'segmented' ? 'is-selected' : ''} onClick={() => {setViewMode('segmented'); setFocusId(null); setFocusNotice('');}}>分段视图</button><button type="button" aria-pressed={layout.mode === 'proportional'} className={layout.mode === 'proportional' ? 'is-selected' : ''} disabled={layout.zeroRange} onClick={() => {setViewMode('proportional'); setFocusId(null); setFocusNotice('');}}>真实比例</button></div><div className="business-timeline-range-tools"><button type="button" className="btn" disabled={selectedIndex <= 0} onClick={() => selectSegment(segments[selectedIndex - 1])}><ArrowLeft size={13} aria-hidden="true"/>上一段</button><button type="button" className="btn" disabled={selectedIndex >= segments.length - 1} onClick={() => selectSegment(segments[selectedIndex + 1])}>下一段<ArrowRight size={13} aria-hidden="true"/></button>{layout.mode === 'proportional' && <button type="button" className="btn" onClick={focusSelected}><ScanSearch size={13} aria-hidden="true"/>聚焦所选时间段</button>}{layout.focused && <button type="button" className="btn" onClick={() => setFocusId(null)}>显示全部时间</button>}</div></div>
      <p className="business-timeline-scale-note">{layout.mode === 'segmented' ? '短阶段已放大，横条宽度不代表实际时长；时间刻度和停留时长均为真实记录。' : layout.focused ? `正在聚焦 ${formatTime(new Date(layout.rangeStart).toISOString())} 至 ${formatTime(new Date(layout.rangeEnd).toISOString())}；横条按这个时间范围的真实比例显示。` : '横条宽度按实际时间比例显示。短阶段可通过上一段、下一段选择，再聚焦查看。'}{layout.zeroRange && '这些阶段发生于同一时刻，按操作顺序展示。'}</p>
      {focusNotice && <p className="business-timeline-focus-notice" role="status">{focusNotice}</p>}
      <div className="business-timeline-chart-scroll" ref={chartRef} role="region" aria-label="阶段甘特图，各阶段固定成行，点击时间横条查看该时间段详情" tabIndex={0}>
        <div className={`business-timeline-fixed-chart is-${layout.mode}`} style={{width: `max(100%, calc(var(--timeline-label-width) + ${layout.plotWidth}px))`}}>
          <div className="business-timeline-fixed-axis"><span>流程阶段</span><div>{layout.boundaries.map((boundary, index) => <span key={boundary.id} className={index === 0 ? 'is-first' : index === layout.boundaries.length - 1 ? 'is-last' : ''} style={{left: `${boundary.x}%`}}><time dateTime={boundary.at || undefined}>{Number.isFinite(toTime(boundary.at)) ? <><span>{dateFormat.format(new Date(boundary.at))}</span>{(layout.mode === 'segmented' || layout.span < 172800000) && <small>{(new Date(boundary.at).getUTCMilliseconds() ? preciseBoundaryClockFormat : boundaryClockFormat).format(new Date(boundary.at))}</small>}</> : '时间未保留'}</time></span>)}</div></div>
          <div className="business-timeline-fixed-labels" style={{height: `${layout.rows.length * 70}px`}}>{layout.rows.map((status, row) => {const rowIntervals = layout.intervals.filter(interval => interval.row === row); return <div key={status} className={rowIntervals.some(interval => interval.current) ? 'is-current' : ''}><b>{status}</b><small>{rowIntervals.length ? `进入 ${rowIntervals.length} 次` : '尚未进入'}</small></div>;})}</div>
          <div className="business-timeline-fixed-plot" style={{height: `${layout.rows.length * 70}px`}}>
            {layout.rows.map((status, row) => <div className="business-timeline-fixed-row" style={{top: `${row * 70}px`}} key={status}>{!layout.intervals.some(interval => interval.row === row) && <span>尚未进入此阶段</span>}</div>)}
            {layout.boundaries.map(boundary => <i className="business-timeline-boundary-line" key={boundary.id} style={{left: `${boundary.x}%`}} aria-hidden="true"/>)}
            {layout.connectors.map(connector => <span key={connector.id} className={`business-timeline-connector${connector.toRow < connector.fromRow ? ' is-return' : ''}`} style={{left: `${connector.x}%`, top: `${Math.min(connector.fromRow, connector.toRow) * 70 + 35}px`, height: `${Math.abs(connector.toRow - connector.fromRow) * 70}px`}} aria-hidden="true"/>)}
            {layout.intervals.filter(interval => interval.visible).map(interval => <button type="button" key={interval.id} data-timeline-index={interval.index} className={`business-timeline-interval${selected?.id === interval.id ? ' is-selected' : ''}${interval.current ? ' is-current' : ''}${interval.inferred ? ' is-inferred' : ''}${layout.mode === 'proportional' && interval.width < 8 ? ' is-compact' : ''}`} style={{left: `${interval.left}%`, width: `${interval.width}%`, top: `${interval.row * 70 + 15}px`}} aria-pressed={selected?.id === interval.id} aria-controls={detailId} onClick={() => selectSegment(segments[interval.index])} onKeyDown={event => moveSelection(event, interval.index)} aria-label={`${interval.status}，第 ${interval.visit} 次进入，${formatPreciseTime(interval.startAt)}至${formatPreciseTime(interval.endAt)}，停留${formatDuration(interval.durationMs)}${interval.current ? '，当前阶段' : ''}${interval.inferred ? '，历史补建' : ''}`}><span><b>{interval.status === '已完成' ? '已完成 · 归档' : interval.terminal ? '状态保留' : interval.visit > 1 ? `第 ${interval.visit} 次进入` : '首次进入'}{interval.current && <em>当前</em>}{interval.inferred && <em>历史</em>}</b><small>{formatDuration(interval.durationMs)}</small></span></button>)}
          </div>
        </div>
      </div>
      <p className="business-timeline-chart-caption">跨行连接表示阶段变更；同一阶段的多条横条表示恢复或再次进入。可用方向键切换前后时间段。</p>
      {selected && <div className="business-timeline-drilldown" id={detailId}>
        <p className="business-timeline-announcement" role="status" aria-live="polite">已选择{selectedInterval?.status || selected.status}阶段的第 {selectedInterval?.visit || 1} 次进入，包含 {selectedEvents.length} 条操作记录。</p>
        <header className="business-timeline-selected-header"><div><h3>{selectedInterval?.status || selected.status}</h3>{selectedInterval?.visit > 1 && <span className="business-timeline-label is-muted">第 {selectedInterval.visit} 次进入</span>}{selected.current && <span className="business-timeline-label">当前阶段</span>}{selected.inferred && <span className="business-timeline-label is-muted">历史补建</span>}</div><strong>停留 {formatDuration(selectedInterval?.durationMs)}</strong></header>
        <dl className="business-timeline-stage-facts"><div><dt>进入时间</dt><dd><time dateTime={selected.startAt}>{formatPreciseTime(selected.startAt)}</time></dd></div><div><dt>{selected.current ? '持续至' : '离开时间'}</dt><dd><time dateTime={selected.endAt}>{formatPreciseTime(selected.endAt)}</time></dd></div><div><dt>进入人员</dt><dd>{enteringEvent?.actor || '历史记录未保留'}</dd></div><div><dt>{selected.current ? '当前状态' : '退出人员'}</dt><dd>{selected.current ? selectedInterval?.status || selected.status : (exitingEvent?.actor || '历史记录未保留')}</dd></div></dl>
        {selectedEvents.length > 1 && <div className="business-timeline-operation-picker"><h4>阶段内操作 <span>{selectedEvents.length} 条</span></h4><div className="business-timeline-operation-options" role="group" aria-label={`${selected.status}阶段的操作记录，选择后查看该次资料`}>
          {selectedEvents.map((event, index) => <button type="button" key={eventKey(event, index)} className={selectedEvent === event ? 'is-selected' : ''} aria-pressed={selectedEvent === event} aria-controls={`${detailId}-operation`} onClick={() => setEventId(eventKey(event, index))}><b>{event.action || '操作记录'}</b><span>{event.actor || '系统记录'} · <time dateTime={event.at}>{formatTime(event.at)}</time></span></button>)}
        </div></div>}
        <section className="business-timeline-version-panel" id={`${detailId}-operation`} aria-label="所选操作与业务资料"><EventDetails event={selectedEvent}/>{!selectedEvent && <p className="business-timeline-inline-empty">这个时间段没有独立的操作记录。</p>}<Snapshot ctx={ctx} event={selectedEvent} currentRecord={showingCurrent ? r : undefined} record={r} canUpload={canUpload}/>{!showingCurrent && !selectedEvent?.snapshot && <div className="business-timeline-current-fallback"><p className="business-timeline-fallback-note">所选历史操作没有完整资料快照，下面保留当前业务单内容，便于继续工作。</p><Snapshot ctx={ctx} currentRecord={r} record={r} canUpload={canUpload}/></div>}</section>
        {recordFooter}
      </div>}
    </>}
    {!selected && <section className="business-timeline-drilldown business-timeline-fallback" aria-label="当前业务资料"><header className="business-timeline-selected-header"><div><h3>{r.status}</h3><span className="business-timeline-label">当前阶段</span></div></header><Snapshot ctx={ctx} currentRecord={r} record={r} canUpload={canUpload}/>{recordFooter}</section>}
  </section>;
}
