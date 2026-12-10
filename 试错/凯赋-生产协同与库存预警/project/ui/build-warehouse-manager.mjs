import {build} from 'esbuild';
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url));
for(const [entry,name,title] of [['inbound-page.jsx','入库独立页面','入库'],['manager-page.jsx','总经理预警独立页面','总经理经营概览']]){
 const out=resolve(root,'../output/'+name);await mkdir(out+'/assets',{recursive:true});
 await build({absWorkingDir:root,entryPoints:{page:entry},bundle:true,minify:true,outdir:out+'/assets',platform:'browser',target:['chrome110','safari16'],jsx:'automatic',legalComments:'eof'});
 const v=Date.now().toString(36);
 await writeFile(out+'/index.html',`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#f3f6fb"><link rel="icon" href="data:,"><title>${title}</title><link rel="stylesheet" href="assets/page.css?v=${v}"></head><body><div id="root"></div><script src="assets/page.js?v=${v}"></script></body></html>`);
 console.log(out);
}
