import React from 'react';
import {DatePicker} from '@fluentui/react-datepicker-compat';
import {Dropdown,Option} from '@fluentui/react-components';
import './menu-controls.css';
// Shared popup convention for subsequent business pages: Fluent listbox, common spacing,
// selection, focus, viewport boundaries and keyboard behavior.
export const menuListbox={className:'business-menu'};
export function MenuSelect({name,value,onChange,options,disabled,...props}){
 const entries=options.map(x=>typeof x==='string'?{value:x,label:x}:x);
 const selected=entries.find(x=>x.value===value);
 return <Dropdown name={name} value={selected?.label||''} selectedOptions={selected?[value]:[]} disabled={disabled} onOptionSelect={(_,d)=>{if(d.optionValue!==undefined)onChange(d.optionValue)}} listbox={menuListbox} positioning={{position:'below',align:'start'}} {...props}>{entries.map(x=><Option key={x.value} value={x.value} text={x.label}>{x.label}</Option>)}</Dropdown>;
}

export function MenuDate({name,value,onChange,...props}){
 const format=d=>d?new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',day:'2-digit'}).format(d):'';
 const parse=s=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;const d=new Date(s+'T12:00:00');return Number.isNaN(d.getTime())||format(d)!==s?null:d};
 const months=Array.from({length:12},(_,i)=>new Intl.DateTimeFormat('zh-CN',{month:'long'}).format(new Date(2026,i,1)));
 return <DatePicker name={name} autoComplete="off" value={parse(value)} onSelectDate={d=>onChange(format(d))} formatDate={format} parseDateFromString={parse} allowTextInput firstDayOfWeek={1} isMonthPickerVisible={false} showGoToToday popupSurface={{className:'business-menu business-calendar'}} strings={{months,shortMonths:months,days:['星期日','星期一','星期二','星期三','星期四','星期五','星期六'],shortDays:['日','一','二','三','四','五','六'],goToToday:'今天',prevMonthAriaLabel:'上个月',nextMonthAriaLabel:'下个月',prevYearAriaLabel:'上一年',nextYearAriaLabel:'下一年',closeButtonAriaLabel:'关闭日期选择',selectedDateFormatString:'已选择 {0}',todayDateFormatString:'今天 {0}'}} {...props}/>;
}
