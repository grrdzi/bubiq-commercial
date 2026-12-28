import fs from 'fs';
import fsp from 'fs/promises';
import crypto from 'crypto';
import path from 'path';
import { spawn } from 'child_process';
import { createPostgresArchive, backupUtilityEnv, verifiedUtilityPath } from './postgresArchive.service';
import { assertCommercialDirectory, getCommercialStorage } from '../config/commercialIsolation';

export const FULL_BACKUP_FORMAT = 'bubiq-full-backup-v1';
const ARCHIVE_TIMEOUT_MS = 20 * 60 * 1000;
let fullBackupRunning = false;

export type BackupFile = { path: string; size: number; sha256: string };
export type FullManifest = {
  format: typeof FULL_BACKUP_FORMAT;
  created_at: string;
  database_name: string;
  files: BackupFile[];
  upload_roots: string[];
  warnings: string[];
};

function uploadCandidates(): { label: string; location: string }[] {
  return [{ label: 'active', location: getCommercialStorage('uploads') }];
}

function safeBackupName(prefix: 'manual' | 'auto'): string {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  return `bubiq-full-${prefix}-${timestamp}.tar.gz`;
}

async function hashFile(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function toUnixPath(p: string) { return p.split(path.sep).join('/'); }

async function copyRegularFiles(
  source: string,
  destination: string,
  stageRoot: string,
  output: BackupFile[],
  warnings: string[],
): Promise<void> {
  const children = await fsp.readdir(source, { withFileTypes: true });
  for (const entry of children) {
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (entry.isSymbolicLink()) {
      warnings.push(`Symlink/junction dilewati: ${path.relative(stageRoot, to)}`);
      continue;
    }
    if (entry.isDirectory()) {
      await fsp.mkdir(to, { recursive: true });
      await copyRegularFiles(from, to, stageRoot, output, warnings);
    } else if (entry.isFile()) {
      const sourceStat = await fsp.lstat(from);
      if (!sourceStat.isFile() || sourceStat.isSymbolicLink() || sourceStat.nlink !== 1) {
        warnings.push('Linked or unsafe attachment skipped.');
        continue;
      }
      await fsp.mkdir(path.dirname(to), { recursive: true });
      await fsp.copyFile(from, to, fs.constants.COPYFILE_EXCL);
      const stats = await fsp.stat(to);
      output.push({
        path: toUnixPath(path.relative(stageRoot, to)),
        size: stats.size,
        sha256: await hashFile(to),
      });
    } else {
      warnings.push(`File khusus dilewati: ${path.relative(stageRoot, to)}`);
    }
  }
}

/** spawn without shell; capture stdout only if caller requests tar listing. */
async function runTar(args: string[], cwd: string, captureOutput = false): Promise<string> {
  // Windows target: use the OS tar binary by absolute path; never search PATH.
  const systemRoot = process.env.SystemRoot || process.env.SYSTEMROOT;
  if (process.platform === 'win32' && (!systemRoot || !path.isAbsolute(systemRoot))) {
    throw new Error('SystemRoot wajib dikonfigurasi untuk backup.');
  }
  const tar = process.platform === 'win32'
    ? verifiedUtilityPath(path.join(systemRoot!, 'System32', 'tar.exe'), 'tar.exe')
    : verifiedUtilityPath('/usr/bin/tar', 'tar');
  return new Promise((resolve, reject) => {
    const child = spawn(tar, args, {
      env: backupUtilityEnv(),
      cwd,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', captureOutput ? 'pipe' : 'ignore', 'pipe'],
    });
    let finished = false;
    let stdout = '';
    const timer = setTimeout(() => {
      child.kill();
      done(new Error('Proses pembuatan/verifikasi paket backup melebihi batas waktu.'));
    }, ARCHIVE_TIMEOUT_MS);
    function done(err?: Error) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(stdout);
    }
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      if (stdout.length > 32_000_000) {
        child.kill();
        done(new Error('Daftar isi arsip terlalu besar.'));
      }
    });
    child.stderr?.resume();
    child.on('error', (error: NodeJS.ErrnoException) => {
      done(new Error(error.code === 'ENOENT'
        ? 'Utilitas tar tidak ditemukan. Periksa utilitas sistem yang telah diverifikasi.'
        : 'Tidak dapat menjalankan utilitas tar.'));
    });
    child.on('close', (code) => {
      done(code === 0 ? undefined : new Error(`Paket backup gagal diverifikasi/dibuat (tar exit ${code}).`));
    });
  });
}

