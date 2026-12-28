import fs from 'fs/promises';
import path from 'path';
import { assertCommercialDirectory, getCommercialStorage } from '../config/commercialIsolation';
import { saveAutomaticFullBackup, isFullBackupBusy } from './fullBackup.service';

const AUTO_REGEX = /^bubiq-full-auto-(\d{4}-\d{2}-\d{2})T\d{2}-\d{2}-\d{2}-\d{3}Z\.tar\.gz$/;
let schedulerStarted = false;
let jobRunning = false;
let lastAttemptTime = 0;

/** Non-destructive selection: only files with our exact auto-generated filename may be deleted. */
export function selectBackupsForRetention(files: string[]): Set<string> {
  const eligible = files.filter((f) => AUTO_REGEX.test(f)).sort().reverse();
  const keep = new Set<string>();
  const daily = new Set<string>();
  const weekly = new Set<string>();
  const monthly = new Set<string>();
  const yearly = new Set<string>();
  for (const file of eligible) {
    const date = file.match(AUTO_REGEX)![1];
    const week = isoWeek(date);
    const month = date.slice(0, 7);
    const year = date.slice(0, 4);
    if (!daily.has(date) && daily.size < 7) { daily.add(date); keep.add(file); }
    if (!weekly.has(week) && weekly.size < 4) { weekly.add(week); keep.add(file); }
    if (!monthly.has(month) && monthly.size < 12) { monthly.add(month); keep.add(file); }
    if (!yearly.has(year) && yearly.size < 5) { yearly.add(year); keep.add(file); }
  }
  if (eligible.length) keep.add(eligible[0]);
  return keep;
}

function isoWeek(dateString: string): string {
  const date = new Date(`${dateString}T00:00:00Z`);
  const year = date.getUTCFullYear();
  const weekday = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - weekday);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${date.getUTCFullYear()}-${String(weekNo).padStart(2, '0')}-${year}`;
}

async function removeExpiredAutoBackups(directory: string): Promise<void> {
  validBackupDir(directory);
  const names = await fs.readdir(directory);
  const keep = selectBackupsForRetention(names);
  for (const file of names) {
    if (AUTO_REGEX.test(file) && !keep.has(file)) {
      const target = path.join(directory, file);
      const stat = await fs.lstat(target);
      if (stat.isFile() && !stat.isSymbolicLink()) {
        await fs.unlink(target);
      }
    }
  }
}

function validBackupDir(directory: string) {
  const expected = getCommercialStorage('backups');
  if (!path.isAbsolute(directory) || path.relative(expected, directory) !== '') throw new Error('Unsafe backup directory.');
  assertCommercialDirectory(directory);
}

/** Only runs while Bubiq backend process is running; no Windows service installed. */
export function startAutomaticBackupScheduler(): void {
  if (schedulerStarted || process.env.BACKUP_AUTO_ENABLED !== 'true') return;
  const target = process.env.BACKUP_DIR?.trim();
  if (!target) {
    console.warn('[Bubiq Backup] Backup otomatis tidak aktif: BACKUP_DIR wajib diisi.');
    return;
  }
  const directory = path.resolve(target);
  try { validBackupDir(directory); }
  catch (err) {
    console.warn('[Bubiq Backup] Konfigurasi BACKUP_DIR tidak aman:', err instanceof Error ? err.message : 'invalid');
    return;
  }
  const hourRaw = Number(process.env.BACKUP_AUTO_HOUR ?? 20);
  if (!Number.isInteger(hourRaw) || hourRaw < 0 || hourRaw > 23) {
    console.warn('[Bubiq Backup] BACKUP_AUTO_HOUR harus 0 sampai 23.');
    return;
  }
  schedulerStarted = true;
  console.log(`[Bubiq Backup] Auto backup aktif (jam lokal ${hourRaw}:00), folder terkonfigurasi.`);

  async function tick() {
    const now = new Date();
    if (now.getHours() < hourRaw || jobRunning || isFullBackupBusy()) return;
    if (Date.now() - lastAttemptTime < 30 * 60 * 1000) return;
    lastAttemptTime = Date.now();
    jobRunning = true;
    try {
      validBackupDir(directory);
      const dateNow = new Date();
      const today = `${dateNow.getFullYear()}-${String(dateNow.getMonth() + 1).padStart(2, '0')}-${String(dateNow.getDate()).padStart(2, '0')}`;
      // Filename uses UTC; check archive mtime in LOCAL calendar to handle timezone +07.
      const names = (await fs.readdir(directory)).filter(name => AUTO_REGEX.test(name));
      for (const name of names) {
        const st = await fs.stat(path.join(directory, name));
        const d = new Date(st.mtimeMs);
        const dLocal = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        if (dLocal === today) return;
      }
      await saveAutomaticFullBackup(directory);
      console.log('[Bubiq Backup] Backup otomatis berhasil dibuat dan diverifikasi.');
      await removeExpiredAutoBackups(directory);
    } catch (error) {
      console.error('[Bubiq Backup] Backup otomatis gagal:', error instanceof Error ? error.message : 'error tidak dikenal');
    } finally {
      jobRunning = false;
    }
  }

  const interval = setInterval(() => void tick(), 10 * 60 * 1000);
  interval.unref();
  const initial = setTimeout(() => void tick(), 10_000);
  initial.unref();
}
