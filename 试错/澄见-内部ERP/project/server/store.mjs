import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {seed} from './seed.mjs';
export function createStore(file=resolve('data/chengjian.sqlite')){
 mkdirSync(dirname(file),{recursive:true});const db=new DatabaseSync(file);db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS records(module TEXT,id TEXT,payload TEXT,PRIMARY KEY(module,id)); CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT,payload TEXT); CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT);');
 const all=(m)=>db.prepare('SELECT payload FROM records WHERE module=?').all(m).map(r=>JSON.parse(r.payload));
 const get=(m,id)=>{const r=db.prepare('SELECT payload FROM records WHERE module=? AND id=?').get(m,id);return r?JSON.parse(r.payload):null};
 const put=(m,r)=>db.prepare('INSERT INTO records(module,id,payload) VALUES(?,?,?) ON CONFLICT(module,id) DO UPDATE SET payload=excluded.payload').run(m,r.id,JSON.stringify(r));
 const audit=r=>db.prepare('INSERT INTO audit(payload) VALUES(?)').run(JSON.stringify(r));
 if(!db.prepare("SELECT value FROM meta WHERE key='schemaVersion'").get()){
  db.exec('BEGIN');try{for(const [m,rs] of Object.entries(seed()))for(const r of rs)put(m,r);db.prepare('INSERT INTO meta VALUES(?,?)').run('schemaVersion','1');audit({actorId:'u1',actor:'林知夏',department:'澄见商贸',at:new Date().toISOString(),module:'system',action:'初始化',object:'演示工作区',result:'成功',changes:{说明:{after:'初始化演示资料，非真实经营数据'}},ip:'127.0.0.1'});db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}
 }
 return {db,file,all,get,put,audit,logs:()=>db.prepare('SELECT id,payload FROM audit ORDER BY id DESC LIMIT 2000').all().map(r=>({...JSON.parse(r.payload),id:r.id})),transaction(fn){db.exec('BEGIN');try{const value=fn();db.exec('COMMIT');return value}catch(e){db.exec('ROLLBACK');throw e}}};
}