/** Read-only integrity check; does not restore anything to PostgreSQL. */
export async function verifyFullBackupArchive(archivePath: string): Promise<void> {
  const stat = await fsp.lstat(archivePath);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size < 200) throw new Error('Paket backup tidak lengkap atau kosong.');
  const list = await runTar(['-tzf', archivePath], path.dirname(archivePath), true);
  const entries = new Set(list.split(/\r?\n/).map(s => s.replace(/^\.\//, '').replace(/\/$/, '')));
  if (!entries.has('database.backup') || !entries.has('manifest.json')) {
    throw new Error('Paket backup tidak berisi database.backup atau manifest.json.');
  }
}

export type FullBackupResult = { folder: string; file: string; filename: string; manifest: FullManifest };

/**
 * Build a read-only snapshot. Caller MUST call cleanupFullBackup() when done.
 * Returns a single .tar.gz (PG custom archive + all available uploads + manifest).
 */
export async function createFullBackupBundle(prefix: 'manual' | 'auto' = 'manual'): Promise<FullBackupResult> {
  if (fullBackupRunning) throw new Error('Backup lengkap lain sedang berjalan.');
  fullBackupRunning = true;
  let folder: string | undefined;
  try {
    folder = await fsp.mkdtemp(path.join(getCommercialStorage('backups'), '.bubiq-full-backup-'));
    assertCommercialDirectory(folder);
    if (process.platform !== 'win32') await fsp.chmod(folder, 0o700);
    const stage = path.join(folder, 'contents');
    await fsp.mkdir(stage);

    const dbFile = path.join(stage, 'database.backup');
    const databaseName = await createPostgresArchive(dbFile);
    const files: BackupFile[] = [{ path: 'database.backup', size: (await fsp.stat(dbFile)).size, sha256: await hashFile(dbFile) }];
    const warnings: string[] = [];
    const roots: string[] = [];
    const seen = new Set<string>();

    for (const { label, location } of uploadCandidates()) {
      // Do not recurse into a symlinked root or an arbitrary unrelated directory.
      let stat: fs.Stats;
      try { stat = await fsp.lstat(location); }
      catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw err;
      }
      if (!stat.isDirectory() || stat.isSymbolicLink()) {
        warnings.push(`Folder upload ${label} dilewati karena bukan direktori biasa.`);
        continue;
      }
      const canonical = await fsp.realpath(location);
      const key = process.platform === 'win32' ? canonical.toLowerCase() : canonical;
      if (seen.has(key)) continue;
      seen.add(key);
      roots.push(label);
      const target = path.join(stage, 'uploads', label);
      await fsp.mkdir(target, { recursive: true });
      await copyRegularFiles(location, target, stage, files, warnings);
    }

    if (!roots.length) warnings.push('Tidak ada folder uploads yang ditemukan saat backup.');
    files.sort((a, b) => a.path.localeCompare(b.path));
    const manifest: FullManifest = {
      format: FULL_BACKUP_FORMAT,
      created_at: new Date().toISOString(),
      database_name: databaseName,
      files,
      upload_roots: roots,
      warnings,
    };
    await fsp.writeFile(path.join(stage, 'manifest.json'), JSON.stringify(manifest, null, 2), { encoding: 'utf8', flag: 'wx' });

    const filename = safeBackupName(prefix);
    const output = path.join(folder, filename);
    const args = ['-czf', output, '-C', stage, 'database.backup', 'manifest.json'];
    if (roots.length) args.push('uploads');
    await runTar(args, stage);
    await verifyFullBackupArchive(output);
    return { folder, file: output, filename, manifest };
  } catch (error) {
    if (folder) await fsp.rm(folder, { recursive: true, force: true });
    fullBackupRunning = false;
    throw error;
  }
}

export async function cleanupFullBackup(result: FullBackupResult): Promise<void> {
  try { await fsp.rm(result.folder, { recursive: true, force: true }); }
  finally { fullBackupRunning = false; }
}

/** Save a scheduled archive atomically into configured persistent storage. */
export async function saveAutomaticFullBackup(directory: string): Promise<string> {
  const expected = getCommercialStorage('backups');
  if (path.relative(expected, directory) !== '' || !path.isAbsolute(directory)) throw new Error('Unsafe backup directory.');
  assertCommercialDirectory(directory);
  const result = await createFullBackupBundle('auto');
  try {
    assertCommercialDirectory(directory);
    const target = path.join(directory, result.filename);
    const partial = `${target}.${crypto.randomUUID()}.partial`;
    try {
      // A different temp volume can be used; COPYFILE_EXCL avoids overwrites.
      await fsp.copyFile(result.file, partial, fs.constants.COPYFILE_EXCL);
      if (process.platform !== 'win32') await fsp.chmod(partial, 0o600);
      await verifyFullBackupArchive(partial);
      await fsp.rename(partial, target);
    } catch (e) {
      await fsp.rm(partial, { force: true });
      throw e;
    }
    return target;
  } finally {
    await cleanupFullBackup(result);
  }
}

/** Used by isolated test fixtures; production path never restores any data. */
export function isFullBackupBusy(): boolean { return fullBackupRunning; }
