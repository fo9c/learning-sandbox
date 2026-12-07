import {demoStorage} from './demo-storage.js';
import React,{useState,useEffect,useRef} from 'react';
import {Button,Badge} from '@fluentui/react-components';
import {CaretRight,WarningCircle,Info} from '@phosphor-icons/react';

export const n=v=>new Intl.NumberFormat('zh-CN').format(v);
export const money=v=>new Intl.NumberFormat('zh-CN',{style:'currency',currency:'CNY',maximumFractionDigits:2}).format(v);
export const baseOrders=[
 {id:'SO-202610-0186',customer:'演示单位A',product:'精密组件',sku:'KF-240',qty:10000,price:128,amount:1280000,due:'2026-10-18',payment:'定金 + 尾款',status:'待经理确认',owner:'人员N'},
 {id:'SO-202610-0185',customer:'演示单位D',product:'连接件',sku:'KF-180',qty:12000,price:76,amount:912000,due:'2026-10-20',payment:'月结 30 天',status:'待业务审核',owner:'人员E'},
 {id:'SO-202610-0184',customer:'演示单位C',product:'密封总成',sku:'KF-320',qty:6000,price:260,amount:1560000,due:'2026-10-16',payment:'现结',status:'待业务审核',owner:'人员N'},
 {id:'SO-202610-0183',customer:'演示单位B',product:'精密组件',sku:'KF-240',qty:6000,price:128,amount:768000,due:'2026-10-22',payment:'定金 + 尾款',status:'待业务审核',owner:'人员K'},
 {id:'SO-202610-0182',customer:'演示单位F',product:'支撑总成',sku:'KF-260',qty:8000,price:132,amount:1056000,due:'2026-10-21',payment:'无定金特批',status:'待经理确认',owner:'人员E'},
 {id:'SO-202610-0181',customer:'演示单位E',product:'连接件',sku:'KF-180',qty:7500,price:72,amount:540000,due:'2026-10-19',payment:'月结 30 天',status:'退回补充',owner:'人员K'}
];
export function useStore(key,fallback){
 const [value,setValue]=useState(()=>{try{return JSON.parse(demoStorage.getItem('erp:'+key))??fallback}catch{return fallback}});
 const ref=useRef(value);ref.current=value;
 useEffect(()=>{const sync=e=>{if(e.detail?.key&&e.detail.key!==key)return;try{const raw=demoStorage.getItem('erp:'+key);if(raw!==null){const next=JSON.parse(raw);ref.current=next;setValue(next)}}catch{}};window.addEventListener('erp-store',sync);window.addEventListener('storage',sync);return()=>{window.removeEventListener('erp-store',sync);window.removeEventListener('storage',sync)}},[key]);
 const update=next=>{const resolved=typeof next==='function'?next(ref.current):next;ref.current=resolved;setValue(resolved);try{demoStorage.setItem('erp:'+key,JSON.stringify(resolved));window.dispatchEvent(new CustomEvent('erp-store',{detail:{key}}))}catch{}};
 return [value,update];
}
export function useQueryState(key,fallback=''){
 const [value,setValue]=useState(()=>new URLSearchParams(location.hash.split('?')[1]||'').get(key)||fallback);
 useEffect(()=>{const sync=()=>setValue(new URLSearchParams(location.hash.split('?')[1]||'').get(key)||fallback);window.addEventListener('hashchange',sync);return()=>window.removeEventListener('hashchange',sync)},[key,fallback]);
 const update=v=>{setValue(v);const [route,raw]=location.hash.split('?');const q=new URLSearchParams(raw||'');if(v&&v!==fallback)q.set(key,v);else q.delete(key);history.replaceState(null,'',route+(q.size?'?'+q.toString():''));};
 return [value,update];
}
export function Panel({title,sub,extra,children,className=''}){return <section className={'panel '+className}><div className="panel-head"><h2>{title}</h2>{extra}</div>{sub&&<p className="panel-context">{sub}</p>}{children}</section>}
export function Status({children,tone='neutral'}){return <Badge className={'badge '+tone} appearance="tint">{children}</Badge>}
export function Table({heads,rows,label='业务明细'}){return <div className="table-wrap" tabIndex={0} role="region" aria-label={label}><table aria-label={label}><thead><tr>{heads.map((h,i)=><th scope="col" key={i}>{h}</th>)}</tr></thead><tbody>{rows.length?rows.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j}>{cell}</td>)}</tr>):<tr><td colSpan={heads.length}><div className="empty">没有符合条件的记录，调整查询条件后重试。</div></td></tr>}</tbody></table></div>}
export function Data({items,cols=3}){return <dl className={'data-grid cols-'+cols}>{items.map(([label,value,sub,tone],i)=><div className={'data-item '+(tone||'')} key={i}><dt>{label}</dt><dd>{value}{sub&&<small>{sub}</small>}</dd></div>)}</dl>}
export function Note({title,children,tone='info'}){const Icon=['danger','warning'].includes(tone)?WarningCircle:Info;return <div className={'note '+tone}><Icon size={20} aria-hidden="true"/><div><strong>{title}</strong>{children&&<p>{children}</p>}</div></div>}
export function Link({to,children,primary=false,...props}){return <a className={'jump '+(primary?'primary':'')} href={'#'+to} {...props}>{children}<CaretRight size={14} aria-hidden="true"/></a>}
export function Btn({primary=false,children,...props}){return <Button appearance={primary?'primary':'secondary'} {...props}>{children}</Button>}
export function Filters({children}){return <div className="filters">{children}</div>}
export function FormGrid({children,cols=3}){return <div className={'form-grid form-cols-'+cols}>{children}</div>}
export function download(name,heads,rows){const safe=v=>{const s=String(v??'');return /^[=+@-]/.test(s)?"'"+s:s};const csv='\uFEFF'+[heads,...rows].map(r=>r.map(v=>'"'+safe(v).replaceAll('"','""')+'"').join(',')).join('\r\n');const a=document.createElement('a');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.href=url;a.download=name+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
