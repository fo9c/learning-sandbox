import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, mkdir, readFile, readdir, stat } from 'node:fs/promises';
import { basename, extname, join, relative } from 'node:path';
import { callModel } from './providers.mjs';
import { getSecret, securePath, atomicWrite, sha256 } from './security.mjs';
import { id, row, rows } from './store.mjs';
import { paths, RUNTIME_ROOT } from './paths.mjs';

const ts = () => Date.now();
const MAX_TOOL_RESULT = 192 * 1024;
const toolDefs = [
  {name:'list_files',description:'列出已授权工作区内的目录。',parameters:{type:'object',properties:{path:{type:'string',description:'相对路径，根目录用 .'},depth:{type:'integer',minimum:1,maximum:4}},required:['path']}},
  {name:'read_local_file',description:'读取已授权工作区内的 UTF-8 文本文件。',parameters:{type:'object',properties:{path:{type:'string'},maxChars:{type:'integer',maximum:180000}},required:['path']}},
  {name:'search_code',description:'在已授权工作区文本文件中搜索字符串。',parameters:{type:'object',properties:{query:{type:'string'},path:{type:'string'},maxResults:{type:'integer',maximum:100}},required:['query']}},
  {name:'write_local_file',description:'安全写入已授权工作区。覆盖已有文件前必须先读取并提供 expectedSha256；新建文件传空字符串。',parameters:{type:'object',properties:{path:{type:'string'},content:{type:'string'},expectedSha256:{type:'string'}},required:['path','content','expectedSha256']}},
  {name:'memory_search',description:'搜索用户已经启用的长期记忆。',parameters:{type:'object',properties:{query:{type:'string'}},required:['query']}},
  {name:'knowledge_search',description:'搜索本地 Markdown 知识库。',parameters:{type:'object',properties:{query:{type:'string'}},required:['query']}},
  {name:'run_skill',description:'运行一个已启用的内置 Python Skill。先根据系统提示中的可用技能选择。',parameters:{type:'object',properties:{skillId:{type:'string'},args:{type:'array',items:{type:'string'}}},required:['skillId','args']}}
];

export class AgentService {
  constructor(stores) { this.stores = stores; this.controllers = new Map(); }
  cancel(runId) { const c=this.controllers.get(runId); if (!c) return false; c.abort(new Error('用户已取消')); return true; }

