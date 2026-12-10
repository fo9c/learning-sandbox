import {existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';

const migrationKey='customerTagsToNotesV1';

// The backup and audit preserve the original wording; only the live field is retired.
export function migrateCustomerNotes(store,backupDir){
 if(store.db.prepare('SELECT value FROM meta WHERE key=?').get(migrationKey))return;
 mkdirSync(backupDir,{recursive:true});
 let stamp=Date.now(),backup=join(backupDir,`chengjian-${stamp}.sqlite`);
 while(existsSync(backup))backup=join(backupDir,`chengjian-${++stamp}.sqlite`);
 store.db.exec(`VACUUM INTO '${backup.replaceAll("'","''")}'`);
 const at=new Date().toISOString();
 store.transaction(()=>{
  let count=0;
  for(const old of store.all('customers')){
   if(!Object.hasOwn(old,'tags'))continue;
   const values=Array.isArray(old.tags)?old.tags:old.tags==null?[]:[old.tags];
   const tags=[...new Set(values.map(value=>typeof value==='string'?value.trim():JSON.stringify(value)).filter(Boolean))];
   const originalNotes=typeof old.notes==='string'?old.notes:old.notes==null?'':JSON.stringify(old.notes);
   const missing=tags.filter(tag=>!originalNotes.includes(tag));
   const next={...old,version:(Number(old.version)||0)+1,updatedAt:at,updatedBy:'system'};
   if(missing.length)next.notes=originalNotes+(originalNotes&&!originalNotes.endsWith('\n')?'\n':'')+'补充信息：'+missing.join('、');
   delete next.tags;
   store.put('customers',next);
   store.audit({actor:'系统',actorId:'system',at,module:'customers',action:'标签归入备注',object:old.name||old.id,result:'成功',changes:{tags:{before:old.tags,after:null},notes:{before:old.notes??null,after:next.notes??null},version:{before:old.version??null,after:next.version}},recordId:old.id});
   count++;
  }
  store.db.prepare('INSERT INTO meta VALUES(?,?)').run(migrationKey,JSON.stringify({at,backup,count}));
  store.audit({actor:'系统',actorId:'system',at,module:'system',action:'客户资料简化',object:'客户标签归入备注',result:'成功',changes:{backup:{after:backup},records:{after:count}}});
 });
}
