import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { createTwoFilesPatch } from 'diff';
import { strToU8, zipSync } from 'fflate';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Inlined from vite-plugins/sourcePackager.ts so Vercel builds never fail if vite-plugins/ is omitted from GitHub.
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

interface RevisionState {
  revision: number;
  version: string;
  updatedAt: string;
  fileHashes: Record<string, string>;
  history: RevisionHistoryEntry[];
}

interface ChecklistItem {
  path: string;
  label: string;
  ok: boolean;
}

export interface PublicRevisionManifest {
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

const EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  'dev-dist',
  '.git',
  'coverage',
  '.vercel',
  '.revision-baselines',
  '.aistudio',
  'source-archive',
]);

const EXCLUDED_FILES = new Set([
  '.DS_Store',
  'Thumbs.db',
  'bun.lock',
  'package-lock.json',
  '.revision-state.json',
]);

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.css',
  '.html',
  '.md',
  '.txt',
  '.svg',
  '.rules',
  '.yml',
  '.yaml',
  '.example',
  '.npmrc',
  '.gitignore',
]);

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_DIFF_FILE_BYTES = 220 * 1024;

function isExcludedEnvFile(fileName: string): boolean {
  if (fileName === '.env.example') return false;
  return fileName === '.env' || fileName.startsWith('.env.');
}

function isTextFile(relPath: string): boolean {
  const base = path.basename(relPath);
  if (base === '.npmrc' || base === '.gitignore' || base === '.env.example') return true;
  const ext = path.extname(relPath).toLowerCase();
  return TEXT_EXTENSIONS.has(ext);
}

function formatRevLabel(rev: number): string {
  return `rev.${String(rev).padStart(3, '0')}`;
}

function formatVersion(rev: number): string {
  return `1.0.${rev}`;
}

function sha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function collectProjectFiles(rootDir: string): Array<{ relPath: string; absPath: string; data: Buffer; hash: string }> {
  const results: Array<{ relPath: string; absPath: string; data: Buffer; hash: string }> = [];

  const walk = (dir: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const name = entry.name;
      const fullPath = path.join(dir, name);
      const relPath = path.relative(rootDir, fullPath).split(path.sep).join('/');

      if (entry.isDirectory()) {
        if (
          EXCLUDED_DIRS.has(name) ||
          relPath === 'public/source-archive' ||
          relPath === 'public/assets/aistudio'
        ) {
          continue;
        }
        walk(fullPath);
        continue;
      }

      if (!entry.isFile()) continue;
      if (EXCLUDED_FILES.has(name)) continue;
      if (isExcludedEnvFile(name)) continue;
      if (name.endsWith('.log')) continue;

      try {
        const stat = fs.statSync(fullPath);
        if (stat.size > MAX_FILE_BYTES) continue;
        const data = fs.readFileSync(fullPath);
        results.push({ relPath, absPath: fullPath, data, hash: sha256(data) });
      } catch {
        // Skip unreadable transient files
      }
    }
  };

  walk(rootDir);
  results.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return results;
}

function buildGithubReadme(label: string, version: string): string {
  return `# SignalMark Studio (${label} · v${version})

โปรแกรมตัดต่อสื่อการสอน ปักจุดมาร์กวัดค่าไฟและสัญญาณ พร้อมโหมดจอคู่ (ภาพต้นแบบ + ภาพซูม), เสียงติ๊ก, ระบบ Admin / ลิงก์ผู้ใช้ และ PWA

## การติดตั้งและรันโปรเจกต์
\`\`\`bash
npm install --legacy-peer-deps
npm run dev
\`\`\`

## การ Build สำหรับ Production / Vercel
\`\`\`bash
npm run build
\`\`\`

- Output Directory: \`dist\`
- Install Command: \`npm install --legacy-peer-deps\`
- ตั้งค่า Environment Variables ตามไฟล์ \`.env.example\` (ไม่ควรอัปโหลดไฟล์ \`.env\` ที่มีรหัสลับขึ้น GitHub)
`;
}

