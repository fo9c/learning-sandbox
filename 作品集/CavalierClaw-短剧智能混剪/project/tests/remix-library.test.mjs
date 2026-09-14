import test from 'node:test';
import assert from 'node:assert/strict';
import { RemixService } from '../src/remix.mjs';

test('material library folders remain inside data/remix',async()=>{
  const service=new RemixService({});
  await assert.rejects(()=>service.resolveLibraryFolder('../outside','inputs/real',true),/必须位于 data\/remix 内部/);
  const folder=await service.resolveLibraryFolder('data/remix/inputs/real','inputs/real',true);
  assert.equal(folder.display,'data/remix/inputs/real');
});