  async run({ sessionId, prompt, mode='interactive', onEvent=()=>{} }) {
    const { app, agent } = this.stores;
    const session = row(app.prepare('SELECT * FROM sessions WHERE id=?'), sessionId);
    if (!session) throw Object.assign(new Error('对话不存在'), {status:404});
    const profile = session.model_profile_id ? row(app.prepare('SELECT * FROM model_profiles WHERE id=? AND enabled=1'), session.model_profile_id) : row(app.prepare('SELECT * FROM model_profiles WHERE enabled=1 ORDER BY updated_at DESC LIMIT 1'));
    if (!profile) throw Object.assign(new Error('请先在“设置”中添加并启用模型，然后为当前对话选择模型'), {status:409,code:'model_required'});
    const runId=id('run_'), controller=new AbortController(); this.controllers.set(runId,controller);
    agent.prepare(`INSERT INTO harness_runs(run_id,session_id,mode,status,workspace_grant_id,model_profile_id,created_at,updated_at,started_at) VALUES(?,?,?,?,?,?,?,?,?)`).run(runId,sessionId,mode,'running',session.workspace_grant_id,profile.id,ts(),ts(),ts());
    app.prepare('INSERT INTO messages(id,session_id,role,content,created_at) VALUES(?,?,?,?,?)').run(id('msg_'),sessionId,'user',prompt,ts());
    let seq=0;
    const emit = async (type, data={}) => {
      const payload={runId,seq:++seq,type,at:ts(),...data}; const encoded=JSON.stringify(payload);
      agent.prepare('INSERT INTO harness_run_events(run_id,seq,event_type,event_json,byte_length,created_at) VALUES(?,?,?,?,?,?)').run(runId,seq,type,encoded,Buffer.byteLength(encoded),ts());
      await onEvent(payload);
    };
    await emit('run.started',{mode,model:profile.model_name,provider:profile.provider});
    try {
      const history = rows(app.prepare('SELECT role,content,metadata_json FROM messages WHERE session_id=? ORDER BY created_at DESC LIMIT 40'),sessionId).reverse();
      const memories = rows(agent.prepare('SELECT topic,rule_text FROM long_term_memories WHERE enabled=1 ORDER BY confidence DESC,updated_at DESC LIMIT 12'));
      const skills = rows(app.prepare('SELECT id,name,description,risk_level FROM skill_registry WHERE enabled=1 ORDER BY name'));
      const system = `你是 CavalierClaw 本地智能工作台中的执行型助理。要准确、透明地完成用户任务。文件工具只能操作用户已授权工作区；修改文件前先读取以获取 sha256，禁止猜测。需要本地能力时可运行已启用 Skill。\n长期记忆：${memories.map(x=>`[${x.topic}] ${x.rule_text}`).join('\n')||'无'}\n可用技能：${skills.map(x=>`${x.id}(${x.risk_level}): ${x.description}`).join('\n')||'无'}\n${session.system_prompt||''}`;
      const messages=[{role:'system',content:system},...history.map(x=>({role:x.role,content:x.content}))];
      const key=await getSecret(profile.secret_ref);
      let finalText='';
      for(let turn=1;turn<=12;turn++) {
        if(controller.signal.aborted) throw Object.assign(new Error('运行已取消'),{code:'cancelled'});
        await emit('model.started',{turn});
        const requestSignal=AbortSignal.any([controller.signal,AbortSignal.timeout(300000)]);
        const result=await callModel(profile,key,messages,toolDefs,requestSignal);
        await emit('model.completed',{turn,hasTools:result.toolCalls.length>0,textPreview:result.text.slice(0,240)});
        if(result.text) { finalText += (finalText?'\n':'')+result.text; await emit('model.output',{text:result.text}); }
        if(!result.toolCalls.length) break;
        const compatible=['openai','ollama'].includes(profile.provider.toLowerCase());
        messages.push(compatible&&result.raw?.role ? result.raw : {role:'assistant',content:result.text||''});
        for(const call of result.toolCalls) {
          await emit('tool.authorized',{toolCallId:call.id,tool:call.name,risk:this.risk(call.name)});
          await emit('tool.started',{toolCallId:call.id,tool:call.name,input:call.args});
          let output;
          try { output=await this.executeTool({runId,call,session}); await emit('tool.completed',{toolCallId:call.id,tool:call.name,output}); }
          catch(error) { output={error:error.message,code:error.code||'tool_error'}; await emit('tool.failed',{toolCallId:call.id,tool:call.name,...output}); }
          messages.push({role:'tool',tool_call_id:call.id,name:call.name,content:JSON.stringify(output)});
        }
      }
      if(!finalText) finalText='任务执行完成。';
      app.prepare('INSERT INTO messages(id,session_id,role,content,created_at) VALUES(?,?,?,?,?)').run(id('msg_'),sessionId,'assistant',finalText,ts());
      app.prepare('UPDATE sessions SET updated_at=?,title=CASE WHEN title=? THEN ? ELSE title END WHERE id=?').run(ts(),'新对话',prompt.slice(0,28),sessionId);
      agent.prepare('UPDATE harness_runs SET status=?,updated_at=?,completed_at=? WHERE run_id=?').run('completed',ts(),ts(),runId);
      await emit('run.completed',{text:finalText});
      return {runId,text:finalText};
    } catch(error) {
      const status=error.code==='cancelled'||controller.signal.aborted?'cancelled':'failed';
      agent.prepare('UPDATE harness_runs SET status=?,error_json=?,updated_at=?,completed_at=? WHERE run_id=?').run(status,JSON.stringify({message:error.message,code:error.code||'run_error'}),ts(),ts(),runId);
      await emit(status==='cancelled'?'run.cancelled':'run.failed',{error:error.message,code:error.code||'run_error'});
      throw Object.assign(error,{runId});
    } finally { this.controllers.delete(runId); }
  }

