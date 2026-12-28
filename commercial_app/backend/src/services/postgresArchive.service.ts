import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { assertCommercialDirectory, assertCommercialIsolation } from '../config/commercialIsolation';

/**
 * Bubiq database backup (Tahap 0A).
 * - PostgreSQL custom archive; restore with pg_restore, NOT with psql.
 * - Database is read only. Never run pg_restore from an HTTP endpoint.
 * - The archive does NOT contain files stored in UPLOADS_DIR.
 */
const BACKUP_TIMEOUT_MS = 15 * 60 * 1000;
const MIN_BACKUP_BYTES = 100;

type DbConfig = {
  host: string;
  port: string;
  username: string;
  password: string;
  database: string;
  sslmode?: string;
  sslrootcert?: string;
};

function getDbConfig(): DbConfig {
  assertCommercialIsolation();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL belum dikonfigurasi.');
  }

  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error('Format DATABASE_URL tidak valid.');
  }

  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    throw new Error('DATABASE_URL harus menggunakan PostgreSQL.');
  }

  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  const username = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  if (!url.hostname || !database || !username) {
    throw new Error('Host, nama database, atau user PostgreSQL belum lengkap.');
  }

  // Prisma's ?schema=public is NOT a pg_dump argument. Dump the entire database.
  return {
    host: url.hostname,
    port: url.port,
    username,
    password,
    database,
    sslmode: url.searchParams.get('sslmode') || undefined,
    sslrootcert: url.searchParams.get('sslrootcert') || undefined,
  };
}

function executableName(tool: 'pg_dump' | 'pg_restore'): string {
  return process.platform === 'win32' ? `${tool}.exe` : tool;
}

function configuredExecutable(
  tool: 'pg_dump' | 'pg_restore',
): string | undefined {
  const value = process.env[tool === 'pg_dump' ? 'PG_DUMP_PATH' : 'PG_RESTORE_PATH'];
  return value?.trim().replace(/^"|"$/g, '') || undefined;
}

// No PATH, auto-discovery or relative executable paths. Actual provenance,
// hashes/signatures and version compatibility must be established at provisioning.
export function verifiedUtilityPath(candidate: string, expectedName: string): string {
  if (!path.isAbsolute(candidate) ||
      path.basename(candidate).toLowerCase() !== expectedName.toLowerCase()) {
    throw new Error('Lokasi utilitas backup harus absolut dan sesuai nama.');
  }
  const resolved = path.resolve(candidate);
  assertCommercialDirectory(path.dirname(resolved));
  const stat = fs.lstatSync(resolved);
  const canonical = fs.realpathSync.native(resolved);
  const normalize = (value: string) => process.platform === 'win32' ? value.toLowerCase() : value;
  if (!stat.isFile() || stat.isSymbolicLink() ||
      normalize(canonical) !== normalize(resolved)) {
    throw new Error('Lokasi utilitas backup tidak aman.');
  }
  return resolved;
}

export function backupUtilityEnv(): NodeJS.ProcessEnv {
  const allowed = new Set(['SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'LANG', 'LC_ALL']);
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.has(key.toUpperCase())));
}

function getPgTool(tool: 'pg_dump' | 'pg_restore', dumpExecutable?: string): string {
  const explicit = configuredExecutable(tool);
  if (explicit) return verifiedUtilityPath(explicit, executableName(tool));
  const configuredBinDir = process.env.PG_BIN_DIR?.trim().replace(/^"|"$/g, '');
  if (configuredBinDir) {
    assertCommercialDirectory(configuredBinDir);
    return verifiedUtilityPath(path.join(configuredBinDir, executableName(tool)), executableName(tool));
  }
  if (tool === 'pg_restore' && dumpExecutable) {
    return verifiedUtilityPath(path.join(path.dirname(dumpExecutable), executableName(tool)), executableName(tool));
  }
  throw new Error('Atur PG_BIN_DIR atau lokasi pg_dump/pg_restore absolut yang telah diverifikasi.');
}

function runPgTool(
  executable: string,
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      env,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });

    let finished = false;
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      finish(new Error('Backup melebihi batas 15 menit.'));
    }, BACKUP_TIMEOUT_MS);

    function finish(error?: Error) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    }

    child.stderr?.on('data', (chunk: Buffer) => {
      // Never print DATABASE_URL or credentials in server logs or HTTP errors.
      stderr = (stderr + chunk.toString('utf8')).slice(-4096);
    });

    child.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        finish(new Error(
          `Tidak dapat menemukan ${path.basename(executable)}. Atur PG_BIN_DIR atau PG_DUMP_PATH/PG_RESTORE_PATH.`,
        ));
      } else {
        finish(new Error(`Tidak dapat menjalankan utilitas PostgreSQL (${error.code || 'unknown'}).`));
      }
    });
    child.on('close', (code, signal) => {
      if (code === 0) return finish();
      // PG stderr may contain connection information, so report only broad categories.
      const hint = /server version mismatch|server version:/i.test(stderr)
        ? 'Versi pg_dump lebih lama dari server PostgreSQL.'
        : /password authentication failed|connection refused|could not connect|no password supplied/i.test(stderr)
          ? 'Koneksi/autentikasi PostgreSQL gagal. Periksa DATABASE_URL.'
          : 'Periksa instalasi, izin akses, dan log PostgreSQL pada komputer toko.';
      finish(new Error(`Utilitas backup PostgreSQL gagal (exit ${code ?? signal}). ${hint}`));
    });
  });
}

async function verifyCustomArchive(filePath: string): Promise<void> {
  const stat = await fs.promises.lstat(filePath);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size < MIN_BACKUP_BYTES) {
    throw new Error('File hasil backup kosong atau tidak lengkap.');
  }

  const handle = await fs.promises.open(filePath, 'r');
  try {
    const header = Buffer.alloc(5);
    const { bytesRead } = await handle.read(header, 0, 5, 0);
    if (bytesRead !== 5 || header.toString('ascii') !== 'PGDMP') {
      throw new Error('Format file backup tidak valid (PGDMP tidak ditemukan).');
    }
  } finally {
    await handle.close();
  }
}

export function getSafeFileName(database: string): string {
  const safeName = database.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'database';
  const now = new Date().toISOString().replace(/[:.]/g, '-');
  return `bubiq-${safeName}-${now}.backup`;
}


/** Make a PostgreSQL custom archive in a caller-owned path. Do not delete it here. */
export async function createPostgresArchive(outputPath: string): Promise<string> {
  const db = getDbConfig();
  const dumpExecutable = getPgTool('pg_dump');
  const restoreExecutable = getPgTool('pg_restore', dumpExecutable);
  const pgEnv: NodeJS.ProcessEnv = {
    ...backupUtilityEnv(),
    PGPASSWORD: db.password,
    PGCONNECT_TIMEOUT: '15',
    ...(db.sslmode ? { PGSSLMODE: db.sslmode } : {}),
    ...(db.sslrootcert ? { PGSSLROOTCERT: db.sslrootcert } : {}),
  };
  await runPgTool(dumpExecutable, [
    '-Fc', '--no-owner', '--no-acl',
    '-h', db.host, '-p', db.port, '-U', db.username,
    '-d', db.database, '-f', outputPath,
  ], pgEnv);
  await verifyCustomArchive(outputPath);
  await runPgTool(restoreExecutable, ['--list', outputPath], backupUtilityEnv());
  return db.database;
}
