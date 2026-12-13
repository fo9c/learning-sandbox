import React from 'react';

// A status keeps the same color even when filtering changes the counts/order.
const statuses = [
  {label: '持续合作', color: '#2563eb'},
  {label: '跟进中', color: '#1e3a8a'},
  {label: '已成交', color: '#0891b2'},
  {label: '潜在', color: '#93c5fd'},
  {label: '流失', color: '#94a3b8'},
];
const percentText = value => `${Math.round(value * 10) / 10}%`;
const point = (radius, angle) => {
  const radians = (angle - 90) * Math.PI / 180;
  return [100 + radius * Math.cos(radians), 100 + radius * Math.sin(radians)].join(' ');
};
function sectorPath(start, end) {
  const large = end - start > 180 ? 1 : 0;
  return `M ${point(88, start)} A 88 88 0 ${large} 1 ${point(88, end)} L ${point(66, end)} A 66 66 0 ${large} 0 ${point(66, start)} Z`;
}

export default function CustomerDistribution({rows}) {
  const groups = statuses.map(status => ({...status, count: rows.filter(row => row.status === status.label).length}));
  const other = rows.length - groups.reduce((sum, group) => sum + group.count, 0);
  if (other) groups.push({label: '其他', color: '#475569', count: other});
  let cursor = 0;
  const segments = groups.map(group => {
    const percent = rows.length ? group.count / rows.length * 100 : 0;
    const start = cursor;
    cursor += percent * 3.6;
    return {...group, percent, start, end: cursor};
  });
  const description = rows.length
    ? `客户共 ${rows.length} 家。${segments.filter(group => group.count).map(group => `${group.label} ${group.count} 家，占 ${percentText(group.percent)}`).join('；')}`
    : '暂无客户数据';

  return <>
    <div className="customer-donut" role="img" aria-label={description}>
      <svg viewBox="0 0 200 200" aria-hidden="true">
        <circle cx="100" cy="100" r="77" fill="none" stroke="#e9eef5" strokeWidth="22"/>
        {segments.filter(group => group.count).map(group => {
          const title = `${group.label} · ${group.count} 家 · ${percentText(group.percent)}`;
          return group.count === rows.length
            ? <circle key={group.label} className="donut-segment" data-status={group.label} data-percent={group.percent}
                cx="100" cy="100" r="77" fill="none" stroke={group.color} strokeWidth="22"><title>{title}</title></circle>
            : <path key={group.label} className="donut-segment" data-status={group.label} data-percent={group.percent}
                d={sectorPath(group.start, group.end)} fill={group.color} stroke="white" strokeWidth="1.8" strokeLinejoin="round"><title>{title}</title></path>;
        })}
      </svg>
      <div className="customer-donut-total"><b>{rows.length}</b><span>{rows.length ? '客户总数' : '暂无客户数据'}</span></div>
    </div>
    <div className="distribution-legend customer-distribution-legend">
      {segments.map(group => <div key={group.label} className={group.count ? '' : 'is-empty'}>
        <span><i style={{background: group.color}}/>{group.label}</span>
        <b>{group.count}<small> 家</small><em>{percentText(group.percent)}</em></b>
      </div>)}
    </div>
  </>;
}