function buildPatchReadme(
  label: string,
  prevLabel: string | null,
  added: string[],
  modified: string[],
  removed: string[]
): string {
  const lines = [
    `# SignalMark Studio Patch (${label})`,
    '',
    prevLabel ? `อัปเดตจาก: ${prevLabel} → ${label}` : `รุ่นเริ่มต้น (Base Release): ${label}`,
    '',
    '## สรุปการเปลี่ยนแปลง',
    `- ไฟล์เพิ่มใหม่: ${added.length} ไฟล์`,
    `- ไฟล์ที่แก้ไข: ${modified.length} ไฟล์`,
    `- ไฟล์ที่ลบออก: ${removed.length} ไฟล์`,
    '',
  ];

  if (added.length > 0) {
    lines.push('### เพิ่มใหม่');
    for (const f of added) lines.push(`- ${f}`);
    lines.push('');
  }
  if (modified.length > 0) {
    lines.push('### แก้ไข');
    for (const f of modified) lines.push(`- ${f}`);
    lines.push('');
  }
  if (removed.length > 0) {
    lines.push('### ลบออก (ให้ลบไฟล์เหล่านี้ใน GitHub / โปรเจกต์เดิม)');
    for (const f of removed) lines.push(`- ${f}`);
    lines.push('');
  }

  lines.push('## วิธีอัปเดตขึ้น GitHub / โปรเจกต์เดิม');
  lines.push('1. คัดลอกไฟล์ในโฟลเดอร์ย่อยทั้งหมดจากไฟล์ Patch `.zip` นี้ ไปวางทับในโฟลเดอร์โปรเจกต์เดิมตามโครงสร้าง path เดิม');
  lines.push('2. หรือใช้คำสั่ง Git: `git apply changes.patch`');
  lines.push('3. จากนั้น commit และ push ขึ้น GitHub เพื่ออัปเดต Vercel อัตโนมัติ');
  return lines.join('\n');
}

function safeReadJson<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
  } catch {
    return null;
  }
}

