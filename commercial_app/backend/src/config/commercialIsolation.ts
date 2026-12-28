import fs from 'fs';
import path from 'path';

function fail(message: string): never {
  throw new Error('BUBIQ_COMMERCIAL_LOCKED: ' + message);
}

function samePath(a: string, b: string): boolean {
  const normalize = (v: string) => process.platform === 'win32' ? v.toLowerCase() : v;
  return normalize(path.resolve(a)) === normalize(path.resolve(b));
}

/** Only existing canonical directories are accepted; provisioning is a separate approved step. */
export function assertCommercialDirectory(directory: string): string {
  if (!path.isAbsolute(directory)) {
    return fail('storage must be absolute.');
  }
  const candidate = path.resolve(directory);
  if (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(candidate)) {
    return fail('storage must be on a local drive.');
  }
  let cursor = candidate;
  try {
    while (true) {
      const stat = fs.lstatSync(cursor);
      if (!stat.isDirectory() || stat.isSymbolicLink()) return fail('storage must not use links or junctions.');
      const parent = path.dirname(cursor);
      if (parent === cursor) break;
      cursor = parent;
    }
    if (!samePath(fs.realpathSync.native(candidate), candidate)) return fail('storage real path mismatch.');
  } catch {
    return fail('storage directory missing or unsafe.');
  }
  return candidate;
}

function commercialRoot(): string {
  const home = process.env.APPDATA || process.env.LOCALAPPDATA;
  if (!home || !path.isAbsolute(home)) return fail('Commercial app data root missing.');
  return path.join(home, 'BubiqCommercial');
}

export function getCommercialStorage(kind: 'uploads' | 'backups'): string {
  const variable = kind === 'uploads' ? 'UPLOADS_DIR' : 'BACKUP_DIR';
  const configured = process.env[variable]?.trim();
  const expected = path.join(commercialRoot(), kind);
  if (!configured || !path.isAbsolute(configured) || !samePath(configured, expected)) {
    return fail('storage must match dedicated Commercial ' + kind + ' directory.');
  }
  return assertCommercialDirectory(expected);
}

export function assertCommercialIsolation(): void {
  if (process.env.BUBIQ_COMMERCIAL_RUNTIME_ENABLED !== 'true') {
    return fail('runtime flag has not been enabled.');
  }
  const value = String(process.env.DATABASE_URL || '');
  let parsed: URL;
  try { parsed = new URL(value); } catch { return fail('invalid DATABASE_URL.'); }
  const port = String(process.env.BUBIQ_COMMERCIAL_DB_PORT || '');
  // Explicit port selection is required; no default to a possible BTP instance.
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) return fail('explicit DB port required.');
  let user: string, database: string;
  try {
    user = decodeURIComponent(parsed.username);
    database = decodeURIComponent(parsed.pathname.slice(1));
  } catch { return fail('invalid DATABASE_URL.'); }
  const query = Array.from(parsed.searchParams.entries());
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) ||
      parsed.hostname !== '127.0.0.1' || parsed.port !== port ||
      database !== 'bubiq_commercial' || user !== 'bubiq_commercial_app' ||
      !parsed.password || parsed.hash ||
      !(query.length === 0 || (query.length === 1 && query[0][0] === 'schema' && query[0][1] === 'public'))) {
    return fail('DATABASE_URL must match dedicated local Commercial connection.');
  }
  if (process.env.PORT !== '3131' || process.env.BUBIQ_API_HOST !== '127.0.0.1') {
    return fail('API must bind 127.0.0.1:3131.');
  }
  const uploads = getCommercialStorage('uploads');
  getCommercialStorage('backups');
  for (const name of ['payment-proofs', 'store-logos', 'user-avatars']) {
    assertCommercialDirectory(path.join(uploads, name));
  }
}
