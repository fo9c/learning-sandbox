import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir } from 'node:fs/promises';

export const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PUBLIC_ROOT = join(APP_ROOT, 'public');
export const DATA_ROOT = join(APP_ROOT, 'data');
export const RUNTIME_ROOT = join(APP_ROOT, 'runtime');
export const paths = {
  appDb: join(DATA_ROOT, 'app.sqlite3'), agentDb: join(DATA_ROOT, 'agent.sqlite3'),
  schedulerDb: join(DATA_ROOT, 'scheduler.sqlite3'), remixDb: join(DATA_ROOT, 'remix.sqlite3'), logs: join(DATA_ROOT, 'logs'),
  vault: join(DATA_ROOT, 'vault'), artifacts: join(DATA_ROOT, 'artifacts'),
  workspaces: join(DATA_ROOT, 'workspaces'), browserProfiles: join(DATA_ROOT, 'browser-profiles'),
  runtimeHome: join(DATA_ROOT, 'runtime-home'), tmp: join(DATA_ROOT, 'tmp'), remix: join(DATA_ROOT, 'remix'),
  remixTemplates: join(DATA_ROOT, 'remix', 'templates'), remixInputs: join(DATA_ROOT, 'remix', 'inputs'),
  remixBackgrounds: join(DATA_ROOT, 'remix', 'backgrounds'), remixOverlays: join(DATA_ROOT, 'remix', 'overlays'),
  remixMusic: join(DATA_ROOT, 'remix', 'music'), remixOutputs: join(DATA_ROOT, 'remix', 'outputs'),
  remixAssemblies: join(DATA_ROOT, 'remix', 'assemblies'), remixAnalyses: join(DATA_ROOT, 'remix', 'analyses'),
  secrets: join(DATA_ROOT, 'secrets.json'), key: join(DATA_ROOT, '.portable-key'),
  skills: join(RUNTIME_ROOT, 'default-skills'), pythonWin: join(RUNTIME_ROOT, 'python', 'python.exe'),
  nodeWin: join(RUNTIME_ROOT, 'windows', 'node.exe'),
  openclaw: join(RUNTIME_ROOT, 'openclaw', 'node_modules', 'openclaw', 'openclaw.mjs'),
  ffmpegWin: join(RUNTIME_ROOT, 'media', 'windows', 'ffmpeg.exe'),
  ffprobeWin: join(RUNTIME_ROOT, 'media', 'windows', 'ffprobe.exe')
};
paths.runtimeManifest = join(RUNTIME_ROOT, 'manifest.json');

export async function ensureLayout() {
  await Promise.all([DATA_ROOT, paths.logs, paths.vault, paths.artifacts, paths.workspaces,
    paths.browserProfiles, paths.runtimeHome, paths.tmp, paths.remix, paths.remixTemplates,
    paths.remixInputs, paths.remixBackgrounds, paths.remixOverlays, paths.remixMusic, paths.remixOutputs,
    paths.remixAssemblies, paths.remixAnalyses].map(p => mkdir(p, { recursive: true })));
}