export function generateSourceArchive(rootDir: string): PublicRevisionManifest | null {
  if (process.env.DISABLE_SOURCE_PACKAGER === 'true') return null;

  const outDir = path.join(rootDir, 'public', 'source-archive');
  const statePath = path.join(rootDir, '.revision-state.json');
  const baselineDir = path.join(rootDir, '.revision-baselines');
  const baselinePath = path.join(baselineDir, 'latest.json');
  const existingManifestPath = path.join(outDir, 'revision.json');

  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(baselineDir, { recursive: true });

  const files = collectProjectFiles(rootDir);
  const currentHashes: Record<string, string> = {};
  const fileMap = new Map<string, { data: Buffer; hash: string }>();
  let totalBytes = 0;

  for (const f of files) {
    currentHashes[f.relPath] = f.hash;
    fileMap.set(f.relPath, { data: f.data, hash: f.hash });
    totalBytes += f.data.length;
  }

  const prevState = safeReadJson<RevisionState>(statePath);
  const prevBaseline = safeReadJson<Record<string, string>>(baselinePath) ?? {};
  const existingManifest = safeReadJson<PublicRevisionManifest>(existingManifestPath);

  const isFirstRun = !prevState || prevState.revision < 1;
  const added: string[] = [];
  const modified: string[] = [];
  const removed: string[] = [];

  if (isFirstRun) {
    for (const f of files) added.push(f.relPath);
  } else {
    for (const f of files) {
      const oldHash = prevState.fileHashes[f.relPath];
      if (!oldHash) {
        added.push(f.relPath);
      } else if (oldHash !== f.hash) {
        modified.push(f.relPath);
      }
    }
    for (const oldPath of Object.keys(prevState.fileHashes)) {
      if (!currentHashes[oldPath]) {
        removed.push(oldPath);
      }
    }
  }

  const hasChanges = isFirstRun || added.length > 0 || modified.length > 0 || removed.length > 0;
  const fullZipExists = fs.existsSync(path.join(outDir, 'full-source.zip'));
  const patchZipExists = fs.existsSync(path.join(outDir, 'latest-patch.zip'));
  const patchDiffExists = fs.existsSync(path.join(outDir, 'latest.patch'));

  // Nothing changed and all output artifacts already exist — keep exact revision untouched!
  if (!hasChanges && existingManifest && fullZipExists && patchZipExists && patchDiffExists) {
    return existingManifest;
  }

  const nextRevision = isFirstRun ? 1 : hasChanges ? prevState.revision + 1 : prevState.revision;
  const label = formatRevLabel(nextRevision);
  const version = formatVersion(nextRevision);
  const prevLabel = isFirstRun ? null : formatRevLabel(prevState.revision);
  const nowIso = new Date().toISOString();

  const summary = isFirstRun
    ? `ชุดซอร์สโค้ดเริ่มต้น (${files.length} ไฟล์) พร้อมขึ้น GitHub และ Vercel`
    : [
        added.length ? `เพิ่ม ${added.length}` : '',
        modified.length ? `แก้ไข ${modified.length}` : '',
        removed.length ? `ลบ ${removed.length}` : '',
      ]
        .filter(Boolean)
        .join(' · ') + ' ไฟล์';

  // Preserve previous diff lists when regenerating missing artifacts without new code edits
  const effectiveAdded = hasChanges ? added : (existingManifest?.added ?? []);
  const effectiveModified = hasChanges ? modified : (existingManifest?.modified ?? []);
  const effectiveRemoved = hasChanges ? removed : (existingManifest?.removed ?? []);

  const history: RevisionHistoryEntry[] = isFirstRun
    ? [
        {
          revision: nextRevision,
          label,
          version,
          updatedAt: nowIso,
          addedCount: effectiveAdded.length,
          modifiedCount: 0,
          removedCount: 0,
          totalFiles: files.length,
          summary,
        },
      ]
    : hasChanges
      ? [
          {
            revision: nextRevision,
            label,
            version,
            updatedAt: nowIso,
            addedCount: effectiveAdded.length,
            modifiedCount: effectiveModified.length,
            removedCount: effectiveRemoved.length,
            totalFiles: files.length,
            summary,
          },
          ...(prevState.history ?? []),
        ].slice(0, 50)
      : prevState.history ?? [];

  const nextState: RevisionState = {
    revision: nextRevision,
    version,
    updatedAt: hasChanges ? nowIso : prevState.updatedAt,
    fileHashes: currentHashes,
    history,
  };

  // Build unified patch text (standard `git apply` format)
  const diffChunks: string[] = [
    `# SignalMark Studio Patch`,
    `# Revision: ${label} (v${version})`,
    `# From: ${prevLabel ?? 'INITIAL'}`,
    `# Generated: ${nowIso}`,
    `# Summary: ${summary}`,
    '',
  ];

  const changedForPatch = isFirstRun ? [] : [...effectiveAdded, ...effectiveModified];

  if (isFirstRun) {
    diffChunks.push(`# Initial Base Release (${files.length} files)`);
    for (const f of files) {
      diffChunks.push(`+ ${f.relPath}`);
    }
  } else {
    for (const rel of changedForPatch) {
      const entry = fileMap.get(rel);
      if (!entry) continue;
      if (!isTextFile(rel) || entry.data.length > MAX_DIFF_FILE_BYTES) {
        diffChunks.push(`# [binary or large file updated] ${rel} (${entry.data.length} bytes)`);
        diffChunks.push('');
        continue;
      }
      const oldText = Object.prototype.hasOwnProperty.call(prevBaseline, rel)
        ? prevBaseline[rel]
        : '';
      const newText = entry.data.toString('utf-8');
      const patchText = createTwoFilesPatch(`a/${rel}`, `b/${rel}`, oldText, newText, '', '', {
        context: 3,
      });
      diffChunks.push(patchText);
      diffChunks.push('');
    }
    for (const rel of effectiveRemoved) {
      if (isTextFile(rel) && Object.prototype.hasOwnProperty.call(prevBaseline, rel)) {
        const patchText = createTwoFilesPatch(`a/${rel}`, `/dev/null`, prevBaseline[rel], '', '', '', {
          context: 3,
        });
        diffChunks.push(patchText);
        diffChunks.push('');
      } else {
        diffChunks.push(`# [deleted] ${rel}`);
      }
    }
  }

  const patchDiffString = diffChunks.join('\n');
  const patchDiffBytes = Buffer.from(patchDiffString, 'utf-8');

  // Build Full Source ZIP (for GitHub upload — zero .html-only hack, complete real project)
  const fullZipEntries: Record<string, Uint8Array> = {};
  for (const f of files) {
    fullZipEntries[f.relPath] = new Uint8Array(f.data);
  }
  fullZipEntries['.revision-state.json'] = strToU8(JSON.stringify(nextState, null, 2));
  fullZipEntries['REVISION.json'] = strToU8(
    JSON.stringify(
      {
        appName: 'SignalMark Studio',
        revision: nextRevision,
        label,
        version,
        updatedAt: nextState.updatedAt,
        totalFiles: files.length,
        history,
      },
      null,
      2
    )
  );
  if (!fileMap.has('README.md')) {
    fullZipEntries['README.md'] = strToU8(buildGithubReadme(label, version));
  }

  const fullZipU8 = zipSync(fullZipEntries, { level: 6 });

  // Build Patch ZIP (changed/added files + changes.patch + PATCH_INFO.json + PATCH_README.md)
  const patchZipEntries: Record<string, Uint8Array> = {};
  const filesForPatchZip = isFirstRun ? files.map((f) => f.relPath) : changedForPatch;

  for (const rel of filesForPatchZip) {
    const entry = fileMap.get(rel);
    if (!entry) continue;
    patchZipEntries[rel] = new Uint8Array(entry.data);
  }
  patchZipEntries['changes.patch'] = new Uint8Array(patchDiffBytes);
  patchZipEntries['PATCH_README.md'] = strToU8(
    buildPatchReadme(label, prevLabel, effectiveAdded, effectiveModified, effectiveRemoved)
  );
  patchZipEntries['PATCH_INFO.json'] = strToU8(
    JSON.stringify(
      {
        appName: 'SignalMark Studio',
        fromRevision: isFirstRun ? null : prevState.revision,
        fromLabel: prevLabel,
        toRevision: nextRevision,
        toLabel: label,
        version,
        updatedAt: nextState.updatedAt,
        isInitialRelease: isFirstRun,
        added: effectiveAdded,
        modified: effectiveModified,
        removed: effectiveRemoved,
      },
      null,
      2
    )
  );

  const patchZipU8 = zipSync(patchZipEntries, { level: 6 });

  // Verify GitHub & Vercel readiness checklist
  const requiredChecks: Array<{ path: string; label: string; isPrefix?: boolean }> = [
    { path: 'package.json', label: 'package.json (Dependencies & Build Script)' },
    { path: 'vite.config.ts', label: 'vite.config.ts (Vite + Tailwind + PWA)' },
    { path: 'tsconfig.json', label: 'tsconfig.json (TypeScript Config)' },
    { path: 'index.html', label: 'index.html (Vite Entry Point)' },
    { path: 'vercel.json', label: 'vercel.json (Vercel SPA & Header Rules)' },
    { path: '.npmrc', label: '.npmrc (ป้องกัน npm peer error)' },
    { path: 'src/', label: 'src/ (ซอร์สโค้ด React/TypeScript ทั้งหมด)', isPrefix: true },
    { path: 'public/', label: 'public/ (ไอคอน PWA ครบขนาด)', isPrefix: true },
  ];

  const checklist: ChecklistItem[] = requiredChecks.map((item) => ({
    path: item.path,
    label: item.label,
    ok: item.isPrefix
      ? files.some((f) => f.relPath.startsWith(item.path))
      : fileMap.has(item.path),
  }));

  const manifest: PublicRevisionManifest = {
    appName: 'SignalMark Studio',
    revision: nextRevision,
    label,
    version,
    updatedAt: nextState.updatedAt,
    isInitialRelease: isFirstRun,
    totalFiles: files.length,
    totalBytes,
    fullZipName: `SignalMark-Studio-${label}-full.zip`,
    fullZipBytes: fullZipU8.byteLength,
    patchZipName: `SignalMark-Studio-${label}-patch.zip`,
    patchZipBytes: patchZipU8.byteLength,
    patchDiffName: `SignalMark-Studio-${label}.patch`,
    patchDiffBytes: patchDiffBytes.byteLength,
    added: effectiveAdded,
    modified: effectiveModified,
    removed: effectiveRemoved,
    checklist,
    history,
  };

  // Write generated outputs cleanly
  fs.writeFileSync(path.join(outDir, 'full-source.zip'), fullZipU8);
  fs.writeFileSync(path.join(outDir, 'latest-patch.zip'), patchZipU8);
  fs.writeFileSync(path.join(outDir, 'latest.patch'), patchDiffBytes);
  fs.writeFileSync(path.join(outDir, 'revision.json'), JSON.stringify(manifest, null, 2), 'utf-8');

  // Persist revision state & text baseline ONLY when files changed (avoid dirtying timestamps)
  if (hasChanges) {
    fs.writeFileSync(statePath, JSON.stringify(nextState, null, 2), 'utf-8');
    const nextBaseline: Record<string, string> = {};
    for (const f of files) {
      if (isTextFile(f.relPath) && f.data.length <= MAX_DIFF_FILE_BYTES) {
        nextBaseline[f.relPath] = f.data.toString('utf-8');
      }
    }
    fs.writeFileSync(baselinePath, JSON.stringify(nextBaseline), 'utf-8');
  }

  return manifest;
}

