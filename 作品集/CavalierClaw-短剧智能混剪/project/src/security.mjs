import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { paths } from './paths.mjs';

export const sha256 = value => createHash('sha256').update(value).digest('hex');
export const canonicalJson = value => JSON.stringify(value, Object.keys(value).sort());

async function key() {
  try { return Buffer.from(await readFile(paths.key, 'utf8'), 'base64'); }
  catch { const k = randomBytes(32); await writeFile(paths.key, k.toString('base64'), { mode: 0o600 }); return k; }
}
async function readSecrets() { try { return JSON.parse(await readFile(paths.secrets, 'utf8')); } catch { return {}; } }
export async function putSecret(ref, secret) {
  const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', await key(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const all = await readSecrets();
  all[ref] = { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: encrypted.toString('base64') };
  await writeFile(paths.secrets, JSON.stringify(all), { mode: 0o600 });
}
export async function getSecret(ref) {
  if (!ref) return '';
  const item = (await readSecrets())[ref]; if (!item) return '';
  const decipher = createDecipheriv('aes-256-gcm', await key(), Buffer.from(item.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(item.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(item.data, 'base64')), decipher.final()]).toString('utf8');
}

export async function canonicalRoot(input) {
  if (!input || input.includes('\0')) throw Object.assign(new Error('工作区路径无效'), { status: 400 });
  const abs = resolve(input); const info = await stat(abs);
  if (!info.isDirectory()) throw Object.assign(new Error('工作区必须是目录'), { status: 400 });
  return realpath(abs);
}
export async function securePath(root, input, forWrite = false) {
  if (!input || input.includes('\0') || isAbsolute(input)) throw Object.assign(new Error('只允许工作区相对路径'), { status: 400 });
  const target = resolve(root, input); const rel = relative(root, target);
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw Object.assign(new Error('路径超出已授权工作区'), { status: 403 });
  let existing = forWrite ? dirname(target) : target;
  while (true) { try { existing = await realpath(existing); break; } catch { const parent = dirname(existing); if (parent === existing) throw new Error('无法解析路径'); existing = parent; } }
  const realRel = relative(await realpath(root), existing);
  if (realRel === '..' || realRel.startsWith(`..${sep}`) || isAbsolute(realRel)) throw Object.assign(new Error('符号链接越过工作区边界'), { status: 403 });
  return target;
}
export async function atomicWrite(target, content) {
  await mkdir(dirname(target), { recursive: true });
  const temp = `${target}.cavalier-${process.pid}-${Date.now()}.tmp`;
  await writeFile(temp, content, { flag: 'wx' });
  await rename(temp, target);
}
