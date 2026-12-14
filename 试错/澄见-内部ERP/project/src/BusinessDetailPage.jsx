import React, {useEffect, useRef, useState} from 'react';
import {ArrowLeft, ArrowUpRight, CalendarDays, Download, FileText, Printer, RefreshCw, UserRound} from 'lucide-react';
import {BusinessStage} from './BusinessStage.jsx';
import BusinessTimeline from './BusinessTimeline.jsx';
import './BusinessDetailPage.css';

const time = value => value && Number.isFinite(Date.parse(value)) ? new Intl.DateTimeFormat('zh-CN', {
  timeZone:'Asia/Shanghai', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit'
}).format(new Date(value)) : '未记录';
const money = value => new Intl.NumberFormat('zh-CN', {style:'currency', currency:'CNY'}).format(value);
const canEdit = record => ['草稿','报价中','履约中'].includes(record.status)&&!record.pendingApproval&&!record.mergeNotice;
const canDelete = record => record.status==='草稿'&&!record.pendingApproval&&!record.mergeNotice;

export default function BusinessDetailPage({id, ctx}) {
  const [record, setRecord] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const titleRef = useRef(null);
  const latestVersion = ctx.data.records.business.find(row=>row.id===id)?.version;

  useEffect(()=>{
    const controller = new AbortController();
    setLoading(true);
    setError('');
    ctx.api(`/records/business/${encodeURIComponent(id)}`, {signal:controller.signal})
      .then(row=>{if(!controller.signal.aborted)setRecord(row)})
      .catch(err=>{if(!controller.signal.aborted){setError(err.message);setRecord(null)}})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false)});
    return ()=>controller.abort();
  }, [id, latestVersion, retry]);

  useEffect(()=>{
    if(record)titleRef.current?.focus({preventScroll:true});
  }, [record?.id]);

  const back = <a className="business-back-link" href="#business"><ArrowLeft size={16} aria-hidden="true"/>返回客户业务单</a>;
  if(error)return <div className="business-detail-page">{back}<section className="business-page-state" role="alert"><FileText size={30} aria-hidden="true"/><h1>暂时无法打开这份业务单</h1><p>{error}</p><button type="button" className="btn" onClick={()=>setRetry(v=>v+1)}><RefreshCw size={15} aria-hidden="true"/>重新加载</button></section></div>;
  if(!record)return <div className="business-detail-page">{back}<div className="business-page-skeleton" role="status" aria-label="正在读取客户业务单"><div/><div/><div/><span>正在读取业务资料…</span></div></div>;

  const customer = ctx.data.records.customers.find(row=>row.id===record.customerId);
  const owner = ctx.data.users.find(user=>user.id===record.ownerId);
  const locked = loading||ctx.busy;
  const pageCtx = {...ctx, busy:locked};
  return <article className="business-detail-page" aria-labelledby="business-detail-title" aria-busy={loading}>
    <div className="business-page-nav">{back}<span>客户业务单详情</span></div>
    <header className="business-page-heading">
      <div className="business-page-identity">
        <span className="business-page-icon"><FileText size={24} aria-hidden="true"/></span>
        <div>
          <div className="business-title-line"><h1 id="business-detail-title" tabIndex={-1} ref={titleRef} translate="no">{record.id}</h1><span className="business-current-status">{record.status}</span>{record.demo&&<span className="business-pending-label">示例业务单</span>}</div>
          <p>{customer?.name||'关联客户'}<span>·</span>草稿、报价、履约与完成</p>
        </div>
      </div>
      <div className="business-page-actions">
        {ctx.can('business','export')&&<><button type="button" className="btn small" disabled={locked} onClick={()=>ctx.exportRows('business',[record])}><Download size={15} aria-hidden="true"/>导出</button><button type="button" className="btn small" disabled={locked} onClick={()=>window.print()}><Printer size={15} aria-hidden="true"/>打印</button></>}
      </div>
    </header>

    <dl className="business-page-meta">
      <div><dt><UserRound size={14} aria-hidden="true"/>内部负责人</dt><dd>{owner?.name||'未记录'}</dd></div>
      <div><dt><CalendarDays size={14} aria-hidden="true"/>创建时间</dt><dd>{time(record.createdAt)}</dd></div>
      <div><dt><CalendarDays size={14} aria-hidden="true"/>要求交货日期</dt><dd>{record.dueDate||'尚未约定'}</dd></div>
      {record.total!==undefined&&<div><dt>含税总价</dt><dd className="business-page-amount">{money(record.total)}</dd></div>}
    </dl>

    <section className="business-page-stage" aria-labelledby="business-stage-heading"><div className="business-section-heading"><h2 id="business-stage-heading">当前进度</h2><span>阶段操作与记录</span></div><BusinessStage ctx={pageCtx} r={record}/></section>
    <BusinessTimeline ctx={pageCtx} r={record} canEdit={ctx.can('business','edit')&&canEdit(record)} canDelete={ctx.can('business','delete')&&canDelete(record)} onEdit={()=>ctx.setForm({m:'business',r:record})} onDelete={()=>ctx.remove('business',record)} currentFooter={<><span>当前业务单最后更新：{time(record.updatedAt)}</span>{customer&&<button type="button" className="text-btn" onClick={()=>ctx.openDetail('customers',customer)}>查看客户档案<ArrowUpRight size={14} aria-hidden="true"/></button>}</>}/>
  </article>;
}