export function sourcePackagerPlugin(): Plugin {
  let rootDir = process.cwd();
  let isBuild = false;
  let lastRunAt = 0;

  const ensureArchive = (force = false) => {
    const outDir = path.join(rootDir, 'public', 'source-archive');
    const missing =
      !fs.existsSync(path.join(outDir, 'revision.json')) ||
      !fs.existsSync(path.join(outDir, 'full-source.zip')) ||
      !fs.existsSync(path.join(outDir, 'latest-patch.zip')) ||
      !fs.existsSync(path.join(outDir, 'latest.patch'));
    const now = Date.now();
    if (!force && !missing && now - lastRunAt < 1500) return;
    lastRunAt = now;
    try {
      generateSourceArchive(rootDir);
    } catch (err) {
      console.warn('[source-packager] failed to generate archive:', err);
    }
  };

  return {
    name: 'signalmark-source-packager',
    configResolved(config) {
      rootDir = config.root;
      isBuild = config.command === 'build';
    },
    buildStart() {
      ensureArchive(false);
    },
    configureServer(server) {
      // Serve /source-archive/* directly from disk so SPA HTML fallback can never hijack downloads
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url || '';
        const pathname = rawUrl.split('?')[0];
        if (!pathname.startsWith('/source-archive/')) {
          return next();
        }
        const fileName = path.basename(pathname);
        if (!['revision.json', 'full-source.zip', 'latest-patch.zip', 'latest.patch'].includes(fileName)) {
          return next();
        }
        ensureArchive(false);
        const filePath = path.join(rootDir, 'public', 'source-archive', fileName);
        if (!fs.existsSync(filePath)) {
          ensureArchive(true);
        }
        if (!fs.existsSync(filePath)) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'source archive not generated yet' }));
          return;
        }
        const contentType = fileName.endsWith('.json')
          ? 'application/json; charset=utf-8'
          : fileName.endsWith('.zip')
            ? 'application/zip'
            : 'text/plain; charset=utf-8';
        res.statusCode = 200;
        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        const buf = fs.readFileSync(filePath);
        res.setHeader('Content-Length', String(buf.byteLength));
        res.end(buf);
      });
    },
    closeBundle(error?: Error) {
      if (error || !isBuild) return;
      ensureArchive(false);
      const srcArchive = path.join(rootDir, 'public', 'source-archive');
      const distArchive = path.join(rootDir, 'dist', 'source-archive');
      if (fs.existsSync(path.join(rootDir, 'dist')) && fs.existsSync(srcArchive)) {
        fs.cpSync(srcArchive, distArchive, { recursive: true, force: true });
      }
    },
  };
}


export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      sourcePackagerPlugin(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['apple-touch-icon.png', 'icon.svg', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'],
        manifest: {
          id: '/',
          name: 'SignalMark Studio',
          short_name: 'SignalMark',
          description: 'โปรแกรมตัดต่อสื่อการสอน ปักจุดมาร์กวัดค่าไฟและสัญญาณ พร้อมเสียงติ๊กและส่งออกวิดีโอ',
          theme_color: '#0B0F17',
          background_color: '#0B0F17',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          globIgnores: ['source-archive/**', '**/source-archive/**'],
          navigateFallbackDenylist: [/^\/source-archive\//, /^\/api\//],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
