import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { paths } from './paths.mjs';

const now = () => Date.now();
export const id = (prefix = '') => `${prefix}${randomUUID()}`;

function open(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  return db;
}

function migrateApp(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value_json TEXT NOT NULL,updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS model_profiles(
      id TEXT PRIMARY KEY,name TEXT NOT NULL,provider TEXT NOT NULL,base_url TEXT NOT NULL,
      model_name TEXT NOT NULL,secret_ref TEXT,enabled INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(
      id TEXT PRIMARY KEY,title TEXT NOT NULL,model_profile_id TEXT,workspace_grant_id TEXT,
      system_prompt TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS messages(
      id TEXT PRIMARY KEY,session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      role TEXT NOT NULL,content TEXT NOT NULL,metadata_json TEXT NOT NULL DEFAULT '{}',created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS messages_session_time ON messages(session_id,created_at);
    CREATE TABLE IF NOT EXISTS workflows(
      id TEXT PRIMARY KEY,name TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',steps_json TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS skill_registry(
      id TEXT PRIMARY KEY,name TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',entrypoint TEXT NOT NULL,
      risk_level TEXT NOT NULL,permissions_json TEXT NOT NULL,network_policy TEXT NOT NULL DEFAULT 'deny',
      enabled INTEGER NOT NULL DEFAULT 1,builtin INTEGER NOT NULL DEFAULT 1,updated_at INTEGER NOT NULL);
  `);
}

function migrateAgent(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS workspace_grants(
      grant_id TEXT PRIMARY KEY,root_canonical TEXT NOT NULL,permissions_json TEXT NOT NULL,
      scope_digest TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER,revoked_at INTEGER);
    CREATE TABLE IF NOT EXISTS harness_runs(
      run_id TEXT PRIMARY KEY,session_id TEXT,mode TEXT NOT NULL,status TEXT NOT NULL,
      workspace_grant_id TEXT,model_profile_id TEXT,error_json TEXT,created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,started_at INTEGER,completed_at INTEGER);
    CREATE TABLE IF NOT EXISTS harness_run_events(
      run_id TEXT NOT NULL REFERENCES harness_runs(run_id) ON DELETE CASCADE,seq INTEGER NOT NULL,
      event_type TEXT NOT NULL,event_json TEXT NOT NULL,byte_length INTEGER NOT NULL,created_at INTEGER NOT NULL,
      PRIMARY KEY(run_id,seq));
    CREATE TABLE IF NOT EXISTS tool_operations(
      operation_id TEXT PRIMARY KEY,source_run_id TEXT NOT NULL,tool_call_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,tool_version TEXT NOT NULL,risk_level TEXT NOT NULL,replay_policy TEXT NOT NULL,
      workspace_grant_id TEXT,scope_digest TEXT NOT NULL,canonical_input_digest TEXT NOT NULL,
      state TEXT NOT NULL,outcome_json TEXT,recovery_content BLOB,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS long_term_memories(
      id TEXT PRIMARY KEY,topic TEXT NOT NULL,rule_text TEXT NOT NULL,memory_type TEXT NOT NULL,
      confidence REAL NOT NULL,scope_key TEXT NOT NULL DEFAULT 'global',source_session_id TEXT,
      enabled INTEGER NOT NULL DEFAULT 1,hit_count INTEGER NOT NULL DEFAULT 0,last_used_at INTEGER,
      created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS lesson_drafts(
      id TEXT PRIMARY KEY,title TEXT NOT NULL,content TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'draft',
      activated_memory_id TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
  `);
}

function migrateScheduler(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schedules(
      id TEXT PRIMARY KEY,title TEXT NOT NULL,enabled INTEGER NOT NULL,target_type TEXT NOT NULL,
      target_json TEXT NOT NULL,rule_type TEXT NOT NULL,rule_json TEXT NOT NULL,max_retries INTEGER NOT NULL DEFAULT 2,
      retry_count INTEGER NOT NULL DEFAULT 0,pending_fire_at INTEGER,
      next_run_at INTEGER,last_run_at INTEGER,last_status TEXT,last_error TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS schedule_runs(
      id TEXT PRIMARY KEY,schedule_id TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
      scheduled_for INTEGER NOT NULL,status TEXT NOT NULL,attempt INTEGER NOT NULL DEFAULT 1,
      result_json TEXT,error TEXT,created_at INTEGER NOT NULL,completed_at INTEGER);
    CREATE UNIQUE INDEX IF NOT EXISTS schedule_once ON schedule_runs(schedule_id,scheduled_for,attempt);
  `);
  const columns=new Set(db.prepare('PRAGMA table_info(schedules)').all().map(x=>x.name));
  if(!columns.has('retry_count'))db.exec('ALTER TABLE schedules ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0');
  if(!columns.has('pending_fire_at'))db.exec('ALTER TABLE schedules ADD COLUMN pending_fire_at INTEGER');
}

function migrateRemix(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS remix_assemblies(
      id TEXT PRIMARY KEY,name TEXT NOT NULL,template_id TEXT NOT NULL,status TEXT NOT NULL,
      config_json TEXT NOT NULL,result_json TEXT,error TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS remix_assemblies_updated ON remix_assemblies(updated_at DESC);
    CREATE TABLE IF NOT EXISTS remix_jobs(
      id TEXT PRIMARY KEY,status TEXT NOT NULL,config_json TEXT NOT NULL,progress REAL NOT NULL DEFAULT 0,
      current_stage TEXT,result_json TEXT,error TEXT,created_at INTEGER NOT NULL,started_at INTEGER,completed_at INTEGER,updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS remix_job_events(
      job_id TEXT NOT NULL REFERENCES remix_jobs(id) ON DELETE CASCADE,seq INTEGER NOT NULL,
      event_type TEXT NOT NULL,event_json TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(job_id,seq));
    CREATE TABLE IF NOT EXISTS material_assets(
      id TEXT PRIMARY KEY,kind TEXT NOT NULL,path TEXT NOT NULL UNIQUE,sha256 TEXT NOT NULL,
      duration REAL,width INTEGER,height INTEGER,last_used_at INTEGER,use_count INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS material_assets_kind_used ON material_assets(kind,last_used_at);
    CREATE TABLE IF NOT EXISTS material_usage(
      job_id TEXT NOT NULL,asset_id TEXT NOT NULL REFERENCES material_assets(id),role TEXT NOT NULL,
      variant_index INTEGER NOT NULL,used_at INTEGER NOT NULL,PRIMARY KEY(job_id,asset_id,role,variant_index));
  `);
}

export function createStores() {
  const app = open(paths.appDb); const agent = open(paths.agentDb); const scheduler = open(paths.schedulerDb); const remix = open(paths.remixDb);
  migrateApp(app); migrateAgent(agent); migrateScheduler(scheduler); migrateRemix(remix);
  const portableGrant='grant_portable_workspace',permissions=['read','write','execute'];
  const digest=createHash('sha256').update(`${paths.workspaces}\0${permissions.join(',')}`).digest('hex');
  agent.prepare(`INSERT INTO workspace_grants(grant_id,root_canonical,permissions_json,scope_digest,created_at,revoked_at) VALUES(?,?,?,?,?,NULL)
    ON CONFLICT(grant_id) DO UPDATE SET root_canonical=excluded.root_canonical,permissions_json=excluded.permissions_json,scope_digest=excluded.scope_digest,revoked_at=NULL`).run(portableGrant,paths.workspaces,JSON.stringify(permissions),digest,now());
  const count = app.prepare('SELECT count(*) AS n FROM sessions').get().n;
  if (!count) app.prepare('INSERT INTO sessions(id,title,workspace_grant_id,created_at,updated_at) VALUES(?,?,?,?,?)').run(id('ses_'),'新对话',portableGrant,now(),now());
  else app.prepare('UPDATE sessions SET workspace_grant_id=? WHERE workspace_grant_id IS NULL').run(portableGrant);
  return { app, agent, scheduler, remix, close() { for(const db of [app,agent,scheduler,remix]){try{db.exec('PRAGMA wal_checkpoint(TRUNCATE)')}catch{}db.close();} } };
}

export function rows(stmt, ...args) { return stmt.all(...args).map(normalizeRow); }
export function row(stmt, ...args) { const value = stmt.get(...args); return value ? normalizeRow(value) : null; }
export function normalizeRow(value) {
  const out = { ...value };
  for (const [key, v] of Object.entries(out)) {
    if (key.endsWith('_json') && typeof v === 'string') { try { out[key.slice(0, -5)] = JSON.parse(v); } catch {} }
    if (['enabled','builtin'].includes(key)) out[key] = Boolean(v);
  }
  return out;
}
