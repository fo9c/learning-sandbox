const zone='Asia/Shanghai';
const dateTimeFormatter=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function shanghaiDateTime(value=new Date()){
 const date=value instanceof Date?value:new Date(value);
 return Number.isFinite(date.getTime())?dateTimeFormatter.format(date).replace(' ','T'):'';
}
export function localDate(value=new Date()){
 if(!value)return '';
 if(value instanceof Date)return shanghaiDateTime(value).slice(0,10);
 const text=String(value);
 return /(?:Z|[+-]\d{2}:\d{2})$/.test(text)?shanghaiDateTime(text).slice(0,10):text.slice(0,10);
}
export function shiftDays(day,amount){
 const date=new Date(`${day}T12:00:00Z`);
 date.setUTCDate(date.getUTCDate()+amount);
 return date.toISOString().slice(0,10);
}
export function recentMonths(day,count){
 const [year,month]=day.split('-').map(Number);
 return Array.from({length:count},(_,index)=>new Date(Date.UTC(year,month-count+index,1)).toISOString().slice(0,7));
}
export function dayLabel(day){return new Intl.DateTimeFormat('zh-CN',{timeZone:zone,dateStyle:'full'}).format(new Date(`${day}T12:00:00+08:00`));}
export function greeting(){
 const hour=Number(shanghaiDateTime().slice(11,13));
 return hour<6?'夜深了':hour<12?'上午好':hour<14?'中午好':hour<18?'下午好':'晚上好';
}
