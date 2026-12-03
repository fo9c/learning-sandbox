import {build} from 'esbuild';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url));
for(const [kind,name,title] of [['schedule','排单审核独立页面','排单审核'],['finance','财务审核独立页面','财务审核']]){
 const out=resolve(root,'../output/'+name);await mkdir(out+'/assets',{recursive:true});
 await build({absWorkingDir:root,entryPoints:{approval:'approval-detail.jsx'},bundle:true,minify:true,outdir:out+'/assets',platform:'browser',target:['chrome110','safari16'],jsx:'automatic',legalComments:'eof'});
 const v=Date.now().toString(36);
 await writeFile(out+'/index.html',`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#f3f6fb"><link rel="icon" href="data:,"><title>${title}</title><link rel="stylesheet" href="assets/approval.css?v=${v}"></head><body data-page="${kind}"><div id="root"></div><script src="assets/approval.js?v=${v}"></script></body></html>`);
 console.log(out);
}
