// Page-scoped example state: operations work until the next full reload.
const values=new Map();
export const demoStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>{values.set(key,String(value))},removeItem:key=>{values.delete(key)}};
const files=new Map();
export async function fileAction(action,key,value){if(action==='put'){files.set(key,value);return key}if(action==='delete'){files.delete(key);return}return files.get(key)}
export async function downloadFile(a){const file=await fileAction('get',a.fileId);if(!file)throw new Error('附件未找到，请重新上传');const url=URL.createObjectURL(file),link=document.createElement('a');link.href=url;link.download=a.fileName;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
