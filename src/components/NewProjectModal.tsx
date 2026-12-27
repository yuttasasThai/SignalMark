import { useEffect, useRef, useState } from 'react';
import { Film, ImagePlus, Minus, Plus, Scissors, Shield, Sparkles, Upload, X } from 'lucide-react';
import type { MediaAsset } from '../types';
import { DURATION_PRESETS, MAX_DURATION, MIN_DURATION, SAMPLE_SCENES, clampDuration } from '../types';

interface NewProjectModalProps {
  allowCancel: boolean;
  cancelLabel?: string;
  onCreate: (config: {
    title: string;
    subtitle: string;
    duration: number;
    media: MediaAsset;
  }) => void;
  onCancel?: () => void;
  onOpenAdmin?: () => void;
}

export function NewProjectModal({
  allowCancel,
  cancelLabel = 'ยกเลิก',
  onCreate,
  onCancel,
  onOpenAdmin,
}: NewProjectModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const previewUrlRef = useRef<string | null>(null);

  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [duration, setDuration] = useState(20);
  const [selectedMedia, setSelectedMedia] = useState<MediaAsset | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      // Only revoke preview URL if user cancels without transferring ownership to parent project
      if (previewUrlRef.current && allowCancel) {
        // Parent keeps URL when onCreate runs; we clear previewUrlRef.current inside handleSubmit
      }
    };
  }, [allowCancel]);

  const handleFile = (file: File) => {
    const isVideo = file.type.startsWith('video/');
    const isImage = file.type.startsWith('image/');
    if (!isVideo && !isImage) {
      setErrorMsg('กรุณาเลือกไฟล์รูปภาพหรือวิดีโอเท่านั้น (JPG, PNG, WebP, MP4, WebM)');
      return;
    }

    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }

    const url = URL.createObjectURL(file);
    previewUrlRef.current = url;
    setErrorMsg(null);

    const baseAsset: MediaAsset = {
      kind: isVideo ? 'video' : 'image',
      src: url,
      name: file.name,
      isSample: false,
    };
    setSelectedMedia(baseAsset);

    // Auto-fill project title from filename if still empty
    if (!title.trim()) {
      const stripped = file.name.replace(/\.[^/.]+$/, '').slice(0, 45);
      setTitle(stripped);
    }

    if (isVideo) {
      const probe = document.createElement('video');
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => {
        if (Number.isFinite(probe.duration) && probe.duration > 0) {
          const d = clampDuration(Math.min(MAX_DURATION, Math.max(MIN_DURATION, probe.duration)));
          setDuration(d);
          setSelectedMedia((prev) =>
            prev && prev.src === url ? { ...prev, sourceDuration: probe.duration } : prev
          );
        }
      };
      probe.src = url;
    }
  };

  const handleUseSample = () => {
    const sample = SAMPLE_SCENES[0];
    setErrorMsg(null);
    setSelectedMedia({ ...sample.media });
    if (!title.trim()) {
      setTitle(sample.name);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const finalTitle = title.trim();
    if (!finalTitle) {
      setErrorMsg('กรุณาตั้งชื่อโปรเจกต์ก่อนเริ่มใช้งาน');
      return;
    }
    if (!selectedMedia) {
      setErrorMsg('กรุณาโหลดรูปภาพหรือวิดีโอสำหรับโปรเจกต์');
      return;
    }
    // Ownership of blob URL transfers to App.tsx
    previewUrlRef.current = null;
    onCreate({
      title: finalTitle,
      subtitle: subtitle.trim(),
      duration: clampDuration(duration),
      media: selectedMedia,
    });
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-[#05070C]/90 backdrop-blur-sm p-3 sm:p-5">
      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f);
          e.target.value = '';
        }}
      />

      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg max-h-[92vh] flex flex-col rounded-2xl border border-slate-700/90 bg-[#0D121C] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 bg-[#090D14] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
              <Sparkles className="w-4.5 h-4.5 text-amber-400" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white leading-tight">สร้างโปรเจกต์ใหม่</h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                ตั้งชื่อโปรเจกต์ โหลดรูป/วิดีโอ และกำหนดความยาวคลิป
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                title="เข้าหน้าจัดการระบบ (Admin) และดาวน์โหลดโค้ด GitHub / Patch"
                className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg border border-amber-500/55 bg-amber-500/15 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 cursor-pointer whitespace-nowrap"
              >
                <Shield className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Admin</span>
              </button>
            )}
            {allowCancel && onCancel && (
              <button
                type="button"
                onClick={onCancel}
                aria-label="ปิดหน้าต่างสร้างโปรเจกต์"
                className="p-2 rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          {/* Project Title & Subtitle */}
          <div className="space-y-2.5">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-200 block">
                ชื่อโปรเจกต์ <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                maxLength={50}
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="เช่น วัดไฟบอร์ดอินเวอร์เตอร์ #1"
                autoFocus
                className="w-full h-10 px-3.5 rounded-xl border border-slate-700 bg-[#090D14] text-sm text-white placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400 block">
                คำอธิบายเพิ่มเติม (ไม่บังคับ)
              </label>
              <input
                type="text"
                maxLength={80}
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="เช่น จุดวัดแรงดันไฟตรงและสัญญาณ PWM"
                className="w-full h-9 px-3.5 rounded-xl border border-slate-800 bg-[#090D14] text-xs text-slate-200 placeholder:text-slate-600 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Media Picker */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-200">
                รูปภาพ หรือ วิดีโอ <span className="text-rose-400">*</span>
              </label>
              <button
                type="button"
                onClick={handleUseSample}
                className="text-[11px] text-cyan-400 hover:text-cyan-300 cursor-pointer"
              >
                ใช้ภาพตัวอย่างทดสอบ
              </button>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragOver(false);
                const f = e.dataTransfer.files?.[0];
                if (f) handleFile(f);
              }}
              onClick={() => fileRef.current?.click()}
              className={`relative rounded-xl border-2 border-dashed transition-colors cursor-pointer overflow-hidden ${
                isDragOver
                  ? 'border-amber-400 bg-amber-500/10'
                  : selectedMedia
                    ? 'border-emerald-500/60 bg-[#090D14]'
                    : 'border-slate-700 bg-[#090D14] hover:border-amber-500/60'
              }`}
            >
              {selectedMedia ? (
                <div className="p-2.5 flex items-center gap-3">
                  <div className="w-28 aspect-video rounded-lg overflow-hidden bg-black border border-slate-700 shrink-0">
                    {selectedMedia.kind === 'video' ? (
                      <video
                        src={selectedMedia.src}
                        muted
                        playsInline
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <img
                        src={selectedMedia.src}
                        alt={selectedMedia.name}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                      {selectedMedia.kind === 'video' ? (
                        <Film className="w-3.5 h-3.5" />
                      ) : (
                        <ImagePlus className="w-3.5 h-3.5" />
                      )}
                      {selectedMedia.kind === 'video' ? 'โหลดวิดีโอแล้ว' : 'โหลดรูปภาพแล้ว'}
                    </div>
                    <p className="text-xs text-slate-200 truncate">{selectedMedia.name}</p>
                    <span className="inline-block text-[10px] text-amber-400">
                      แตะเพื่อเปลี่ยนไฟล์
                    </span>
                  </div>
                </div>
              ) : (
                <div className="py-7 px-4 flex flex-col items-center justify-center gap-2 text-center">
                  <div className="w-11 h-11 rounded-full bg-slate-800/90 border border-slate-700 flex items-center justify-center">
                    <Upload className="w-5 h-5 text-amber-400" />
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-xs sm:text-sm font-semibold text-slate-100">
                      แตะเพื่อเลือกรูปภาพ หรือ วิดีโอ
                    </p>
                    <p className="text-[11px] text-slate-400">
                      รองรับ JPG, PNG, WebP, MP4, WebM (หรือวางไฟล์ที่นี่)
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Clip Duration Control (moved here from bottom bar; still editable in Settings menu!) */}
          <div className="rounded-xl border border-slate-800 bg-[#090D14] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5">
                <Scissors className="w-3.5 h-3.5 text-amber-400" />
                ความยาวคลิป (3–180 วินาที)
              </span>
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setDuration((d) => clampDuration(d - 1))}
                  disabled={duration <= MIN_DURATION}
                  className="w-6 h-6 rounded bg-slate-900 border border-slate-700 inline-flex items-center justify-center text-slate-300 disabled:opacity-35 cursor-pointer"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <input
                  type="number"
                  min={MIN_DURATION}
                  max={MAX_DURATION}
                  value={duration}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v)) setDuration(clampDuration(v));
                  }}
                  aria-label="ความยาวคลิปเป็นวินาที"
                  className="w-14 h-6 rounded bg-[#0D121C] border border-slate-700 text-center font-mono text-xs font-bold text-amber-300 focus:outline-none focus:border-amber-500 tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => setDuration((d) => clampDuration(d + 1))}
                  disabled={duration >= MAX_DURATION}
                  className="w-6 h-6 rounded bg-slate-900 border border-slate-700 inline-flex items-center justify-center text-slate-300 disabled:opacity-35 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>

            <input
              type="range"
              min={MIN_DURATION}
              max={MAX_DURATION}
              step={1}
              value={duration}
              onChange={(e) => setDuration(clampDuration(Number(e.target.value)))}
              aria-label="แถบปรับความยาวคลิป"
              className="studio-slider w-full"
            />

            <div className="grid grid-cols-5 gap-1">
              {DURATION_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDuration(preset)}
                  className={`py-1 rounded-md font-mono text-[11px] font-semibold border cursor-pointer tabular-nums ${
                    duration === preset
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'bg-[#0D121C] border-slate-800 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  {preset}วิ
                </button>
              ))}
            </div>
            <p className="text-[10px] text-slate-400">
              เริ่มงานแบบหน้าว่างไม่มีจุดมาร์กเดิม · แก้ไขความยาวคลิปภายหลังได้ในเมนูตั้งค่า
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-800 bg-[#090D14] flex items-center justify-end gap-2 shrink-0">
          {allowCancel && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="h-10 px-4 rounded-xl border border-slate-700 bg-slate-900 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              {cancelLabel}
            </button>
          )}
          <button
            type="submit"
            className="flex-1 sm:flex-initial h-10 px-6 rounded-xl bg-amber-500 text-slate-950 font-bold text-sm hover:bg-amber-400 active:bg-amber-600 cursor-pointer inline-flex items-center justify-center gap-2"
          >
            <Sparkles className="w-4 h-4" />
            เริ่มสร้างโปรเจกต์
          </button>
        </div>
      </form>
    </div>
  );
}
