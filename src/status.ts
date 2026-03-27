import fs from 'fs';
import os from 'os';
import path from 'path';

export type TaskStatus = 'idle' | 'running' | 'complete' | 'error';

export interface NanoclawStatus {
  last_task: string | null;
  status: TaskStatus;
  output: string | null;
  timestamp: string;
  errors: string | null;
}

export const STATUS_FILE = path.join(os.homedir(), 'nanoclaw', 'status.json');

function ensureDir(): void {
  fs.mkdirSync(path.dirname(STATUS_FILE), { recursive: true });
}

export function writeStatus(s: NanoclawStatus): void {
  ensureDir();
  fs.writeFileSync(STATUS_FILE, JSON.stringify(s, null, 2));
}

export function readStatus(): NanoclawStatus {
  try {
    return JSON.parse(fs.readFileSync(STATUS_FILE, 'utf-8')) as NanoclawStatus;
  } catch {
    return {
      last_task: null,
      status: 'idle',
      output: null,
      timestamp: new Date().toISOString(),
      errors: null,
    };
  }
}
