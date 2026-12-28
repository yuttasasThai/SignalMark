import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileCode2,
  FileDiff,
  FolderArchive,
  GitBranch,
  History,
  Loader2,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';

interface RevisionHistoryEntry {
  revision: number;
  label: string;
  version: string;
  updatedAt: string;
  addedCount: number;
  modifiedCount: number;
  removedCount: number;
  totalFiles: number;
  summary: string;
}

interface ChecklistItem {
  path: string;
  label: string;
  ok: boolean;
}

interface RevisionManifest {
  appName: string;
  revision: number;
  label: string;
  version: string;
  updatedAt: string;
  isInitialRelease: boolean;
  totalFiles: number;
  totalBytes: number;
  fullZipName: string;
  fullZipBytes: number;
  patchZipName: string;
  patchZipBytes: number;
  patchDiffName: string;
  patchDiffBytes: number;
  added: string[];
  modified: string[];
  removed: string[];
  checklist: ChecklistItem[];
  history: RevisionHistoryEntry[];
}

interface SourceCodePanelProps {
  onToast: (message: string) => void;
}

const LAST_DOWNLOAD_REV_KEY = 'signalmark_last_downloaded_rev';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateTimeTh(iso: string): string {
  try {
    return new Date(iso).toLocaleString('th-TH', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 15000);
}

function isZipSignature(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 4) return false;
  const view = new Uint8Array(buf, 0, 4);
  // PK\x03\x04 or PK\x05\x06 (empty zip)
  return view[0] === 0x50 && view[1] === 0x4b && (view[2] === 0x03 || view[2] === 0x05);
}

function looksLikeHtml(text: string): boolean {
  const head = text.trimStart().slice(0, 120).toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html');
}

