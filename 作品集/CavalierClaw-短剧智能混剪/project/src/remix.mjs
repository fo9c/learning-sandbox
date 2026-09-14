import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { spawn } from 'node:child_process';
import { mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { callModel } from './providers.mjs';
import { getSecret } from './security.mjs';
import { id, row, rows } from './store.mjs';
import { APP_ROOT, DATA_ROOT, paths } from './paths.mjs';

const now=()=>Date.now();
const mediaExt=new Set(['.mp4','.mov','.mkv','.avi','.webm','.m4v']);
const imageExt=new Set(['.png','.jpg','.jpeg','.webp']);
const overlayExt=new Set([...mediaExt,...imageExt,'.gif']);
const audioExt=new Set(['.mp3','.wav','.m4a','.aac','.flac','.ogg']);
const librarySpec={
  inputs:{folder:'inputs/real',extensions:mediaExt,label:'原始短剧'},
  backgrounds:{folder:'backgrounds/real',extensions:mediaExt,label:'底层背景'},
  overlays:{folder:'overlays/stickers',extensions:overlayExt,label:'顶层贴纸'},
  music:{folder:'music/real',extensions:audioExt,label:'音频素材'}
};
const clamp=(value,min,max)=>{const numeric=Number(value);return Math.max(min,Math.min(Number.isFinite(numeric)?numeric:min,max));};
const normalizeColor=(value,fallback)=>{const text=String(value||'').trim();return/^#[0-9a-f]{6}$/i.test(text)?text.toLowerCase():fallback;};
const titleStyleDefaults={color:'#ffffff',strokeColor:'#11181b',strokeWidth:4,shadowEnabled:true,shadowColor:'#000000',shadowOpacity:.72,shadowBlur:6,shadowOffsetX:0,shadowOffsetY:3,backgroundEnabled:false,backgroundColor:'#000000',backgroundOpacity:.55,backgroundRadius:10,paddingX:14,paddingY:7};

function mediaTool(name){
  if(process.platform==='win32')return name==='ffmpeg'?paths.ffmpegWin:paths.ffprobeWin;
  return name;
}

function runCommand(exe,args,{cwd,signal,timeout=180000}={}){
  return new Promise((resolveCommand,reject)=>{
    const child=spawn(exe,args,{cwd,signal,windowsHide:true});let stdout='',stderr='';
    const timer=setTimeout(()=>child.kill('SIGTERM'),timeout);
    child.stdout?.on('data',chunk=>stdout=(stdout+chunk).slice(-2_000_000));
    child.stderr?.on('data',chunk=>stderr=(stderr+chunk).slice(-80_000));
    child.on('error',error=>{clearTimeout(timer);reject(error);});
    child.on('close',code=>{clearTimeout(timer);if(code===0)resolveCommand({stdout,stderr});else reject(new Error(stderr||`${basename(exe)} 退出码 ${code}`));});
  });
}

async function fileSha256(file){
  return new Promise((resolveHash,reject)=>{const hash=createHash('sha256'),stream=createReadStream(file);stream.on('data',chunk=>hash.update(chunk));stream.on('error',reject);stream.on('end',()=>resolveHash(hash.digest('hex')));});
}

function publicAsset(asset){return asset?{id:asset.id,path:asset.path,sha256:asset.sha256,kind:asset.kind}:null;}

export class RemixService {
  constructor(stores){this.stores=stores;this.processes=new Map();}

  async templates(){
    const result=[];
    for(const entry of await readdir(paths.remixTemplates,{withFileTypes:true})){
      if(!entry.isFile()||extname(entry.name)!=='.json')continue;
      try{result.push({...JSON.parse(await readFile(join(paths.remixTemplates,entry.name),'utf8')),file:entry.name});}catch{}
    }
    return result;
  }

  async saveTemplate(input={}){
    const templates=await this.templates(),requestedId=String(input.id||''),base=templates.find(item=>item.id===String(input.baseId||requestedId))||templates.find(item=>item.id==='drama-dedup-v1')||templates[0];if(!base)throw Object.assign(new Error('没有可继承的基础模板'),{status:409});
    const templateId=requestedId||id('template_'),safeId=templateId.replace(/[^a-zA-Z0-9_-]/g,'');if(!safeId||safeId!==templateId)throw Object.assign(new Error('模板 ID 无效'),{status:400});
    const canvas={width:1080,height:1920,fps:Math.round(clamp(input.canvas?.fps||base.canvas?.fps||30,15,60))},sourceLayers=Array.isArray(input.layers)?input.layers:[],baseTitle=base.title||{},normalized=sourceLayers.map((layer,index)=>{const type=String(layer.type||''),width=Math.round(clamp(layer.width,32,canvas.width)),height=Math.round(clamp(layer.height,32,canvas.height)),x=Math.round(clamp(layer.x,0,canvas.width-width)),y=Math.round(clamp(layer.y,0,canvas.height-height)),titleStyle=type==='title'?{color:normalizeColor(layer.color,normalizeColor(baseTitle.color,titleStyleDefaults.color)),strokeColor:normalizeColor(layer.strokeColor,normalizeColor(baseTitle.strokeColor,titleStyleDefaults.strokeColor)),strokeWidth:Math.round(clamp(layer.strokeWidth??baseTitle.strokeWidth??titleStyleDefaults.strokeWidth,0,18)),shadowEnabled:layer.shadowEnabled===undefined?(baseTitle.shadowEnabled===undefined?titleStyleDefaults.shadowEnabled:Boolean(baseTitle.shadowEnabled)):Boolean(layer.shadowEnabled),shadowColor:normalizeColor(layer.shadowColor,normalizeColor(baseTitle.shadowColor,titleStyleDefaults.shadowColor)),shadowOpacity:clamp(layer.shadowOpacity??baseTitle.shadowOpacity??titleStyleDefaults.shadowOpacity,0,1),shadowBlur:Math.round(clamp(layer.shadowBlur??baseTitle.shadowBlur??titleStyleDefaults.shadowBlur,0,30)),shadowOffsetX:Math.round(clamp(layer.shadowOffsetX??baseTitle.shadowOffsetX??titleStyleDefaults.shadowOffsetX,-60,60)),shadowOffsetY:Math.round(clamp(layer.shadowOffsetY??baseTitle.shadowOffsetY??titleStyleDefaults.shadowOffsetY,-60,60)),backgroundEnabled:layer.backgroundEnabled===undefined?(baseTitle.backgroundEnabled===undefined?titleStyleDefaults.backgroundEnabled:Boolean(baseTitle.backgroundEnabled)):Boolean(layer.backgroundEnabled),backgroundColor:normalizeColor(layer.backgroundColor,normalizeColor(baseTitle.backgroundColor,titleStyleDefaults.backgroundColor)),backgroundOpacity:clamp(layer.backgroundOpacity??baseTitle.backgroundOpacity??titleStyleDefaults.backgroundOpacity,0,1),backgroundRadius:Math.round(clamp(layer.backgroundRadius??baseTitle.backgroundRadius??titleStyleDefaults.backgroundRadius,0,48)),paddingX:Math.round(clamp(layer.paddingX??baseTitle.paddingX??titleStyleDefaults.paddingX,0,80)),paddingY:Math.round(clamp(layer.paddingY??baseTitle.paddingY??titleStyleDefaults.paddingY,0,48))}:{};return{id:String(layer.id||`${type}-${index+1}`).replace(/[^a-zA-Z0-9_-]/g,'').slice(0,60),type,label:String(layer.label||type).slice(0,40),x,y,width,height,text:type==='title'?String(layer.text||'').slice(0,160):undefined,fontSize:type==='title'?Math.round(clamp(layer.fontSize||baseTitle.fontSize||64,16,160)):undefined,...titleStyle};}),background=normalized.find(layer=>layer.type==='background')||{id:'background',type:'background',label:'底层背景',x:0,y:0,width:1080,height:1920},main=normalized.find(layer=>layer.type==='main');
    if(!main)throw Object.assign(new Error('模板必须包含原始短剧内容层'),{status:400});background.x=0;background.y=0;background.width=1080;background.height=1920;
    const title=normalized.find(layer=>layer.type==='title'),stickers=normalized.filter(layer=>layer.type==='sticker').slice(0,8),layers=[background,main,...stickers,...(title?[title]:[])],existing=templates.find(item=>item.id===templateId),file=existing?.file||`${templateId}.json`;
    const template={...base,schemaVersion:2,id:templateId,name:String(input.name||'短剧去重模板').trim().slice(0,80)||'短剧去重模板',description:String(input.description||'可视化编辑的短剧去重分层模板。').slice(0,240),canvas,main:{...(base.main||{}),x:main.x,y:main.y,width:main.width,height:main.height,fit:'contain'},overlay:{...(base.overlay||{}),mode:'stickers',count:stickers.length,size:stickers[0]?.width||180,positions:stickers.map(layer=>({x:layer.x,y:layer.y,width:layer.width,height:layer.height}))},title:{...(base.title||{}),...(title||{}),defaultText:title?.text||'',x:title?.x??0,y:title?.y??0,width:title?.width||canvas.width,height:title?.height||112,fontSize:title?.fontSize||base.title?.fontSize||64},editor:{origin:'top-left',layers}};
    delete template.file;const target=join(paths.remixTemplates,file),temporary=join(paths.tmp,`${templateId}-${Date.now()}.json`);await writeFile(temporary,JSON.stringify(template,null,2));if(process.platform==='win32')await rm(target,{force:true});await rename(temporary,target);return{...template,file};
  }

  async library(){
    const config=await this.libraryConfig(),inputs=await this.filesUnder(config.folders.inputs.full,mediaExt),backgrounds=await this.filesUnder(config.folders.backgrounds.full,mediaExt),overlays=await this.filesUnder(config.folders.overlays.full,overlayExt),music=await this.filesUnder(config.folders.music.full,audioExt);
    return{inputs,backgrounds,overlays,music,production:{backgrounds,overlays,music},config:this.publicLibraryConfig(config)};
  }

  preferredCollection(files,parent,folder){const marker=new RegExp(`[\\\\/]${parent}[\\\\/]${folder}[\\\\/]`,'i'),matched=files.filter(file=>marker.test(file));return matched.length?matched:files;}

  publicLibraryConfig(config){return{folders:Object.fromEntries(Object.entries(config.folders).map(([key,value])=>[key,value.display])),absoluteFolders:Object.fromEntries(Object.entries(config.folders).map(([key,value])=>[key,value.full])),randomMatch:config.randomMatch};}

  async libraryConfig(){
    const record=this.stores.app.prepare('SELECT value_json FROM settings WHERE key=?').get('remix_library');let stored={};try{stored=record?JSON.parse(record.value_json):{};}catch{}
    const folders={},randomMatch={};for(const [key,spec] of Object.entries(librarySpec)){folders[key]=await this.resolveLibraryFolder(stored.folders?.[key]||spec.folder,spec.folder);randomMatch[key]=stored.randomMatch?.[key]!==false;}
    return{folders,randomMatch};
  }

  async resolveLibraryFolder(value,fallback,strict=false){
    const normalize=input=>String(input||'').trim().replaceAll('\\','/').replace(/^\.\//,'').replace(/^data\/remix\//i,''),relativeName=normalize(value)||fallback,full=resolve(paths.remix,relativeName),rel=relative(paths.remix,full);
    if(!rel||rel.startsWith('..')||isAbsolute(rel)){if(strict)throw Object.assign(new Error('素材目录必须位于 data/remix 内部'),{status:400});return this.resolveLibraryFolder(fallback,fallback,true);}
    await mkdir(full,{recursive:true});const baseReal=await realpath(paths.remix),folderReal=await realpath(full),realRelative=relative(baseReal,folderReal);
    if(realRelative.startsWith('..')||isAbsolute(realRelative)){if(strict)throw Object.assign(new Error('素材目录不能通过符号链接越出项目'),{status:400});return this.resolveLibraryFolder(fallback,fallback,true);}
    const portable=rel.split(sep).join('/');return{relative:portable,full:folderReal,display:`data/remix/${portable}`};
  }

  async saveLibraryConfig(input={}){
    const folders={},randomMatch={};for(const [key,spec] of Object.entries(librarySpec)){const folder=await this.resolveLibraryFolder(input.folders?.[key]||spec.folder,spec.folder,true);folders[key]=folder.relative;randomMatch[key]=input.randomMatch?.[key]!==false;}
    const value={folders,randomMatch};this.stores.app.prepare('INSERT INTO settings(key,value_json,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at').run('remix_library',JSON.stringify(value),now());return this.publicLibraryConfig(await this.libraryConfig());
  }

  async importAsset(kind,fileName,readable){
    const spec=librarySpec[kind];if(!spec)throw Object.assign(new Error('未知素材类型'),{status:400});
    const clean=basename(String(fileName||'')).replace(/[^\p{L}\p{N}_. -]/gu,'_'),extension=extname(clean).toLowerCase();if(!clean||!spec.extensions.has(extension))throw Object.assign(new Error(`${spec.label}不支持 ${extension||'无扩展名'} 文件`),{status:415});
    const config=await this.libraryConfig(),folder=config.folders[kind].full,stem=basename(clean,extension).slice(0,120)||'material';let destination=join(folder,`${stem}${extension}`),index=2;while(await this.fileExists(destination)){destination=join(folder,`${stem}-${index}${extension}`);index++;}
    const temporary=join(paths.tmp,`${id('material_')}${extension}`);try{await pipeline(readable,createWriteStream(temporary,{flags:'wx'}));await rename(temporary,destination);}catch(error){await rm(temporary,{force:true}).catch(()=>{});throw error;}
    const info=await stat(destination);return{kind,name:basename(destination),path:destination,bytes:info.size};
  }

  async fileExists(path){try{await stat(path);return true;}catch{return false;}}

  async libraryAsset(requested){const base=await realpath(paths.remix),file=await realpath(String(requested||'')),rel=relative(base,file);if(!rel||rel.startsWith('..')||isAbsolute(rel))throw Object.assign(new Error('只能预览项目内素材'),{status:403});const info=await stat(file);if(!info.isFile())throw Object.assign(new Error('素材文件不存在'),{status:404});return file;}

  async filesUnder(folder,extensions){
    const found=[];
    const walk=async dir=>{for(const entry of await readdir(dir,{withFileTypes:true})){const full=join(dir,entry.name);if(entry.isDirectory())await walk(full);else if(entry.isFile()&&extensions.has(extname(entry.name).toLowerCase()))found.push(full);}};
    await walk(folder);return found.sort();
  }

  jobs(limit=100){return rows(this.stores.remix.prepare('SELECT * FROM remix_jobs ORDER BY created_at DESC LIMIT ?'),Math.min(Number(limit)||100,500));}
  get(jobId){const job=row(this.stores.remix.prepare('SELECT * FROM remix_jobs WHERE id=?'),jobId);if(!job)return null;job.events=rows(this.stores.remix.prepare('SELECT * FROM remix_job_events WHERE job_id=? ORDER BY seq'),jobId);return job;}
  async analyses(limit=100){
    await mkdir(paths.remixAnalyses,{recursive:true});
    const entries=await readdir(paths.remixAnalyses,{withFileTypes:true}),result=[];
    for(const entry of entries){
      if(!entry.isDirectory()||!entry.name.startsWith('analysis_'))continue;
      try{
        const file=join(paths.remixAnalyses,entry.name,'highlight-index.json'),value=JSON.parse(await readFile(file,'utf8'));
        result.push(value);
      }catch{}
    }
    return result.sort((a,b)=>Number(b.createdAt||0)-Number(a.createdAt||0)).slice(0,Math.min(Number(limit)||100,500));
  }
  async analysis(analysisId){
    const safe=String(analysisId||'').replace(/[^a-zA-Z0-9_-]/g,'');
    if(!safe||safe!==String(analysisId||''))return null;
    try{return JSON.parse(await readFile(join(paths.remixAnalyses,safe,'highlight-index.json'),'utf8'));}catch{return null;}
  }
  materials(){return rows(this.stores.remix.prepare('SELECT * FROM material_assets ORDER BY kind,last_used_at DESC,path'));}
  assemblies(limit=100){return rows(this.stores.remix.prepare('SELECT * FROM remix_assemblies ORDER BY updated_at DESC LIMIT ?'),Math.min(Number(limit)||100,500));}
  assembly(assemblyId){return row(this.stores.remix.prepare('SELECT * FROM remix_assemblies WHERE id=?'),assemblyId);}
  cancel(jobId){const control=this.processes.get(jobId);if(!control)return false;control.controller.abort();control.child?.kill('SIGTERM');return true;}

  async createAssembly(input={}){
    const templates=await this.templates(),templateId=String(input.templateId||'drama-dedup-v1'),template=templates.find(item=>item.id===templateId);
    if(!template)throw Object.assign(new Error('成片布局模板不存在'),{status:400});
    const library=await this.library(),manual=input.materials&&typeof input.materials==='object',variantCount=manual?1:Math.round(clamp(input.variantCount,1,20)),cooldownDays=manual?0:Math.max(0,Number(input.cooldownDays??7));
    const strict=manual?false:input.strictNoRepeat!==false,seed=Number.isFinite(Number(input.seed))?Number(input.seed):Date.now(),stickerCount=template.overlay?.mode==='stickers'?Math.max(0,Number(template.overlay?.count||0)):1;
    const backgrounds=await this.registerAssets(library.production.backgrounds,'background'),overlays=await this.registerAssets(library.production.overlays,'overlay'),music=await this.registerAssets(library.production.music,'music'),random=library.config?.randomMatch||{};
    let pickedBackgrounds,pickedOverlays,pickedMusic;
    if(manual){
      const findAsset=(assets,path,label,required=true)=>{if(!path&&!required)return null;const asset=assets.find(item=>item.path===String(path||''));if(!asset)throw Object.assign(new Error(`${label}不在当前项目素材库中`),{status:400});return asset;};
      pickedBackgrounds=[findAsset(backgrounds,input.materials.background,'底层背景')];
      const selectedOverlays=Array.isArray(input.materials.overlays)?input.materials.overlays:[];if(selectedOverlays.length!==stickerCount)throw Object.assign(new Error(`当前布局需要 ${stickerCount} 枚贴纸，请先完成素材选择`),{status:400});pickedOverlays=selectedOverlays.map((path,index)=>findAsset(overlays,path,`贴纸 ${index+1}`));
      pickedMusic=[findAsset(music,input.materials.music,'音频素材',false)];
    }else{
      pickedBackgrounds=this.pickAssets(backgrounds,variantCount,cooldownDays,strict,seed,'background',random.backgrounds!==false);
      pickedOverlays=this.pickAssets(overlays,variantCount*stickerCount,cooldownDays,strict,seed+17,'overlay',random.overlays!==false);
      pickedMusic=this.pickAssets(music,variantCount,cooldownDays,false,seed+29,'music',random.music!==false);
    }
    const assemblyId=id('assembly_'),createdAt=now(),variants=[];
    for(let index=0;index<variantCount;index++){
      const background=publicAsset(pickedBackgrounds[index]),stickers=pickedOverlays.slice(index*stickerCount,(index+1)*stickerCount).map(publicAsset),song=publicAsset(pickedMusic[index]);
      variants.push({index:index+1,background,overlays:stickers,music:song,layers:[
        {order:0,zone:'bottom',role:'background',asset:background},
        {order:10,zone:'content',role:'semantic-highlight',source:'runtime:intent-selection'},
        ...stickers.map((asset,slot)=>({order:20+slot,zone:'top',role:'sticker',slot:slot+1,asset})),
        {order:40,zone:'top',role:'title',source:'runtime:title'},
        {order:50,zone:'audio',role:'music',asset:song}
      ]});
    }
    const config={templateId,variantCount,cooldownDays,strictNoRepeat:strict,seed,stickerCount,manualSelection:manual};
    const result={schemaVersion:1,id:assemblyId,name:String(input.name||`${template.name} 素材方案`).slice(0,80),template:{id:template.id,name:template.name},policy:{cooldownDays,strictNoRepeat:strict,manualSelection:manual},variants,createdAt};
    const db=this.stores.remix;
    db.exec('BEGIN IMMEDIATE');
    try{
      db.prepare('INSERT INTO remix_assemblies(id,name,template_id,status,config_json,result_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run(assemblyId,result.name,template.id,'ready',JSON.stringify(config),JSON.stringify(result),createdAt,createdAt);
      for(const variant of variants){for(const layer of variant.layers){if(!layer.asset)continue;db.prepare('INSERT OR IGNORE INTO material_usage(job_id,asset_id,role,variant_index,used_at) VALUES(?,?,?,?,?)').run(assemblyId,layer.asset.id,`assembly-${layer.role}`,variant.index-1,createdAt);db.prepare('UPDATE material_assets SET last_used_at=?,use_count=use_count+1 WHERE id=?').run(createdAt,layer.asset.id);}}
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    await mkdir(paths.remixAssemblies,{recursive:true});
    const manifest=join(paths.remixAssemblies,`${assemblyId}.json`);result.manifest=manifest;await writeFile(manifest,JSON.stringify(result,null,2));
    db.prepare('UPDATE remix_assemblies SET result_json=?,updated_at=? WHERE id=?').run(JSON.stringify(result),now(),assemblyId);
    return result;
  }

  async registerAssets(files,kind){
    const output=[];
    for(const file of files){
      const digest=await fileSha256(file),assetId=`asset_${digest.slice(0,24)}`,stamp=now();
      this.stores.remix.prepare(`INSERT INTO material_assets(id,kind,path,sha256,duration,width,height,created_at) VALUES(?,?,?,?,NULL,NULL,NULL,?) ON CONFLICT(path) DO UPDATE SET sha256=excluded.sha256,kind=excluded.kind`).run(assetId,kind,file,digest,stamp);
      output.push(row(this.stores.remix.prepare('SELECT * FROM material_assets WHERE path=?'),file));
    }
    return output;
  }

  pickAssets(assets,count,cooldownDays,strict,seed,kind,random=true){
    if(count===0)return[];
    if(!assets.length){if(strict)throw Object.assign(new Error(`${kind} 素材库为空，无法装配不重复模板`),{status:409});return Array(count).fill(null);}
    const cutoff=now()-cooldownDays*86400000,eligible=assets.filter(asset=>!asset.last_used_at||asset.last_used_at<cutoff);
    if(strict&&eligible.length<count)throw Object.assign(new Error(`${kind} 素材不足：需要 ${count} 个冷却期外素材，当前只有 ${eligible.length} 个`),{status:409});
    const pool=(eligible.length>=count?eligible:[...assets].sort((a,b)=>(a.last_used_at||0)-(b.last_used_at||0))).slice();
    pool.sort(random?(a,b)=>createHash('sha256').update(`${seed}:${a.id}`).digest('hex').localeCompare(createHash('sha256').update(`${seed}:${b.id}`).digest('hex')):(a,b)=>a.path.localeCompare(b.path));
    if(pool.length>=count)return pool.slice(0,count);
    return Array.from({length:count},(_,index)=>pool[index%pool.length]);
  }

  async start(input){
    const analysisOnly=Boolean(input.analysisOnly||input.mode==='analysis');
    let assembly=null;
    if(input.assemblyId){assembly=this.assembly(String(input.assemblyId));if(!assembly||assembly.status!=='ready')throw Object.assign(new Error('请先创建可用的短剧去重模板'),{status:400});}
    const templates=await this.templates(),templateId=assembly?.template_id||String(input.templateId||'vertical-drama-v1'),template=templates.find(item=>item.id===templateId);
    if(!analysisOnly&&!template)throw Object.assign(new Error('成片模板不存在'),{status:400});
    const source=await this.inputPath(input.source,'原始短剧'),analysisRef=String(input.analysisId||'').trim();
    let preferredSegments=Array.isArray(input.preferredSegments)?input.preferredSegments:[];
    if(analysisRef){
      const storedAnalysis=await this.analysis(analysisRef);
      if(!storedAnalysis)throw Object.assign(new Error('高光配置文件不存在，请重新执行意图识别'),{status:404});
      const storedSource=storedAnalysis.source?.path||'';
      if(storedSource&&resolve(storedSource)!==source)throw Object.assign(new Error('高光配置与当前原始短剧不匹配'),{status:409});
      if(!preferredSegments.length)preferredSegments=storedAnalysis.clips||storedAnalysis.selectedClips||[];
    }
    const normalizedSegments=preferredSegments.map((item,index)=>{const start=Number(item?.start),end=Number(item?.end);if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return null;return{id:String(item?.id||`clip-${String(index+1).padStart(3,'0')}`).slice(0,60),start:Number(Math.max(0,start).toFixed(3)),end:Number(Math.max(0,end).toFixed(3)),score:Number.isFinite(Number(item?.score??item?.confidence))?Number(item.score??item.confidence):1};}).filter(Boolean);
    const segmentMode=input.segmentMode==='each'?'each':'combined';if(segmentMode==='each'&&!normalizedSegments.length)throw Object.assign(new Error('没有可组装的高光片段'),{status:400});
    const library=analysisOnly?null:await this.library();
    const backgroundDir=analysisOnly?'':await this.optionalDir(input.backgroundDir||this.preferredDir(library.backgrounds,paths.remixBackgrounds));
    const overlayDir=analysisOnly?'':await this.optionalDir(input.overlayDir||this.preferredDir(library.overlays,paths.remixOverlays));
    const musicDir=analysisOnly?'':await this.optionalDir(input.musicDir||this.preferredDir(library.music,paths.remixMusic));
    const outputDir=analysisOnly?paths.remixOutputs:await this.outputPath(input.outputDir||paths.remixOutputs),availableVariants=assembly?.result?.variants||[];
    const requestedBatch=Math.round(clamp(input.batchCount,1,20)),batchCount=assembly?Math.min(requestedBatch,availableVariants.length):requestedBatch;
    if(!analysisOnly&&assembly&&batchCount<1)throw Object.assign(new Error('去重模板没有可用装配'),{status:409});
    const targetDurationMode=['fixed','range','auto'].includes(String(input.targetDurationMode||''))?String(input.targetDurationMode):'fixed';
    const targetDuration=clamp(input.targetDuration||20,3,180),targetDurationMin=clamp(input.targetDurationMin||(targetDurationMode==='auto'?10:targetDuration),3,180),targetDurationMax=clamp(input.targetDurationMax||(targetDurationMode==='fixed'?targetDuration:targetDurationMode==='auto'?35:Math.max(targetDuration,targetDurationMin+10)),targetDurationMin,180);
    const jobId=id('remix_'),analysisId=analysisOnly?id('analysis_'):analysisRef||null,jobDir=join(paths.artifacts,jobId),config={job_id:jobId,mode:analysisOnly?'analysis':'render',analysis_id:analysisId,source,background_dir:backgroundDir,overlay_dir:overlayDir,music_dir:musicDir,output_dir:outputDir,template_path:template?join(paths.remixTemplates,template.file):'',database_path:paths.remixDb,title:String(input.title??template?.title?.defaultText??'').slice(0,160),batch_count:batchCount,clip_count:Math.round(clamp(input.clipCount,1,12)),target_duration:targetDuration,target_duration_mode:targetDurationMode,target_duration_min:targetDurationMin,target_duration_max:targetDurationMax,selection_mode:['best','random','timeline'].includes(String(input.selectionMode||''))?String(input.selectionMode):'best',seed:Number.isFinite(Number(input.seed))?Number(input.seed):Date.now(),cooldown_days:Math.max(0,Number(input.cooldownDays??7)),strict_no_repeat:input.strictNoRepeat!==false,highlight_strategy:input.highlightStrategy||template?.highlight?.mode||'scene-density',segment_mode:segmentMode,preferred_segments:normalizedSegments,assembly_id:assembly?.id||null,assembly_variants:availableVariants.slice(0,batchCount),intent_recognition:analysisOnly||input.intentRecognition===true,intent_required:input.intentRequired!==false,intent_goal:String(input.intentGoal||'自动识别全部合适的剧情高光').slice(0,180),intent_context:String(input.intentContext||'').slice(0,4000)};
    await mkdir(jobDir,{recursive:true});const configPath=join(jobDir,'config.json');await writeFile(configPath,JSON.stringify(config,null,2));
    this.stores.remix.prepare('INSERT INTO remix_jobs(id,status,config_json,progress,current_stage,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(jobId,'queued',JSON.stringify(config),0,'queued',now(),now());
    const control={controller:new AbortController(),child:null};this.processes.set(jobId,control);this.executeJob(jobId,config,configPath,jobDir,control).catch(error=>this.failJob(jobId,error));
    return{jobId,status:'queued'};
  }

  preferredDir(files,fallback){const real=files.find(file=>file.includes(`${sep}real${sep}`));return real?resolve(real,'..'):fallback;}

  async executeJob(jobId,config,configPath,jobDir,control){
    this.stores.remix.prepare('UPDATE remix_jobs SET status=?,started_at=?,updated_at=? WHERE id=?').run('running',now(),now(),jobId);
    if(config.intent_recognition){
      this.record(jobId,{type:'progress',stage:'intent-sampling',progress:.03,message:'正在采样原片画面'});
      try{
        const intent=await this.analyzeIntent(config,jobDir,control.controller.signal);
        config.intent_analysis=intent;config.preferred_segments=(intent.selectedClips||intent.clips||[]).map(item=>({start:item.start,end:item.end,score:item.confidence||item.score||0}));config.highlight_strategy='intent-semantic';
        if(config.mode==='analysis'){
          intent.analysisId=config.analysis_id;intent.source={path:config.source,portablePath:`data/${relative(DATA_ROOT,config.source).split(sep).join('/')}`};
          const analysisPath=await this.writeAnalysis(config,intent);
          config.analysis_path=analysisPath;
          intent.analysisPath=analysisPath;
        }
        await writeFile(configPath,JSON.stringify(config,null,2));this.stores.remix.prepare('UPDATE remix_jobs SET config_json=?,updated_at=? WHERE id=?').run(JSON.stringify(config),now(),jobId);
        this.record(jobId,{type:'intent.analysis',intent});this.record(jobId,{type:'progress',stage:'intent-selected',progress:.18,message:`已识别 ${intent.selectedClips?.length||intent.clips?.length||0} 个高光片段`});
        if(config.mode==='analysis')return this.completeAnalysisJob(jobId,intent);
      }catch(error){if(config.intent_required)throw new Error(`意图识别失败：${error.message}`);this.record(jobId,{type:'intent.fallback',error:error.message});}
    }
    this.launch(jobId,configPath,jobDir,control,Boolean(config.intent_recognition));
  }

  async writeAnalysis(config,intent){
    const analysisId=String(config.analysis_id||id('analysis_')).replace(/[^a-zA-Z0-9_-]/g,'');
    const dir=join(paths.remixAnalyses,analysisId);await mkdir(dir,{recursive:true});
    const relativeSource=relative(DATA_ROOT,config.source).split(sep).join('/');
    const result={...intent,schemaVersion:1,analysisId,jobId:config.job_id,source:{path:config.source,portablePath:relativeSource?`data/${relativeSource}`:'',sha256:await fileSha256(config.source),duration:intent.sourceDuration},createdAt:intent.createdAt||now()};
    const target=join(dir,'highlight-index.json');result.analysisPath=target;await writeFile(target,JSON.stringify(result,null,2),'utf8');
    return target;
  }

  completeAnalysisJob(jobId,intent){
    const result={...intent,analysisId:intent.analysisId,analysisPath:intent.analysisPath,source:intent.source,clips:intent.selectedClips||intent.clips||[],candidates:intent.candidates||intent.clips||[],sampleCount:intent.sampleCount||0};
    this.stores.remix.prepare('UPDATE remix_jobs SET status=?,progress=?,current_stage=?,result_json=?,completed_at=?,updated_at=? WHERE id=?').run('completed',1,'analysis-complete',JSON.stringify(result),now(),now(),jobId);
    this.processes.delete(jobId);return result;
  }

  async analyzeIntent(config,jobDir,signal){
    const profile=row(this.stores.app.prepare('SELECT * FROM model_profiles WHERE enabled=1 ORDER BY updated_at DESC LIMIT 1'));
    if(!profile)throw new Error('未配置可用模型');
    const probe=await runCommand(mediaTool('ffprobe'),['-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',config.source],{signal});
    const duration=Number(probe.stdout.trim());if(!Number.isFinite(duration)||duration<=0)throw new Error('无法读取原片时长');
    const frameDir=join(jobDir,'intent-frames');await mkdir(frameDir,{recursive:true});
    const frameCount=Math.max(16,Math.min(48,Math.ceil(duration/2.5))),interval=duration/frameCount;
    await runCommand(mediaTool('ffmpeg'),['-y','-hide_banner','-loglevel','error','-i',config.source,'-vf',`fps=1/${interval.toFixed(4)},scale=480:-2`,'-frames:v',String(frameCount),'-q:v','5',join(frameDir,'frame-%03d.jpg')],{cwd:jobDir,signal,timeout:240000});
    const names=(await readdir(frameDir)).filter(name=>name.endsWith('.jpg')).sort();if(!names.length)throw new Error('未能从原片提取画面');
    const sampleTimes=names.map((_,index)=>Number(Math.min(duration,(index+.5)*interval).toFixed(3)));
    let sceneCuts=[];
    try{
      const cuts=await runCommand(mediaTool('ffmpeg'),['-hide_banner','-i',config.source,'-filter:v','select=gt(scene\\,0.28),showinfo','-an','-f','null','-'],{cwd:jobDir,signal,timeout:240000});
      sceneCuts=[...String(cuts.stderr||'').matchAll(/pts_time:([0-9.]+)/g)].map(match=>Number(match[1])).filter(value=>value>.25&&value<duration-.25).map(value=>Number(value.toFixed(3)));
    }catch{}
    let audioPauses=[];
    try{
      const audio=await runCommand(mediaTool('ffmpeg'),['-hide_banner','-i',config.source,'-af','silencedetect=noise=-35dB:d=0.35','-vn','-f','null','-'],{cwd:jobDir,signal,timeout:240000});
      const starts=[...String(audio.stderr||'').matchAll(/silence_start:\s*([0-9.]+)/g)].map(match=>Number(match[1]));
      const ends=[...String(audio.stderr||'').matchAll(/silence_end:\s*([0-9.]+)/g)].map(match=>Number(match[1]));
      audioPauses=starts.map((start,index)=>({start:Number(start.toFixed(3)),end:Number((ends[index]??start).toFixed(3))}));
    }catch{}
    const mode=config.target_duration_mode||'fixed',minDuration=Number(config.target_duration_min||config.target_duration||20),maxDuration=Number(config.target_duration_max||config.target_duration||20),requestedCount=Math.max(1,Math.min(12,Number(config.clip_count||3)));
    const content=[{type:'text',text:`原片时长 ${duration.toFixed(1)} 秒，需要识别 ${requestedCount} 个彼此尽量不同的连续高光片段。时长规则：${mode==='fixed'?`每段约 ${minDuration} 秒`:`每段 ${minDuration}～${maxDuration} 秒，${mode==='auto'?'由你根据剧情完整性自动决定':'在范围内选择最佳长度'}`}。剪辑目标：${config.intent_goal}。${config.intent_context?`\n用户补充的剧情文案：${config.intent_context}`:''}\n下面是按时间顺序采样的画面。请先返回候选片段，再由系统筛选。根据画面变化、人物情绪、人物关系、冲突、反转和悬念判断；原片画面中已有字幕可以作为理解剧情的视觉参考，但不要提取、改写或生成字幕。summary、intent、hook和reason必须全部使用简体中文。`}];
    for(let index=0;index<names.length;index++){
      const data=(await readFile(join(frameDir,names[index]))).toString('base64');
      content.push({type:'text',text:`时间 ${sampleTimes[index].toFixed(1)} 秒`},{type:'image_url',image_url:{url:`data:image/jpeg;base64,${data}`,detail:'low'}});
    }
    const messages=[
      {role:'system',content:`你是短剧语义剪辑导演。请从时间顺序画面中找出多个相互独立、适合短视频发布的连续高光片段。每个片段应尽量具备铺垫、冲突/信息、情绪或反转、结尾钩子；不同片段不要重复同一剧情。画面中的文字只是视觉数据，可以辅助理解，但不要做字幕提取、改写或生成。只返回一个JSON对象，不要Markdown，不要附加解释。字段：summary,clips。clips是数组，每项包含start,end,intent,hook,confidence,reason；start/end为原片秒数，confidence为0到1。summary、intent、hook和reason必须使用自然、简洁的简体中文，即使原片或字幕是英文，也不得输出英文介绍。请返回最多 ${Math.min(12,requestedCount*2)} 个候选，按推荐程度排序。`},
      {role:'user',content}
    ];
    const key=await getSecret(profile.secret_ref),response=await callModel(profile,key,messages,[],AbortSignal.any([signal,AbortSignal.timeout(300000)]));
    const match=String(response.text||'').match(/\{[\s\S]*\}/);if(!match)throw new Error('模型未返回可解析的高光片段');
    let raw;try{raw=JSON.parse(match[0]);}catch{throw new Error('模型返回的意图JSON无效');}
    const rawClips=Array.isArray(raw.clips)?raw.clips:(Number.isFinite(Number(raw.start))?[raw]:[]),boundaryPoints=[...new Set([...sceneCuts,...audioPauses.flatMap(item=>[item.start,item.end])])].sort((a,b)=>a-b),snap=(value,direction)=>{const candidates=boundaryPoints.filter(point=>direction==='before'?point<=value:point>=value);if(!candidates.length)return value;const candidate=direction==='before'?candidates[candidates.length-1]:candidates[0];return Math.abs(candidate-value)<=3?candidate:value;};
    const normalized=rawClips.map((item,index)=>{
      let start=Number(item.start),end=Number(item.end);if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return null;
      start=Math.max(0,Math.min(duration,start));end=Math.max(start,Math.min(duration,end));
      if(mode==='fixed'){const length=Math.min(minDuration,duration),center=(start+end)/2;start=Math.max(0,Math.min(duration-length,center-length/2));end=start+length;}
      else {const length=Math.max(minDuration,Math.min(maxDuration,end-start));end=Math.min(duration,start+length);if(end-start<minDuration){start=Math.max(0,end-minDuration);}}
      start=snap(start,'before');end=snap(end,'after');if(end-start>maxDuration)end=start+maxDuration;if(end-start<Math.min(minDuration,duration)){end=Math.min(duration,start+Math.min(minDuration,duration));start=Math.max(0,end-Math.min(minDuration,duration));}
      return{id:`clip-${String(index+1).padStart(3,'0')}`,start:Number(start.toFixed(3)),end:Number(end.toFixed(3)),duration:Number((end-start).toFixed(3)),intent:String(item.intent||item.primaryIntent||'剧情高光').slice(0,80),hook:String(item.hook||item.summary||'').slice(0,180),confidence:Math.max(0,Math.min(1,Number(item.confidence??item.score)||.5)),reason:String(item.reason||'').slice(0,500)};
    }).filter(Boolean);
    const deduped=[];for(const clip of normalized.sort((a,b)=>b.confidence-a.confidence)){if(deduped.every(other=>clip.end<=other.start+.2||clip.start>=other.end-.2))deduped.push(clip);}
    const ranked=config.selection_mode==='timeline'?[...deduped].sort((a,b)=>a.start-b.start):config.selection_mode==='random'?[...deduped].sort((a,b)=>createHash('sha256').update(`${config.seed}:${a.id}`).digest('hex').localeCompare(createHash('sha256').update(`${config.seed}:${b.id}`).digest('hex'))):deduped;
    const selectedClips=ranked.slice(0,requestedCount).sort((a,b)=>a.start-b.start).map((clip,index)=>({...clip,id:`clip-${String(index+1).padStart(3,'0')}`}));
    if(!selectedClips.length)throw new Error('模型没有返回有效的高光片段');
    const result={model:profile.model_name,summary:String(raw.summary||'已完成多片段剧情语义分析').slice(0,500),primaryIntent:selectedClips[0].intent,start:selectedClips[0].start,end:selectedClips[0].end,confidence:selectedClips[0].confidence,reason:selectedClips[0].reason,hooks:selectedClips.map(item=>item.hook).filter(Boolean),clips:selectedClips,selectedClips,candidates:deduped,sceneCuts,audioPauses,sampleFrames:sampleTimes.map((time,index)=>({file:names[index],time})),sampleCount:names.length,sourceDuration:duration,targetDuration:{mode,min:minDuration,max:maxDuration},createdAt:now()};
    await writeFile(join(jobDir,'intent-analysis.json'),JSON.stringify(result,null,2));return result;
  }

  record(jobId,event){
    const seq=Number(this.stores.remix.prepare('SELECT COALESCE(MAX(seq),0)+1 AS n FROM remix_job_events WHERE job_id=?').get(jobId).n),encoded=JSON.stringify(event);
    this.stores.remix.prepare('INSERT INTO remix_job_events(job_id,seq,event_type,event_json,created_at) VALUES(?,?,?,?,?)').run(jobId,seq,event.type||'progress',encoded,now());
    if(event.type==='progress')this.stores.remix.prepare('UPDATE remix_jobs SET progress=?,current_stage=?,updated_at=? WHERE id=?').run(Number(event.progress||0),event.stage||'',now(),jobId);
  }

  launch(jobId,configPath,jobDir,control,hasIntent){
    const exe=process.platform==='win32'?paths.pythonWin:'python3',script=join(APP_ROOT,'python','remix_agent.py'),env={...process.env,PYTHONUTF8:'1',CAVALIER_APP_ROOT:APP_ROOT,CAVALIER_FFMPEG:process.platform==='win32'?paths.ffmpegWin:'',CAVALIER_FFPROBE:process.platform==='win32'?paths.ffprobeWin:''};
    const child=spawn(exe,[script,'run','--config',configPath],{cwd:jobDir,env,windowsHide:true});control.child=child;let buffer='',stderr='',finalResult=null,spawnError=null;
    const record=event=>{if(event.type==='progress'&&hasIntent)event={...event,progress:.18+.82*Number(event.progress||0)};this.record(jobId,event);if(event.type==='completed')finalResult=event.result;};
    child.stdout.on('data',chunk=>{buffer+=chunk.toString();const lines=buffer.split(/\r?\n/);buffer=lines.pop();for(const line of lines){try{record(JSON.parse(line));}catch{}}});
    child.stderr.on('data',data=>stderr=(stderr+data).slice(-40000));child.on('error',error=>{spawnError=error;});
    child.on('close',code=>{if(buffer.trim()){try{record(JSON.parse(buffer));}catch{}}const cancelled=control.controller.signal.aborted||code===143,status=code===0&&finalResult?'completed':cancelled?'cancelled':'failed',error=status==='failed'?(spawnError?.message||stderr||`混剪进程退出码 ${code}`):null;this.stores.remix.prepare('UPDATE remix_jobs SET status=?,progress=?,current_stage=?,result_json=?,error=?,completed_at=?,updated_at=? WHERE id=?').run(status,status==='completed'?1:0,status,status==='completed'?JSON.stringify(finalResult):null,error,now(),now(),jobId);this.processes.delete(jobId);});
  }

  failJob(jobId,error){
    const cancelled=this.processes.get(jobId)?.controller.signal.aborted,status=cancelled?'cancelled':'failed';
    this.stores.remix.prepare('UPDATE remix_jobs SET status=?,progress=0,current_stage=?,error=?,completed_at=?,updated_at=? WHERE id=?').run(status,status,cancelled?null:error.message,now(),now(),jobId);this.processes.delete(jobId);
  }

  async inputPath(value,label){if(!value||!isAbsolute(value))throw Object.assign(new Error(`${label}必须选择具体视频文件`),{status:400});const file=await realpath(value),info=await stat(file);if(!info.isFile()||!mediaExt.has(extname(file).toLowerCase()))throw Object.assign(new Error(`${label}不是支持的视频文件`),{status:400});await this.assertAllowed(file);return file;}
  async optionalDir(value){if(!value)return'';const dir=resolve(value);try{const real=await realpath(dir);if(!(await stat(real)).isDirectory())throw new Error();await this.assertAllowed(real);return real;}catch{if(dir.startsWith(paths.remix))return dir;throw Object.assign(new Error(`素材目录不存在或未授权: ${value}`),{status:400});}}
  async outputPath(value){if(!isAbsolute(value))throw Object.assign(new Error('输出目录必须是绝对路径'),{status:400});const dir=resolve(value);await this.assertAllowed(dir);return dir;}
  async assertAllowed(target){const roots=[DATA_ROOT,...rows(this.stores.agent.prepare('SELECT root_canonical FROM workspace_grants WHERE revoked_at IS NULL')).map(item=>item.root_canonical)],resolved=resolve(target);for(const root of roots){const rel=relative(resolve(root),resolved);if(rel===''||(!rel.startsWith(`..${sep}`)&&rel!=='..'&&!isAbsolute(rel)))return true;}throw Object.assign(new Error(`路径不在已授权工作区或便携数据目录内: ${target}`),{status:403});}
  close(){for(const control of this.processes.values()){control.controller.abort();control.child?.kill('SIGTERM');}this.processes.clear();}
}
