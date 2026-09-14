function cleanBase(base) { return base.replace(/\/+$/, ''); }
const safeText = content => typeof content === 'string' ? content : (content || []).map(x => x.text || '').join('');

export async function callModel(profile, apiKey, messages, tools, signal) {
  const provider = profile.provider.toLowerCase();
  if (provider === 'anthropic') return anthropic(profile, apiKey, messages, tools, signal);
  if (provider === 'gemini') return gemini(profile, apiKey, messages, signal);
  return openai(profile, apiKey, messages, tools, signal);
}

async function request(url, options) {
  const response = await fetch(url, { ...options, redirect: 'error' });
  const raw = await response.text();
  let body; try { body = JSON.parse(raw); } catch { body = { raw }; }
  if (!response.ok) throw Object.assign(new Error(body?.error?.message || body?.message || `模型请求失败 (${response.status})`), { code: `provider_${response.status}` });
  return body;
}

async function openai(p, key, messages, tools, signal) {
  const base = cleanBase(p.base_url || (p.provider === 'ollama' ? 'http://127.0.0.1:11434/v1' : 'https://api.openai.com/v1'));
  const body = await request(`${base}/chat/completions`, { method:'POST', signal,
    headers:{'content-type':'application/json', ...(key ? {authorization:`Bearer ${key}`} : {})},
    body:JSON.stringify({model:p.model_name,messages,tools:tools.length ? tools.map(t=>({type:'function',function:t})) : undefined,tool_choice:'auto',temperature:0.2}) });
  const m = body.choices?.[0]?.message || {};
  return { text: safeText(m.content), toolCalls:(m.tool_calls || []).map(c=>({id:c.id,name:c.function?.name,args:JSON.parse(c.function?.arguments || '{}')})), raw:m };
}

async function anthropic(p, key, messages, tools, signal) {
  const system = messages.filter(x=>x.role==='system').map(x=>x.content).join('\n');
  const converted = messages.filter(x=>x.role!=='system').map(x=>({role:x.role==='tool'?'user':x.role,content:x.role==='tool' ? `工具 ${x.name} 返回：${x.content}` : x.content}));
  const body = await request(`${cleanBase(p.base_url || 'https://api.anthropic.com/v1')}/messages`, {method:'POST',signal,
    headers:{'content-type':'application/json','x-api-key':key,'anthropic-version':'2023-06-01'},
    body:JSON.stringify({model:p.model_name,max_tokens:8192,system,messages:converted,tools:tools.map(t=>({name:t.name,description:t.description,input_schema:t.parameters}))})});
  return { text:(body.content||[]).filter(x=>x.type==='text').map(x=>x.text).join(''),
    toolCalls:(body.content||[]).filter(x=>x.type==='tool_use').map(x=>({id:x.id,name:x.name,args:x.input||{}})), raw:body };
}

async function gemini(p, key, messages, signal) {
  const base = cleanBase(p.base_url || 'https://generativelanguage.googleapis.com/v1beta');
  const contents = messages.filter(x=>x.role!=='system').map(x=>({role:x.role==='assistant'?'model':'user',parts:[{text:x.content}]}));
  const systemInstruction = {parts:[{text:messages.filter(x=>x.role==='system').map(x=>x.content).join('\n')} ]};
  const body = await request(`${base}/models/${encodeURIComponent(p.model_name)}:generateContent?key=${encodeURIComponent(key)}`, {method:'POST',signal,headers:{'content-type':'application/json'},body:JSON.stringify({contents,systemInstruction})});
  return {text:(body.candidates?.[0]?.content?.parts||[]).map(x=>x.text||'').join(''),toolCalls:[],raw:body};
}
