import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { createStores } from '../src/store.mjs';
import { putSecret } from '../src/security.mjs';
import { ensureLayout } from '../src/paths.mjs';

const csvPath=process.argv[2];
if(!csvPath)throw new Error('Usage: node scripts/import-qwen-key.mjs <workspace-api-key.csv> [model-name]');
const requestedModel=process.argv[3]||'qwen3.5-flash';

function parseLine(line){const fields=[];let value='',quoted=false;for(let i=0;i<line.length;i++){const char=line[i];if(char==='"'){if(quoted&&line[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}else if(char===','&&!quoted){fields.push(value.trim());value='';}else value+=char;}fields.push(value.trim());return fields.map(v=>v.replace(/^"|"$/g,''));}
function normalizedBase(config){const candidates=[config.openAiCompatible,config.dashScope,config.apiHost].filter(Boolean);let url=candidates.find(v=>/^https?:\/\//i.test(v)&&/compatible|\/v1/i.test(v))||candidates.find(v=>/^https?:\/\//i.test(v));if(!url)return'https://dashscope.aliyuncs.com/compatible-mode/v1';url=url.replace(/\/+$/,'').replace(/\/chat\/completions$/,'');return url;}

await ensureLayout();
const raw=(await readFile(csvPath,'utf8')).replace(/^\uFEFF/,'');
const config={};
for(const line of raw.split(/\r?\n/).filter(Boolean)){const [key,...rest]=parseLine(line);if(key)config[key]=rest.join(',').trim();}
if(!config.apiKey||config.apiKey.length<20)throw new Error('CSV 中没有找到有效的 apiKey');
const baseUrl=normalizedBase(config),profileId='model_qwen_flash',secretRef=`secret_${profileId}`;
await putSecret(secretRef,config.apiKey);
const stores=createStores(),stamp=Date.now();
try{
  stores.app.prepare(`INSERT INTO model_profiles(id,name,provider,base_url,model_name,secret_ref,enabled,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,provider=excluded.provider,base_url=excluded.base_url,model_name=excluded.model_name,secret_ref=excluded.secret_ref,enabled=1,updated_at=excluded.updated_at`).run(profileId,'Qwen 3.5 Flash（百炼）','openai',baseUrl,requestedModel,secretRef,1,stamp,stamp);
  const session=stores.app.prepare('SELECT id FROM sessions ORDER BY updated_at DESC LIMIT 1').get();
  if(!session)throw new Error('没有可绑定的默认对话');
  stores.app.prepare('UPDATE sessions SET model_profile_id=?,workspace_grant_id=COALESCE(workspace_grant_id,?),updated_at=? WHERE id=?').run(profileId,'grant_portable_workspace',stamp,session.id);
  const steps=JSON.stringify([{type:'prompt',sessionId:session.id,prompt:'请检查默认便携工作区中的文件，读取 README.md，并用中文给出：1）内容摘要；2）当前可以直接使用的能力；3）一个下一步改进建议。不要修改文件。'}]);
  stores.app.prepare(`INSERT INTO workflows(id,name,description,steps_json,enabled,created_at,updated_at) VALUES(?,?,?,?,1,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,steps_json=excluded.steps_json,enabled=1,updated_at=excluded.updated_at`).run('wf_workspace_check','默认工作区快速体检','使用 Qwen 读取默认工作区并输出摘要和改进建议。',steps,stamp,stamp);
  console.log(JSON.stringify({ok:true,profileId,modelName:requestedModel,endpointHost:new URL(baseUrl).host,sessionId:session.id,workflowId:'wf_workspace_check',source:basename(csvPath),keyImported:true}));
}finally{stores.close();}
