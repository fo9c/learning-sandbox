import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {businessInformationIssues} from '../server/business.mjs';

// Read directly instead of createStore/createApp: those entry points initialize
// and migrate data. Auditing must not change the database or business records.
export function auditBusinessRecords(file=resolve('data/chengjian.sqlite')) {
 const database=resolve(file),db=new DatabaseSync(database,{readOnly:true});
 try {
  const cache=new Map();
  const all=module=>{
   if(!cache.has(module))cache.set(module,db.prepare('SELECT payload FROM records WHERE module=? ORDER BY id').all(module).map(row=>JSON.parse(row.payload)));
   return cache.get(module);
  };
  const store={all,get:(module,id)=>all(module).find(record=>record.id===id)||null};
  const purchases=all('purchases');
  const records=all('business').map(record=>({
   id:record.id,
   status:record.status,
   deleted:Boolean(record.deletedAt),
   dataIssues:businessInformationIssues(store,record,{requireDeal:['履约中','已完成'].includes(record.status)}),
   nextDataIssues:businessInformationIssues(store,record,{requireDeal:['报价中','履约中'].includes(record.status)}),
   activePurchaseLocks:purchases.filter(purchase=>!purchase.deletedAt&&!['已取消','已完成'].includes(purchase.status)&&(record.legacySources||[]).some(source=>source.module==='sales'&&source.id===purchase.saleId)).map(purchase=>({id:purchase.id,status:purchase.status}))
  }));
  const active=records.filter(record=>!record.deleted);
  return {
   generatedAt:new Date().toISOString(),
   database,
   readOnly:true,
   summary:{total:records.length,active:active.length,currentIssues:active.filter(record=>Object.keys(record.dataIssues).length).length,nextStageNeedsInformation:active.filter(record=>Object.keys(record.nextDataIssues).length).length,activePurchaseLocks:active.filter(record=>record.activePurchaseLocks.length).length},
   records
  };
 } finally {db.close();}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
 try {
  const args=process.argv.slice(2);
  if(args.includes('--help')||args.includes('-h')) {
   console.log('Usage: node scripts/audit-business-records.mjs [--file <database.sqlite> | <database.sqlite>]');
  } else {
   let file;
   if(!args.length)file=resolve('data/chengjian.sqlite');
   else if(args.length===2&&args[0]==='--file'&&!args[1].startsWith('-'))file=args[1];
   else if(args.length===1&&!args[0].startsWith('-'))file=args[0];
   else throw new Error('请指定 --file <database.sqlite>，或仅传入数据库路径');
   console.log(JSON.stringify(auditBusinessRecords(file),null,2));
  }
 } catch(error) {
  console.error(JSON.stringify({error:error.message,readOnly:true}));
  process.exitCode=1;
 }
}