  risk(name) { return name==='write_local_file'?'write':name==='run_skill'?'execute':'read'; }
  async executeTool({runId,call,session}) {
    const {app,agent}=this.stores; const risk=this.risk(call.name);
    const grant=session.workspace_grant_id ? row(agent.prepare('SELECT * FROM workspace_grants WHERE grant_id=? AND revoked_at IS NULL'),session.workspace_grant_id) : null;
    if(['list_files','read_local_file','search_code','write_local_file','run_skill'].includes(call.name) && !grant) throw Object.assign(new Error('当前对话没有工作区授权'),{code:'grant_required'});
    const needed=risk==='write'?'write':['execute','network'].includes(risk)?'execute':'read';
    if(grant && !grant.permissions.includes(needed)) throw Object.assign(new Error(`工作区未授予 ${needed} 权限`),{code:'permission_denied'});
    const operationId=id('op_'),inputDigest=sha256(JSON.stringify(call.args)),scope=grant?.scope_digest||sha256('internal');
    agent.prepare(`INSERT INTO tool_operations(operation_id,source_run_id,tool_call_id,tool_name,tool_version,risk_level,replay_policy,workspace_grant_id,scope_digest,canonical_input_digest,state,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(operationId,runId,call.id,call.name,'1.0.0',risk,risk==='read'?'safe':'never',grant?.grant_id||null,scope,inputDigest,'in_progress',ts(),ts());
    try {
      let result;
      if(call.name==='list_files') result=await this.listFiles(grant.root_canonical,call.args.path,call.args.depth||2);
      else if(call.name==='read_local_file') result=await this.readFile(grant.root_canonical,call.args.path,call.args.maxChars);
      else if(call.name==='search_code') result=await this.searchCode(grant.root_canonical,call.args);
      else if(call.name==='write_local_file') result=await this.writeFile(grant.root_canonical,call.args);
      else if(call.name==='memory_search') result=this.searchMemory(call.args.query);
      else if(call.name==='knowledge_search') result=await this.searchKnowledge(call.args.query);
      else if(call.name==='run_skill') result=await this.runSkill(call.args,grant,runId);
      else throw new Error(`未知工具: ${call.name}`);
      const clipped=JSON.stringify(result).slice(0,MAX_TOOL_RESULT); const clean=JSON.parse(clipped.endsWith('}')||clipped.endsWith(']')?clipped:JSON.stringify({truncated:true,preview:clipped}));
      agent.prepare('UPDATE tool_operations SET state=?,outcome_json=?,updated_at=? WHERE operation_id=?').run('known',JSON.stringify(clean),ts(),operationId);
      return {...clean,operationId};
    } catch(error) { agent.prepare('UPDATE tool_operations SET state=?,outcome_json=?,updated_at=? WHERE operation_id=?').run('known',JSON.stringify({error:error.message}),ts(),operationId); throw error; }
  }
  async listFiles(root,input,depth) {
    const start=await securePath(root,input||'.'); const out=[];
    const walk=async(dir,left)=>{ for(const e of await readdir(dir,{withFileTypes:true})){ if(['.git','node_modules'].includes(e.name)) continue; const p=join(dir,e.name); out.push({path:relative(root,p),type:e.isDirectory()?'directory':'file'}); if(e.isDirectory()&&left>1&&out.length<500) await walk(p,left-1); if(out.length>=500) break; }};
    await walk(start,Math.max(1,Math.min(depth,4))); return {entries:out,truncated:out.length>=500};
  }
  async readFile(root,input,maxChars=180000) { const p=await securePath(root,input); const content=(await readFile(p,'utf8')).slice(0,maxChars||180000); return {path:input,content,sha256:sha256(await readFile(p)),truncated:content.length===(maxChars||180000)}; }
  async searchCode(root,args) {
    const start=await securePath(root,args.path||'.'); const results=[],needle=String(args.query).toLowerCase(),max=Math.min(args.maxResults||50,100);
    const walk=async dir=>{ for(const e of await readdir(dir,{withFileTypes:true})){ if(results.length>=max)return;if(['.git','node_modules','dist','build'].includes(e.name))continue;const p=join(dir,e.name);if(e.isDirectory())await walk(p);else{try{if((await stat(p)).size>1e6)continue;const lines=(await readFile(p,'utf8')).split(/\r?\n/);lines.forEach((line,i)=>{if(results.length<max&&line.toLowerCase().includes(needle))results.push({path:relative(root,p),line:i+1,text:line.trim().slice(0,300)})});}catch{}}}}; await walk(start);return{query:args.query,results};
  }
  async writeFile(root,args) { const p=await securePath(root,args.path,true); let current=''; try{current=sha256(await readFile(p));}catch{} if(current!==String(args.expectedSha256||'')) throw Object.assign(new Error('文件已变化或 expectedSha256 不匹配，已拒绝覆盖'),{code:'sha_conflict'}); await atomicWrite(p,String(args.content)); return{path:args.path,sha256:sha256(String(args.content)),bytes:Buffer.byteLength(String(args.content))}; }
  searchMemory(query) { const q=`%${query}%`; return {results:rows(this.stores.agent.prepare('SELECT id,topic,rule_text,confidence,scope_key FROM long_term_memories WHERE enabled=1 AND (topic LIKE ? OR rule_text LIKE ?) ORDER BY confidence DESC LIMIT 20'),q,q)}; }
  async searchKnowledge(query) { const results=[];for(const e of await readdir(paths.vault,{withFileTypes:true})){if(!e.isFile()||extname(e.name)!=='.md')continue;const text=await readFile(join(paths.vault,e.name),'utf8');const i=text.toLowerCase().indexOf(String(query).toLowerCase());if(i>=0)results.push({name:e.name,excerpt:text.slice(Math.max(0,i-100),i+300)});}return{results}; }
  async runSkill(args,grant,runId) {
    const skill=row(this.stores.app.prepare('SELECT * FROM skill_registry WHERE id=? AND enabled=1'),args.skillId); if(!skill)throw new Error('技能不存在或已停用');
    if(skill.risk_level==='write' && (!grant||!grant.permissions.includes('write')))throw new Error('技能需要工作区写权限');
    const executable=process.platform==='win32'?paths.pythonWin:'python3'; const script=join(paths.skills,basename(skill.entrypoint)); await access(script);await verifyRuntimeFile(script);if(process.platform==='win32')await verifyRuntimeFile(paths.pythonWin);
    const artifactDir=join(paths.artifacts,runId);await mkdir(artifactDir,{recursive:true});
    return new Promise((resolve,reject)=>{const child=spawn(executable,[script,...(Array.isArray(args.args)?args.args.map(String):[])],{cwd:grant?.root_canonical||artifactDir,env:{...process.env,CAVALIER_DATA_ROOT:paths.runtimeHome,PYTHONUTF8:'1',PLAYWRIGHT_BROWSERS_PATH:join(paths.pythonWin,'..','ms-playwright')},windowsHide:true});let stdout='',stderr='';const timer=setTimeout(()=>{child.kill();reject(new Error('技能运行超时'));},120000);child.stdout.on('data',d=>{stdout+=d;if(stdout.length>2e6)child.kill()});child.stderr.on('data',d=>stderr+=d);child.on('error',reject);child.on('close',code=>{clearTimeout(timer);const out={code,stdout:stdout.slice(0,MAX_TOOL_RESULT),stderr:stderr.slice(0,20000)};if(code===0)resolve(out);else reject(Object.assign(new Error(stderr||`技能退出码 ${code}`),{result:out}));});});
  }
}

async function verifyRuntimeFile(file){
  let manifest;try{manifest=JSON.parse(await readFile(paths.runtimeManifest,'utf8'));}catch{throw Object.assign(new Error('运行时清单缺失，已拒绝执行子进程'),{code:'runtime_manifest_missing'});}
  const rel=relative(RUNTIME_ROOT,file).replaceAll('\\','/'),expected=manifest.files?.[rel];if(!expected)throw Object.assign(new Error(`运行时清单未登记: ${rel}`),{code:'runtime_untrusted'});
  const actual=sha256(await readFile(file));if(actual!==expected.sha256)throw Object.assign(new Error(`运行时完整性校验失败: ${rel}`),{code:'runtime_integrity'});
}
