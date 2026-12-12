export const DAY='2026-10-07';
const companies=['演示单位A','演示单位B','演示单位C','演示单位D','演示单位E','演示单位F'];
const products=[['KF-240-A','精密组件','标准型',128],['KF-180-L','连接件','弯角连接',89],['KF-320-N','密封总成','常规密封',260],['KF-260-B','支撑总成','重载支撑',168]];
export const salesExamples=Array.from({length:14},(_,i)=>{const [sku,product,variant,price]=products[i%4],qty=[400,600,300,500,800,1000,1200][i%7],status=['履约中','待业务审核','履约中','已完成','退回补充','履约中','待业务审核'][i%7];return {id:'SO-202610-'+String(186+i).padStart(4,'0'),customer:companies[i%6],sku,product,variant,qty,price,amount:qty*price,due:'2026-10-'+String(12+i).padStart(2,'0'),owner:['人员N','人员K','人员E'][i%3],status,progress:status==='已完成'?100:status==='履约中'?[25,60,80][i%3]:0}});
salesExamples.push({id:'SO-202610-0201',customer:companies[0],sku:'KF-240-A',product:'精密组件',variant:'标准型',qty:1000,price:128,amount:128000,due:'2026-10-28',owner:'人员N',status:'待收款审核',progress:10},{id:'SO-202610-0202',customer:companies[1],sku:'KF-240-A',product:'精密组件',variant:'标准型',qty:600,price:128,amount:76800,due:'2026-10-14',owner:'人员K',status:'待发货',progress:90});
export const orderRows=created=>[...created.map(o=>({...o,progress:0})),...salesExamples.filter(o=>!created.some(x=>x.id===o.id))];
export const productionRows=docs=>docs.map(d=>{const done=d.completed??0,category=done>=d.qty?'已完成':(d.plan.finish<DAY||d.plan.finish>d.due)?'延期':d.urgent?'紧急':'正常';return {...d,completed:done,category,progress:Math.round(done/d.qty*100),today:d.today??0,product:'精密组件',sku:'KF-240-A',variant:'标准型'}});

const replaceExample=o=>{const i=salesExamples.findIndex(x=>x.id===o.id);if(i>=0)salesExamples[i]=o;else salesExamples.push(o)};
replaceExample({id:'SO-202610-0186',customer:companies[0],sku:'KF-240-A / KF-180-L',product:'精密组件 / 连接件',variant:'标准型 / 弯角连接',qty:1500,amount:170000,due:'2026-10-28',owner:'人员N',status:'履约中',progress:25});
replaceExample({id:'SO-202610-0184',customer:companies[2],sku:'KF-320-N / KF-260-B',product:'密封总成 / 支撑总成',variant:'常规密封 / 重载支撑',qty:950,amount:214800,due:'2026-10-16',owner:'人员N',status:'履约中',progress:35});
replaceExample({id:'SO-202609-0168',customer:companies[3],sku:'多个库存子型号',product:'现货商品分批交付',variant:'按订单明细',qty:1500,amount:201700,due:'2026-10-12',owner:'人员E',status:'履约中',progress:80});
replaceExample({id:'SO-202610-0192',customer:companies[1],sku:'KF-240-A',product:'精密组件',variant:'标准型',qty:400,amount:51200,due:'2026-10-25',owner:'人员K',status:'履约中',progress:50});
replaceExample({id:'SO-202610-0193',customer:companies[4],sku:'KF-240-A',product:'精密组件',variant:'标准型',qty:250,amount:32000,due:'2026-10-30',owner:'人员N',status:'待业务审核',progress:0});
for(let i=1;i<12;i+=2){const qty=[300,400,500][i%3],completed=i===3?qty:[80,180,240,300][i%4];salesExamples.push({id:'SO-202610-'+String(214+i).padStart(4,'0'),customer:companies[0],sku:'KF-240-A',product:'精密组件',variant:'标准型',qty,amount:qty*128,due:'2026-10-'+String(9+i).padStart(2,'0'),owner:'人员N',status:'履约中',progress:Math.round(completed/qty*80)})}