export function SourceCodePanel({ onToast }: SourceCodePanelProps) {
  const [manifest, setManifest] = useState<RevisionManifest | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<'full' | 'patch-zip' | 'patch-diff' | null>(null);
  const [lastDownloadedRev, setLastDownloadedRev] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(LAST_DOWNLOAD_REV_KEY);
      const parsed = raw ? parseInt(raw, 10) : 0;
      return Number.isFinite(parsed) ? parsed : 0;
    } catch {
      return 0;
    }
  });

  const archiveBase = `${import.meta.env.BASE_URL || '/'}source-archive`.replace(/\/{2,}/g, '/');

  const loadManifest = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const fetchOnce = async () => {
        const res = await fetch(`${archiveBase}/revision.json?t=${Date.now()}`, {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return await res.text();
      };

      let text = await fetchOnce();
      if (looksLikeHtml(text)) {
        // Retry once after unregistering any stale cache match for /source-archive/
        if ('caches' in window) {
          const keys = await caches.keys().catch(() => [] as string[]);
          await Promise.all(keys.map((k) => caches.open(k).then((c) => c.delete(`${archiveBase}/revision.json`))));
        }
        text = await fetchOnce();
      }
      if (looksLikeHtml(text)) {
        throw new Error(
          'หน้านี้ไม่พบชุดไฟล์ /source-archive/revision.json (อาจกำลังเปิดลิงก์เก่าหรือลิงก์ Shared ก่อนรีบิลด์) กรุณาเปิดหน้า Dev/Preview ล่าสุดแล้วกดลองโหลดใหม่ครับ'
        );
      }
      const data = JSON.parse(text) as RevisionManifest;
      if (!data || typeof data.revision !== 'number') {
        throw new Error('ข้อมูลเลขดิวิชั่นไม่ถูกต้อง');
      }
      setManifest(data);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : 'ไม่สามารถโหลดข้อมูลซอร์สโค้ดได้ กรุณาลองรีเฟรชอีกครั้ง'
      );
    } finally {
      setLoading(false);
    }
  }, [archiveBase]);

  useEffect(() => {
    void loadManifest();
  }, [loadManifest]);

  const markDownloaded = (rev: number) => {
    setLastDownloadedRev(rev);
    try {
      localStorage.setItem(LAST_DOWNLOAD_REV_KEY, String(rev));
    } catch {
      // Ignore storage errors
    }
  };

  const handleDownloadZip = async (type: 'full' | 'patch-zip') => {
    if (!manifest) return;
    const isFull = type === 'full';
    const url = isFull
      ? `${archiveBase}/full-source.zip?r=${manifest.revision}&t=${Date.now()}`
      : `${archiveBase}/latest-patch.zip?r=${manifest.revision}&t=${Date.now()}`;
    const fileName = isFull ? manifest.fullZipName : manifest.patchZipName;

    setDownloading(type);
    setErrorMsg(null);
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`ดาวน์โหลดไม่สำเร็จ (HTTP ${res.status})`);
      }
      const buf = await res.arrayBuffer();
      if (!isZipSignature(buf)) {
        throw new Error('ตรวจพบไฟล์ไม่ใช่ .zip (ไม่ใช่ไฟล์ .html ที่ผิดพลาด) กรุณารีสตาร์ทหรือ build ใหม่');
      }
      triggerBlobDownload(new Blob([buf], { type: 'application/zip' }), fileName);
      markDownloaded(manifest.revision);
      onToast(
        isFull
          ? `ดาวน์โหลดซอร์สโค้ดเต็ม ${manifest.label} (.zip) แล้ว`
          : `ดาวน์โหลดไฟล์ Patch ${manifest.label} (.zip) แล้ว`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถดาวน์โหลดไฟล์ .zip ได้');
    } finally {
      setDownloading(null);
    }
  };

  const handleDownloadDiff = async () => {
    if (!manifest) return;
    setDownloading('patch-diff');
    setErrorMsg(null);
    try {
      const res = await fetch(`${archiveBase}/latest.patch?r=${manifest.revision}&t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        throw new Error(`ดาวน์โหลดไม่สำเร็จ (HTTP ${res.status})`);
      }
      const text = await res.text();
      if (looksLikeHtml(text)) {
        throw new Error('ตรวจพบไฟล์ HTML แทนไฟล์ .patch กรุณารีสตาร์ทหรือ build ใหม่');
      }
      triggerBlobDownload(
        new Blob([text], { type: 'text/plain; charset=utf-8' }),
        manifest.patchDiffName
      );
      markDownloaded(manifest.revision);
      onToast(`ดาวน์โหลดไฟล์ Diff ${manifest.label} (.patch) แล้ว`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถดาวน์โหลดไฟล์ .patch ได้');
    } finally {
      setDownloading(null);
    }
  };

  if (loading) {
    return (
      <div className="py-12 flex flex-col items-center gap-3 text-xs text-slate-400">
        <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
        <span>กำลังตรวจสอบไฟล์ซอร์สโค้ดและเลขดิวิชั่น...</span>
      </div>
    );
  }

  if (!manifest) {
    return (
      <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 space-y-3 text-xs text-rose-200">
        <p>{errorMsg || 'ไม่พบข้อมูลซอร์สโค้ด'}</p>
        <button
          type="button"
          onClick={() => void loadManifest()}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 hover:text-white cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          ลองโหลดใหม่
        </button>
      </div>
    );
  }

  const hasNewUpdate = manifest.revision > lastDownloadedRev;
  const allChecksOk = manifest.checklist.every((c) => c.ok);
  const changedCount = manifest.added.length + manifest.modified.length + manifest.removed.length;

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* Current Revision Summary Card */}
      <div className="rounded-xl border border-slate-700/80 bg-[#090D14] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/50 font-mono text-xs font-bold text-amber-300">
                <GitBranch className="w-3.5 h-3.5" />
                {manifest.label}
              </span>
              <span className="font-mono text-xs font-semibold text-cyan-300">
                v{manifest.version}
              </span>
              {hasNewUpdate && (
                <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-[10px] font-semibold text-emerald-300">
                  {lastDownloadedRev === 0 ? 'พร้อมดาวน์โหลด' : 'มีอัปเดตใหม่'}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400">
              อัปเดตล่าสุด: {formatDateTimeTh(manifest.updatedAt)} · รวมทั้งหมด{' '}
              <span className="text-slate-200 font-semibold">{manifest.totalFiles} ไฟล์</span> (
              {formatBytes(manifest.totalBytes)})
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadManifest()}
            title="รีเฟรชข้อมูลดิวิชั่น"
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-700 bg-slate-900 text-[11px] text-slate-300 hover:text-white hover:border-slate-500 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            รีเฟรช
          </button>
        </div>

        {/* Download Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            disabled={downloading !== null}
            onClick={() => void handleDownloadZip('full')}
            className="flex flex-col items-start gap-1 p-3 rounded-xl bg-amber-500 text-slate-950 hover:bg-amber-400 active:bg-amber-600 transition-colors cursor-pointer disabled:opacity-60 text-left"
          >
            <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold">
              {downloading === 'full' ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <FolderArchive className="w-4 h-4 shrink-0" />
              )}
              ดาวน์โหลด Source Code เต็ม (.zip)
            </span>
            <span className="text-[11px] text-slate-900/80 font-mono">
              {manifest.fullZipName} · {formatBytes(manifest.fullZipBytes)}
            </span>
          </button>

          <button
            type="button"
            disabled={downloading !== null}
            onClick={() => void handleDownloadZip('patch-zip')}
            className="flex flex-col items-start gap-1 p-3 rounded-xl bg-cyan-500/15 border border-cyan-500/50 text-cyan-100 hover:bg-cyan-500/25 transition-colors cursor-pointer disabled:opacity-60 text-left"
          >
            <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold">
              {downloading === 'patch-zip' ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0 text-cyan-300" />
              ) : (
                <Download className="w-4 h-4 shrink-0 text-cyan-300" />
              )}
              โหลดไฟล์ Patch อัปเดต (.zip)
            </span>
            <span className="text-[11px] text-cyan-200/80 font-mono">
              {manifest.patchZipName} · {formatBytes(manifest.patchZipBytes)}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/90">
          <p className="text-[11px] text-slate-400">
            ตรวจสอบลายเซ็น ZIP จริงก่อนดาวน์โหลด — <strong className="text-slate-200">ไม่ใช่ไฟล์ .html</strong> พร้อมอัปโหลดขึ้น GitHub และ Deploy บน Vercel ได้ทันที
          </p>
          <button
            type="button"
            disabled={downloading !== null}
            onClick={() => void handleDownloadDiff()}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-700 bg-slate-900 text-[11px] font-medium text-slate-200 hover:border-amber-500/60 hover:text-amber-200 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {downloading === 'patch-diff' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileDiff className="w-3.5 h-3.5 text-amber-400" />
            )}
            โหลด Diff ({manifest.patchDiffName})
          </button>
        </div>
      </div>

      {/* Changed Files in Current Revision */}
      <div className="rounded-xl border border-slate-800 bg-[#090D14] p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-100 inline-flex items-center gap-1.5">
            <FileCode2 className="w-4 h-4 text-cyan-400" />
            รายการไฟล์ใน {manifest.label}
          </h3>
          <div className="flex items-center gap-2 text-[10px] font-mono">
            <span className="text-emerald-300">+{manifest.added.length} เพิ่ม</span>
            <span className="text-amber-300">~{manifest.modified.length} แก้ไข</span>
            <span className="text-rose-300">−{manifest.removed.length} ลบ</span>
          </div>
        </div>

        <p className="text-[11px] text-slate-400">
          {manifest.isInitialRelease
            ? 'รุ่นเริ่มต้น (Base Release): เมื่อมีการแก้ไขโค้ดครั้งถัดไป เลขดิวิชั่นจะรันเป็น rev.002, rev.003... อัตโนมัติ และไฟล์ Patch จะบรรจุเฉพาะไฟล์ที่เปลี่ยน'
            : `มีการเปลี่ยนแปลงรวม ${changedCount} ไฟล์จากดิวิชั่นก่อนหน้า — ไฟล์ Patch บรรจุเฉพาะไฟล์เหล่านี้เพื่อนำไปทับใน GitHub`}
        </p>

        <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-800 bg-[#0B0F17] p-2 space-y-1 font-mono text-[11px]">
          {manifest.modified.map((p) => (
            <div key={`mod-${p}`} className="text-amber-300 truncate">
              ~ {p}
            </div>
          ))}
          {manifest.added.slice(0, 40).map((p) => (
            <div key={`add-${p}`} className="text-emerald-300 truncate">
              + {p}
            </div>
          ))}
          {manifest.added.length > 40 && (
            <div className="text-slate-500 text-[10px]">
              ...และไฟล์เพิ่มใหม่อีก {manifest.added.length - 40} ไฟล์
            </div>
          )}
          {manifest.removed.map((p) => (
            <div key={`rem-${p}`} className="text-rose-300 truncate line-through">
              − {p}
            </div>
          ))}
        </div>
      </div>

      {/* GitHub & Vercel Readiness Checklist */}
      <div className="rounded-xl border border-slate-800 bg-[#090D14] p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-100 inline-flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            ตรวจสอบความครบถ้วนก่อนขึ้น GitHub / Vercel
          </h3>
          <span
            className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
              allChecksOk
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
            }`}
          >
            {allChecksOk ? 'ครบทุกไฟล์' : 'บางไฟล์ยังไม่พบ'}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
          {manifest.checklist.map((item) => (
            <div
              key={item.path}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#0D121C] border border-slate-800/90"
            >
              {item.ok ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              ) : (
                <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              )}
              <span className="text-slate-300 truncate">{item.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Revision History */}
      <div className="rounded-xl border border-slate-800 bg-[#090D14] p-3.5 space-y-2">
        <h3 className="text-xs font-semibold text-slate-100 inline-flex items-center gap-1.5">
          <History className="w-4 h-4 text-amber-400" />
          ประวัติเลขดิวิชั่น (Revision History)
        </h3>
        <div className="space-y-1.5 max-h-40 overflow-y-auto">
          {manifest.history.map((h) => (
            <div
              key={h.revision}
              className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#0D121C] border border-slate-800/90 text-[11px]"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono font-bold text-amber-300 shrink-0">{h.label}</span>
                <span className="text-slate-300 truncate">{h.summary}</span>
              </div>
              <span className="text-[10px] text-slate-500 whitespace-nowrap">
                {formatDateTimeTh(h.updatedAt)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
