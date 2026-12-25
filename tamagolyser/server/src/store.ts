import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const DATA_DIR  = join(process.cwd(), 'data');
const DATA_FILE = join(DATA_DIR, 'store.json');

interface StoreData {
  tokens: Record<string, string[]>; // userId → array of awarded file hashes
}

function load(): StoreData {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(DATA_FILE)) return { tokens: {} };
  try {
    return JSON.parse(readFileSync(DATA_FILE, 'utf-8')) as StoreData;
  } catch {
    return { tokens: {} };
  }
}

function save(data: StoreData) {
  writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

/** Returns [newCount, wasNew] — wasNew=true if this hash had not been seen for this user. */
export function awardToken(userId: string, fileHash: string): { count: number; wasNew: boolean } {
  const data = load();
  const userHashes = data.tokens[userId] ?? [];
  if (userHashes.includes(fileHash)) {
    return { count: userHashes.length, wasNew: false };
  }
  userHashes.push(fileHash);
  data.tokens[userId] = userHashes;
  save(data);
  return { count: userHashes.length, wasNew: true };
}

export function getTokenCount(userId: string): number {
  const data = load();
  return (data.tokens[userId] ?? []).length;
}
