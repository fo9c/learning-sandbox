import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

test('bundled Node SQLite supports WAL-style application schema',()=>{const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON; CREATE TABLE parent(id TEXT PRIMARY KEY); CREATE TABLE child(id TEXT,parent_id TEXT REFERENCES parent(id));');db.prepare('INSERT INTO parent VALUES(?)').run('p1');db.prepare('INSERT INTO child VALUES(?,?)').run('c1','p1');assert.equal(db.prepare('SELECT count(*) n FROM child').get().n,1);assert.throws(()=>db.prepare('INSERT INTO child VALUES(?,?)').run('c2','missing'));db.close()});
