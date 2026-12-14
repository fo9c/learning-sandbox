import {catalog} from './order-entry.jsx';
import {n} from './erp-shared.jsx';
const TODAY='2026-10-07';
const stockSeeds=[
 ['KF-240-A',1800,300,600,2500,'2026-10-02','2026-10-30',500,'A-01-03'],
 ['KF-240-B',180,100,200,1000,'2026-10-06','2026-10-12',300,'A-01-04'],
 ['KF-180-S',1400,400,300,3000,'2026-10-07','2026-10-15',500,'A-02-01'],
 ['KF-180-L',1100,300,400,2500,'2026-10-05','2026-10-22',300,'A-02-02'],
 ['KF-320-N',120,100,200,1000,'2026-10-04','2026-10-19',600,'B-01-01'],
 ['KF-320-H',2600,100,300,1800,'2026-10-06','2026-10-25',0,'B-01-02'],
 ['KF-260-A',1800,0,300,2500,'2026-06-29','2026-10-20',0,'B-02-01'],
 ['KF-260-B',350,200,250,1200,'2026-10-03','2026-10-21',300,'B-02-02']
];
const seedOrders=[{id:'SO-202610-0186',customer:'演示单位A',due:'2026-10-28',status:'履约中',items:[{sku:'KF-240-A',qty:1000},{sku:'KF-180-L',qty:500}]},{id:'SO-202610-0184',customer:'演示单位C',due:'2026-10-16',status:'履约中',items:[{sku:'KF-320-N',qty:600},{sku:'KF-260-B',qty:350}]}];
const additionalOrders=[{id:'SO-202609-0168',customer:'演示单位D',due:'2026-10-12',status:'履约中',items:stockSeeds.filter(x=>x[2]>0).map(x=>({sku:x[0],qty:x[2]}))},{id:'SO-202610-0192',customer:'演示单位B',due:'2026-10-25',status:'履约中',items:[{sku:'KF-240-A',qty:400}]},{id:'SO-202610-0193',customer:'演示单位E',due:'2026-10-30',status:'待业务审核',items:[{sku:'KF-240-A',qty:250}]}];
function seed(){return stockSeeds.map(([sku,qty,occupied,safety,capacity,lastOut,replenishDate,replenishQty,location],i)=>{const product=catalog.find(p=>p.variants.some(v=>v.sku===sku)),variant=product.variants.find(v=>v.sku===sku);const days=['2026-10-01','2026-10-02','2026-10-03','2026-10-04','2026-10-05','2026-10-06','2026-10-07'];const incoming=i===0?[180,120,200,160,140,670,550]:[180,120,200,160,140,220,100],outgoing=[140,180,160,220,240,200,260],factor=[1,.25,1.2,.8,.2,1.5,0,.4][i];const entries=i===6?[{id:'CK-1006',time:'2026-06-29T14:30:00+08:00',direction:'出库',batch:'FG-260625-07',qty:100,operator:'人员F',reference:'SH-202606-0119',note:'历史交付出库'}]:(()=>{const openingQty=qty-days.reduce((sum,_,j)=>sum+Math.round(incoming[j]*factor)-Math.round(outgoing[j]*factor),0);const batches=[{batch:'FG-260930-'+String(i+1).padStart(2,'0'),qty:openingQty}],ledger=[];days.forEach((day,j)=>{const batch='FG-'+day.replaceAll('-','').slice(2)+'-'+String(i+1).padStart(2,'0'),inQty=Math.round(incoming[j]*factor);batches.push({batch,qty:inQty});ledger.push({id:'RK-'+day.replaceAll('-','')+'-'+(i+1),time:day+'T09:'+String(10+j*3).padStart(2,'0')+':00+08:00',direction:'入库',batch,qty:inQty,operator:j%2?'人员H':'人员B',reference:'GR-'+day.replaceAll('-','')+'-'+(i+1),note:j===5?'生产计划分批完工入库':'成品完工交接入库'});let remaining=Math.round(outgoing[j]*factor),part=0;while(remaining>0){while(batches[0]?.qty===0)batches.shift();const source=batches[0],take=Math.min(source.qty,remaining);source.qty-=take;remaining-=take;ledger.push({id:'CK-'+day.replaceAll('-','')+'-'+(i+1)+'-'+(++part),time:day+'T14:'+String(20+j*2).padStart(2,'0')+':00+08:00',direction:'出库',batch:source.batch,qty:take,operator:j%2?'人员F':'人员M',reference:'SH-'+day.replaceAll('-','')+'-'+(i+1),note:part>1?'同一出库单按实际批次分别扣减':'客户订单分批交付'})}});return ledger})();return {ledgerVersion:4,sku,code:product.id,name:product.name,variant:variant.name,spec:variant.spec,unit:'件',warehouse:'成品一号仓',location,safety,capacity,price:variant.price,opening:qty-entries.reduce((s,e)=>s+(e.direction==='入库'?e.qty:-e.qty),0),entries,reservations:sku==='KF-240-A'?[{id:'RS-KF-240-A-168',orderId:'SO-202609-0168',customer:'演示单位D',qty:300,due:'2026-10-12'},{id:'RS-KF-240-A-186',orderId:'SO-202610-0186',customer:'演示单位A',qty:600,due:'2026-10-28'},{id:'RS-KF-240-A-192',orderId:'SO-202610-0192',customer:'演示单位B',qty:400,due:'2026-10-25'}]:occupied?[{id:'RS-'+sku,orderId:'SO-202609-0168',customer:'演示单位D',qty:occupied,due:'2026-10-12'}]:[],replenishDate,replenishQty,owner:'人员C',alertWork:{}}});}
function calculate(p,sales){const qty=p.opening+p.entries.reduce((s,e)=>s+(e.direction==='入库'?e.qty:-e.qty),0),occupied=p.reservations.reduce((s,r)=>s+r.qty,0),free=qty-occupied;const orders=[...seedOrders,...additionalOrders,...sales.filter(s=>![...seedOrders,...additionalOrders].some(o=>o.id===s.id))].flatMap(o=>(o.items||[{sku:o.sku,qty:o.qty}]).filter(i=>i.sku===p.sku).map(i=>({id:o.id,customer:o.customer,qty:Number(i.qty),due:o.due,status:o.status,confirmed:!['待业务审核','退回补充','待财务核验','待经理确认'].includes(o.status),reserved:p.reservations.filter(r=>r.orderId===o.id).reduce((s,r)=>s+r.qty,0)})));const need=orders.filter(o=>o.confirmed).reduce((s,o)=>s+Math.max(0,o.qty-o.reserved),0),pending=orders.filter(o=>!o.confirmed).reduce((s,o)=>s+o.qty,0),gap=Math.max(0,need-free);const earliest=orders.filter(o=>o.confirmed&&o.qty>o.reserved).map(o=>o.due).sort()[0];const last=p.entries.filter(e=>e.direction==='出库').map(e=>e.time.slice(0,10)).sort().at(-1)||'2026-06-29';const idle=Math.floor((new Date(TODAY+'T12:00:00')-new Date(last+'T12:00:00'))/86400000);const alerts=[];
 const add=(type,level,amount,title)=>{
  const legacy={'超出库存上限':'超储','呆滞库存':'呆滞'};
  const work=p.alertWork?.[type]||p.alertWork?.[legacy[type]]||{};
  const history=work.history||(work.at?[{at:work.at,state:work.state||'处理中',owner:work.owner||p.owner,deadline:work.deadline||'',note:work.note||''}]:[]);
  alerts.push({id:'YJ-'+p.sku+'-'+type,type,level,amount,title,state:['处理中','已处理'].includes(work.state)?work.state:'未处理',owner:work.owner||p.owner,deadline:work.deadline||'2026-10-15',note:work.note||'',at:work.at,history});
 };
 if(free<p.safety)add('低于安全库存','紧急',p.safety-free,'可用 '+n(free)+' 件，安全库存 '+n(p.safety)+' 件，低于 '+n(p.safety-free)+' 件');
 if(qty>p.capacity)add('超出库存上限','一般',qty-p.capacity,'现有 '+n(qty)+' 件，库存上限 '+n(p.capacity)+' 件，超出 '+n(qty-p.capacity)+' 件');
 if(idle>=90&&free>0)add('呆滞库存','一般',free,'连续 '+idle+' 天无出库，可用库存 '+n(free)+' 件');
 return {...p,qty,occupied,free,orders,need,pending,gap,earliest,idle,lastOut:last,alerts};
}

export {seed as seedStock,calculate as calculateStock};
