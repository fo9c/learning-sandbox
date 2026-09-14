import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { atomicWrite, canonicalRoot, securePath, sha256 } from '../src/security.mjs';

test('securePath keeps relative paths inside the grant',async()=>{const root=await mkdtemp(join(tmpdir(),'cavalier-test-')),canonical=await canonicalRoot(root);await mkdir(join(canonical,'a'));assert.equal(await securePath(canonical,'a/file.txt',true),join(canonical,'a/file.txt'));await assert.rejects(()=>securePath(canonical,'../escape.txt',true),/超出/)});
test('atomicWrite replaces complete content and hashes deterministically',async()=>{const root=await mkdtemp(join(tmpdir(),'cavalier-test-')),file=join(root,'note.md');await writeFile(file,'old');await atomicWrite(file,'new content');assert.equal(await readFile(file,'utf8'),'new content');assert.equal(sha256('new content'),sha256(Buffer.from('new content')))});
