import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  ChevronDown,
  CircleDot,
  FolderDown,
  ImagePlus,
  KeyRound,
  Layers,
  LayoutGrid,
  Music,
  Shield,
  Sparkles,
  Square,
  Trash2,
  Upload,
  User as UserIcon,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  BgmTrackId,
  CalloutStyle,
  DisplayMode,
  StageLayoutMode,
  StudioProject,
  TickProfile,
} from '../types';
import { BGM_TRACK_OPTIONS, TICK_PROFILE_OPTIONS } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  project: StudioProject;
  activeSampleId: string | null;
  onTriggerUpload: () => void;
  onOpenPreview: () => void;
  onCycleSample: () => void;
  onResetProject: () => void;
  onOpenExport: () => void;
  onChangeCalloutStyle: (style: CalloutStyle) => void;
  onChangeDisplayMode: (mode: DisplayMode) => void;
  onChangeStageLayout?: (layout: StageLayoutMode) => void;
  onToggleVideoMute: () => void;
  onChangeVideoVolume: (volume: number) => void;
  onToggleTick: () => void;
  onChangeTickProfile: (profile: TickProfile) => void;
  onChangeTickVolume: (volume: number) => void;
  onTestTick: (profile?: TickProfile) => void;
  onChangeBgmTrack: (track: BgmTrackId) => void;
  onUploadBgm: (file: File) => void;
  onRemoveBgm: () => void;
  onChangeBgmVolume: (volume: number) => void;
  onToggleBgmMute: () => void;
  onPreviewBgm: (track?: BgmTrackId) => void;
  onUploadLogo: (file: File) => void;
  onToggleShowLogo: () => void;
  onRemoveLogo: () => void;
  onOpenAdmin: () => void;
  userSession?: { displayName: string } | null;
  onOpenChangePassword?: () => void;
}

export function TopBar({
  project,
  onTriggerUpload,
  onOpenPreview,
  onCycleSample,
  onResetProject,
  onOpenExport,
  onChangeCalloutStyle,
  onChangeDisplayMode,
  onChangeStageLayout,
  onToggleVideoMute,
  onChangeVideoVolume,
  onToggleTick,
  onChangeTickProfile,
  onChangeTickVolume,
  onTestTick,
  onChangeBgmTrack,
  onUploadBgm,
  onRemoveBgm,
  onChangeBgmVolume,
  onToggleBgmMute,
  onPreviewBgm,
  onUploadLogo,
  onToggleShowLogo,
  onRemoveLogo,
  onOpenAdmin,
  userSession,
  onOpenChangePassword,
}: TopBarProps) {
  const [openMenu, setOpenMenu] = useState<'display' | 'audio' | 'logo' | null>(null);
  const menuWrapRef = useRef<HTMLDivElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const bgmInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [openMenu]);

  return (
    <header className="h-14 border-b border-slate-800/90 bg-[#0D121C] px-2 sm:px-3 lg:px-5 flex items-center justify-between gap-1.5 sm:gap-2 shrink-0 relative z-40">
      {/* Hidden Logo Upload Input */}
      <input
        ref={logoInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onUploadLogo(file);
          e.target.value = '';
        }}
      />

      {/* Hidden Background Music Upload Input */}
      <input
        ref={bgmInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onUploadBgm(file);
          e.target.value = '';
        }}
      />

      {/* Zone 1: Brand mark (icon always visible, wordmark from 480px+) */}
      <div className="flex items-center gap-2 shrink-0">
        <img
          src="/pwa-192x192.png"
          alt="SignalMark"
          className="w-7 h-7 rounded-lg border border-slate-700/80 shrink-0"
        />
        <span className="hidden min-[480px]:inline text-base lg:text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap">
          SignalMark
        </span>
      </div>

      {/* Zone 2: Center Menu Buttons (compact icon buttons on narrow mobile, no overflow clipping) */}
      <div ref={menuWrapRef} className="flex-1 min-w-0 flex items-center justify-center sm:justify-start gap-1 sm:gap-1.5">
        {/* Display Style & Mode Menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'display' ? null : 'display'))}
            aria-expanded={openMenu === 'display'}
            title="การแสดงผล"
            className={`inline-flex items-center justify-center gap-1 h-8 w-8 sm:w-auto sm:px-2.5 rounded-lg border text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
              openMenu === 'display'
                ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                : 'border-slate-800 bg-slate-900/90 text-slate-200 hover:border-slate-600 hover:text-white'
            }`}
          >
            {project.calloutStyle === 'circle' ? (
              <CircleDot className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            ) : (
              <Square className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            )}
            <span className="hidden md:inline">การแสดงผล</span>
            <ChevronDown className="w-3 h-3 opacity-70 hidden sm:inline shrink-0" />
          </button>

          {openMenu === 'display' && (
            <div className="fixed sm:absolute left-3 right-3 sm:left-0 sm:right-auto top-[60px] sm:top-full sm:mt-1.5 z-50 sm:w-64 rounded-xl bg-[#0D121C] border border-slate-700 shadow-2xl p-3 space-y-3">
              {onChangeStageLayout && (
                <div className="space-y-1.5 pb-2.5 border-b border-slate-800">
                  <span className="text-[11px] font-semibold text-slate-300 block">
                    รูปแบบหน้าจอ
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => onChangeStageLayout('split')}
                      className={`inline-flex items-center justify-center gap-1 py-2 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                        (project.stageLayout ?? 'split') === 'split'
                          ? 'bg-cyan-500/20 border-cyan-500/70 text-cyan-200'
                          : 'bg-[#090D14] border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                      จอคู่ (ซูมบน/ล่าง)
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeStageLayout('single')}
                      className={`inline-flex items-center justify-center gap-1 py-2 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                        project.stageLayout === 'single'
                          ? 'bg-amber-500/20 border-amber-500/70 text-amber-200'
                          : 'bg-[#090D14] border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Square className="w-3.5 h-3.5 shrink-0" />
                      จอเดี่ยว
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold text-slate-300 block">
                  รูปแบบผลวัด
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onChangeCalloutStyle('circle')}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                      project.calloutStyle === 'circle'
                        ? 'bg-amber-500/20 border-amber-500/70 text-amber-200'
                        : 'bg-[#090D14] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <CircleDot className="w-3.5 h-3.5" />
                    วงกลม
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeCalloutStyle('card')}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                      project.calloutStyle === 'card'
                        ? 'bg-cyan-500/20 border-cyan-500/70 text-cyan-200'
                        : 'bg-[#090D14] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Square className="w-3.5 h-3.5" />
                    การ์ดเต็ม
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 pt-2.5 border-t border-slate-800">
                <span className="text-[11px] font-semibold text-slate-300 block">
                  โหมดการขึ้นจุดวัด
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onChangeDisplayMode('cumulative')}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                      project.displayMode === 'cumulative'
                        ? 'bg-amber-500/20 border-amber-500/70 text-amber-200'
                        : 'bg-[#090D14] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    แสดงสะสม
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeDisplayMode('spotlight')}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                      project.displayMode === 'spotlight'
                        ? 'bg-cyan-500/20 border-cyan-500/70 text-cyan-200'
                        : 'bg-[#090D14] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    ทีละจุด
                  </button>
                </div>
              </div>

              <div className="pt-2.5 border-t border-slate-800 grid grid-cols-2 gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onCycleSample();
                  }}
                  className="py-1.5 rounded-lg bg-[#090D14] border border-slate-800 text-slate-300 hover:text-amber-300 hover:border-slate-600 cursor-pointer"
                >
                  สลับฉากตัวอย่าง
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onResetProject();
                  }}
                  className="py-1.5 rounded-lg bg-[#090D14] border border-slate-800 text-slate-400 hover:text-white hover:border-slate-600 cursor-pointer"
                >
                  สร้างโปรเจ็กต์ใหม่
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Audio & Tick SFX Menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'audio' ? null : 'audio'))}
            aria-expanded={openMenu === 'audio'}
            title="เสียง/ติ๊ก"
            className={`inline-flex items-center justify-center gap-1 h-8 w-8 sm:w-auto sm:px-2.5 rounded-lg border text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
              openMenu === 'audio'
                ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                : 'border-slate-800 bg-slate-900/90 text-slate-200 hover:border-slate-600 hover:text-white'
            }`}
          >
            {project.videoMuted || (project.videoVolume ?? 1) === 0 ? (
              <VolumeX className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            )}
            <span className="hidden md:inline">เสียง/ติ๊ก</span>
            <ChevronDown className="w-3 h-3 opacity-70 hidden sm:inline shrink-0" />
          </button>

          {openMenu === 'audio' && (
            <div className="fixed sm:absolute left-3 right-3 sm:left-0 sm:right-auto top-[60px] sm:top-full sm:mt-1.5 z-50 sm:w-72 max-h-[82vh] overflow-y-auto rounded-xl bg-[#0D121C] border border-slate-700 shadow-2xl p-3.5 space-y-3.5">
              {/* Speaker / Video Clip Volume */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={onToggleVideoMute}
                    className="inline-flex items-center gap-1.5 font-semibold text-slate-200 hover:text-white cursor-pointer"
                  >
                    {project.videoMuted || (project.videoVolume ?? 1) === 0 ? (
                      <VolumeX className="w-4 h-4 text-slate-500" />
                    ) : (
                      <Volume2 className="w-4 h-4 text-cyan-400" />
                    )}
                    เสียงลำโพง / คลิป
                  </button>
                  <span className="font-mono text-[11px] text-cyan-300 tabular-nums">
                    {project.videoMuted ? 'ปิด' : `${Math.round((project.videoVolume ?? 1) * 100)}%`}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={project.videoMuted ? 0 : (project.videoVolume ?? 1)}
                  onChange={(e) => onChangeVideoVolume(Number(e.target.value))}
                  aria-label="ระดับเสียงลำโพงคลิปวิดีโอ"
                  className="studio-slider w-full"
                />
              </div>

              {/* Tick Sound Selection */}
              <div className="space-y-2 pt-3 border-t border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5">
                    {project.tickEnabled ? (
                      <Bell className="w-3.5 h-3.5 text-amber-400" />
                    ) : (
                      <BellOff className="w-3.5 h-3.5 text-slate-500" />
                    )}
                    เสียงติ๊กจุดวัด
                  </span>
                  <button
                    type="button"
                    onClick={onToggleTick}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                      project.tickEnabled
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                        : 'bg-slate-800 text-slate-400 border border-slate-700'
                    }`}
                  >
                    {project.tickEnabled ? 'เปิด' : 'ปิด'}
                  </button>
                </div>

                <div className="space-y-1">
                  {TICK_PROFILE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        onChangeTickProfile(opt.id);
                        onTestTick(opt.id);
                      }}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-left cursor-pointer transition-colors ${
                        project.tickProfile === opt.id
                          ? 'bg-amber-500/15 border-amber-500/60 text-amber-100'
                          : 'bg-[#090D14] border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <span className="text-xs font-medium">{opt.label}</span>
                      <span className="text-[10px] text-amber-400">ทดสอบฟัง</span>
                    </button>
                  ))}
                </div>

                <div className="space-y-1 pt-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>ความดังเสียงติ๊ก</span>
                    <span className="font-mono text-slate-200 tabular-nums">
                      {Math.round(project.tickVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={project.tickVolume}
                    onChange={(e) => onChangeTickVolume(Number(e.target.value))}
                    aria-label="ระดับความดังเสียงติ๊ก"
                    className="studio-slider w-full"
                  />
                </div>
              </div>

              {/* Background Music Section */}
              <div className="space-y-2 pt-3 border-t border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5">
                    <Music className="w-3.5 h-3.5 text-cyan-400" />
                    ดนตรีประกอบ (พื้นหลัง)
                  </span>
                  <button
                    type="button"
                    onClick={onToggleBgmMute}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                      !project.bgmMuted && project.bgmTrack && project.bgmTrack !== 'none'
                        ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/50'
                        : 'bg-slate-800 text-slate-400 border border-slate-700'
                    }`}
                  >
                    {!project.bgmMuted && project.bgmTrack && project.bgmTrack !== 'none'
                      ? 'เปิด'
                      : 'ปิด'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1">
                  {BGM_TRACK_OPTIONS.map((opt) => {
                    const isActive = (project.bgmTrack ?? 'none') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onChangeBgmTrack(opt.id);
                          if (opt.id !== 'none') onPreviewBgm(opt.id);
                        }}
                        className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                          isActive
                            ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                            : 'bg-[#090D14] border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {project.bgmCustomSrc && (
                  <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-[#090D14] border border-cyan-500/40 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        onChangeBgmTrack('custom');
                        onPreviewBgm('custom');
                      }}
                      className="min-w-0 flex-1 text-left truncate text-cyan-200 font-medium cursor-pointer"
                    >
                      ♪ {project.bgmCustomName || 'ไฟล์เพลงที่เลือก'}
                    </button>
                    <button
                      type="button"
                      onClick={onRemoveBgm}
                      title="ลบไฟล์เพลง"
                      className="p-1 rounded text-slate-400 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => bgmInputRef.current?.click()}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg border border-dashed border-slate-600 bg-[#090D14] hover:border-cyan-400 text-[11px] font-medium text-slate-200 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-cyan-400" />
                  {project.bgmCustomSrc ? 'เปลี่ยนไฟล์เพลง (.mp3 / .wav)' : 'แทรกไฟล์เพลง (.mp3 / .wav)'}
                </button>

                <div className="space-y-1 pt-0.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>ความดังดนตรี</span>
                    <span className="font-mono text-cyan-300 tabular-nums">
                      {project.bgmMuted ? 'ปิด' : `${Math.round((project.bgmVolume ?? 0.28) * 100)}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={project.bgmMuted ? 0 : (project.bgmVolume ?? 0.28)}
                    onChange={(e) => onChangeBgmVolume(Number(e.target.value))}
                    aria-label="ระดับความดังดนตรีประกอบ"
                    className="studio-slider w-full"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom-Right Logo Menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'logo' ? null : 'logo'))}
            aria-expanded={openMenu === 'logo'}
            title="โลโก้"
            className={`inline-flex items-center justify-center gap-1 h-8 w-8 sm:w-auto sm:px-2.5 rounded-lg border text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
              openMenu === 'logo'
                ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                : project.logo?.src
                  ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20'
                  : 'border-slate-800 bg-slate-900/90 text-slate-200 hover:border-slate-600 hover:text-white'
            }`}
          >
            <ImagePlus className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden md:inline">โลโก้</span>
            <ChevronDown className="w-3 h-3 opacity-70 hidden sm:inline shrink-0" />
          </button>

          {openMenu === 'logo' && (
            <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-[60px] sm:top-full sm:mt-1.5 z-50 sm:w-64 rounded-xl bg-[#0D121C] border border-slate-700 shadow-2xl p-3 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">โลโก้มุมล่างขวา</span>
                <span className="text-[10px] text-slate-400">ขนาดเท่าวัดผล</span>
              </div>

              {project.logo?.src ? (
                <div className="flex items-center gap-3 p-2 rounded-lg bg-[#090D14] border border-slate-800">
                  <img
                    src={project.logo.src}
                    alt={project.logo.name}
                    className="w-12 h-12 rounded-full object-cover border-2 border-amber-400/80 shrink-0"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-xs text-slate-200 truncate">{project.logo.name}</p>
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={project.showLogo !== false}
                        onChange={onToggleShowLogo}
                        className="accent-amber-500"
                      />
                      แสดงบนภาพ/วิดีโอ
                    </label>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-slate-400 leading-relaxed bg-[#090D14] border border-dashed border-slate-700 rounded-lg p-2.5 text-center">
                  ยังไม่ได้ใส่โลโก้ — จะแสดงทรงกลมมุมล่างขวาขนาดเท่าวงกลมผลวัด
                </p>
              )}

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs hover:bg-amber-400 cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  {project.logo?.src ? 'เปลี่ยนโลโก้' : 'อัปโหลดโลโก้'}
                </button>
                {project.logo?.src && (
                  <button
                    type="button"
                    onClick={onRemoveLogo}
                    title="ลบโลโก้"
                    className="p-2 rounded-lg bg-slate-800 text-slate-300 hover:text-rose-400 hover:bg-rose-950/60 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Desktop quick links */}
        <nav className="hidden xl:flex items-center gap-4 text-xs font-medium text-slate-300 ml-2">
          <button
            type="button"
            onClick={onTriggerUpload}
            className="hover:text-amber-400 transition-colors whitespace-nowrap cursor-pointer"
          >
            นำเข้าสื่อ
          </button>
          <button
            type="button"
            onClick={onOpenPreview}
            className="hover:text-amber-400 transition-colors whitespace-nowrap cursor-pointer"
          >
            พรีวิว
          </button>
        </nav>

        {/* Mobile Home Screen Shortcut Button (PWA) */}
        <PWAInstallButton />
      </div>

      {/* Zone 3: Dedicated non-overlapping Right Cluster (Password + Admin + Export) */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 pl-1 sm:pl-2 border-l border-slate-800/90">
        {userSession && onOpenChangePassword && (
          <button
            type="button"
            onClick={onOpenChangePassword}
            title={`บัญชี: ${userSession.displayName} (แตะเพื่อเปลี่ยนรหัสผ่าน)`}
            className="inline-flex items-center justify-center gap-1 h-8 sm:h-9 w-8 md:w-auto md:px-2 rounded-lg border border-cyan-500/40 bg-cyan-500/10 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserIcon className="w-3.5 h-3.5 shrink-0 hidden md:block" />
            <span className="max-w-[72px] truncate hidden lg:inline">{userSession.displayName}</span>
            <KeyRound className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden xl:inline">เปลี่ยนรหัส</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenAdmin}
          title="หน้าจัดการระบบ (Admin) · จัดการผู้ใช้ และดาวน์โหลดโค้ด GitHub / Patch"
          className="inline-flex items-center justify-center gap-1 h-8 sm:h-9 px-2 sm:px-2.5 rounded-lg border border-amber-500/55 bg-amber-500/15 text-[11px] sm:text-xs font-semibold text-amber-200 hover:bg-amber-500/25 hover:border-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Shield className="w-3.5 h-3.5 shrink-0 text-amber-400" />
          <span>Admin</span>
        </button>

        <button
          type="button"
          onClick={onOpenExport}
          title="ส่งออกและบันทึกลงโฟลเดอร์โทรศัพท์"
          className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 h-8 sm:h-9 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs sm:text-sm hover:bg-amber-400 active:bg-amber-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FolderDown className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
          <span className="hidden sm:inline">บันทึก/ส่งออก</span>
          <span className="sm:hidden">บันทึก</span>
        </button>
      </div>
    </header>
  );
}
