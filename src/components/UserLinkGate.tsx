import { useEffect, useState } from 'react';
import { doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { AlertTriangle, Calendar, KeyRound, Loader2, Lock, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { generateSaltHex, hashSecret, verifySecret } from '../utils/cryptoHash';

export interface UserLinkSession {
  linkId: string;
  displayName: string;
  expiresAtMs: number;
}

interface UserLinkGateProps {
  linkId: string;
  revokedReason?: string | null;
  onAuthenticated: (session: UserLinkSession) => void;
}

type GateState = 'loading' | 'ready' | 'not_found' | 'revoked' | 'expired' | 'error';

const LINK_ID_REGEX = /^[a-zA-Z0-9_-]{3,40}$/;

function formatThaiDate(ms: number): string {
  try {
    return new Date(ms).toLocaleDateString('th-TH', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '-';
  }
}

export function UserLinkGate({ linkId, revokedReason, onAuthenticated }: UserLinkGateProps) {
  const [state, setState] = useState<GateState>(() => (revokedReason ? 'revoked' : 'loading'));
  const [displayName, setDisplayName] = useState('');
  const [expiresAtMs, setExpiresAtMs] = useState(0);
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(revokedReason ?? null);

  useEffect(() => {
    if (revokedReason) {
      setState('revoked');
      setErrorMsg(revokedReason);
      return;
    }

    if (!LINK_ID_REGEX.test(linkId)) {
      setState('not_found');
      setErrorMsg('รูปแบบลิงก์ไม่ถูกต้อง');
      return;
    }

    let cancelled = false;
    setState('loading');
    setErrorMsg(null);

    (async () => {
      try {
        const snap = await getDoc(doc(db, 'userLinks', linkId));
        if (cancelled) return;
        if (!snap.exists()) {
          setState('not_found');
          return;
        }
        const data = snap.data();
        const expMs = data.expiresAt?.toMillis?.() ?? 0;
        setDisplayName(typeof data.displayName === 'string' ? data.displayName : linkId);
        setExpiresAtMs(expMs);

        if (data.isExpired) {
          setState('revoked');
          return;
        }
        if (expMs <= Date.now()) {
          setState('expired');
          return;
        }
        setState('ready');
      } catch (err) {
        if (cancelled) return;
        try {
          handleFirestoreError(err, OperationType.GET, `userLinks/${linkId}`);
        } catch {
          setState('error');
          setErrorMsg('ไม่สามารถตรวจสอบสถานะลิงก์ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [linkId, revokedReason]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setErrorMsg('กรุณากรอกรหัสผ่าน');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      // Re-fetch fresh document so immediate admin revocations take effect before login
      const snap = await getDoc(doc(db, 'userLinks', linkId));
      if (!snap.exists()) {
        setState('not_found');
        return;
      }
      const data = snap.data();
      const expMs = data.expiresAt?.toMillis?.() ?? 0;
      if (data.isExpired) {
        setState('revoked');
        return;
      }
      if (expMs <= Date.now()) {
        setState('expired');
        return;
      }

      const salt = typeof data.passwordSalt === 'string' ? data.passwordSalt : '';
      const expectedHash = typeof data.passwordHash === 'string' ? data.passwordHash : '';
      const ok = await verifySecret(password, salt, expectedHash);
      if (!ok) {
        setPassword('');
        setErrorMsg('รหัสผ่านไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง');
        return;
      }

      setPassword('');
      onAuthenticated({
        linkId,
        displayName: typeof data.displayName === 'string' ? data.displayName : linkId,
        expiresAtMs: expMs,
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.GET, `userLinks/${linkId}`);
      } catch {
        setErrorMsg('เกิดข้อผิดพลาดในการเข้าสู่ระบบ กรุณาลองอีกครั้ง');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#090D14] px-4 py-6">
      <div className="w-full max-w-sm rounded-2xl border border-slate-800 bg-[#0D121C] shadow-2xl p-6 space-y-5 text-center">
        <div className="flex flex-col items-center gap-2">
          <img
            src="/pwa-192x192.png"
            alt="SignalMark"
            className="w-12 h-12 rounded-2xl border border-slate-700/80"
          />
          <span className="text-lg font-bold tracking-tight text-white">SignalMark</span>
        </div>

        {state === 'loading' && (
          <div className="py-6 flex flex-col items-center gap-2.5 text-xs text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
            <span>กำลังตรวจสอบลิงก์ผู้ใช้งาน...</span>
          </div>
        )}

        {(state === 'not_found' || state === 'revoked' || state === 'expired' || state === 'error') && (
          <div className="space-y-3 py-2">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-500/10 border border-rose-500/40 flex items-center justify-center">
              <AlertTriangle className="w-6 h-6 text-rose-400" />
            </div>
            <h2 className="text-base font-bold text-rose-200">
              {state === 'not_found' && 'ไม่พบลิงก์ผู้ใช้งานนี้'}
              {state === 'revoked' && 'ลิงก์ถูกปิดการใช้งานแล้ว'}
              {state === 'expired' && 'ลิงก์นี้หมดอายุแล้ว'}
              {state === 'error' && 'เกิดข้อผิดพลาด'}
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              {errorMsg ??
                (state === 'not_found'
                  ? 'ลิงก์อาจไม่ถูกต้องหรือถูกลบโดยผู้ดูแลระบบแล้ว'
                  : state === 'revoked'
                    ? 'ผู้ดูแลระบบได้สั่งปิดหรือหมดอายุลิงก์นี้แล้ว กรุณาติดต่อ Admin เพื่อขอเปิดใช้งานใหม่'
                    : 'กรุณาติดต่อผู้ดูแลระบบ (Admin) เพื่อต่ออายุการใช้งานลิงก์นี้')}
            </p>
            {displayName && (
              <p className="text-[11px] text-slate-500">บัญชี: {displayName}</p>
            )}
          </div>
        )}

        {state === 'ready' && (
          <form onSubmit={(e) => void handleLogin(e)} className="space-y-4 text-left">
            <div className="rounded-xl border border-slate-800 bg-[#090D14] p-3 text-center space-y-1">
              <p className="text-xs text-slate-400">ยินดีต้อนรับ</p>
              <p className="text-sm font-bold text-slate-100">{displayName}</p>
              <p className="text-[11px] text-slate-500 inline-flex items-center gap-1 justify-center">
                <Calendar className="w-3 h-3" />
                ใช้งานได้ถึง {formatThaiDate(expiresAtMs)}
              </p>
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {errorMsg}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-300">
                กรอกรหัสผ่านเพื่อเข้าใช้งาน
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="password"
                  autoComplete="current-password"
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="รหัสผ่าน (ซ่อนตัวอักษร)"
                  className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-700 bg-[#090D14] text-sm text-white focus:border-amber-500 focus:outline-none"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 active:bg-amber-600 transition-colors cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              เข้าสู่ระบบ
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

interface ChangePasswordModalProps {
  session: UserLinkSession;
  onClose: () => void;
  onSuccess: () => void;
  onRevoked: (reason: string) => void;
}

export function ChangePasswordModal({
  session,
  onClose,
  onSuccess,
  onRevoked,
}: ChangePasswordModalProps) {
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPw) {
      setErrorMsg('กรุณากรอกรหัสผ่านเดิม');
      return;
    }
    if (newPw.length < 4) {
      setErrorMsg('รหัสผ่านใหม่ต้องมีอย่างน้อย 4 ตัวอักษร');
      return;
    }
    if (newPw !== confirmPw) {
      setErrorMsg('รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const ref = doc(db, 'userLinks', session.linkId);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        onRevoked('ลิงก์นี้ถูกลบโดยผู้ดูแลระบบแล้ว');
        return;
      }
      const data = snap.data();
      const expMs = data.expiresAt?.toMillis?.() ?? 0;
      if (data.isExpired) {
        onRevoked('ลิงก์นี้ถูกปิดการใช้งานโดยผู้ดูแลระบบแล้ว');
        return;
      }
      if (expMs <= Date.now()) {
        onRevoked('ลิงก์นี้หมดอายุแล้ว กรุณาติดต่อผู้ดูแลระบบ');
        return;
      }
      const ok = await verifySecret(
        currentPw,
        typeof data.passwordSalt === 'string' ? data.passwordSalt : '',
        typeof data.passwordHash === 'string' ? data.passwordHash : ''
      );
      if (!ok) {
        setErrorMsg('รหัสผ่านเดิมไม่ถูกต้อง');
        return;
      }

      const nextSalt = generateSaltHex(16);
      const nextHash = await hashSecret(newPw, nextSalt);
      await updateDoc(ref, {
        passwordHash: nextHash,
        passwordSalt: nextSalt,
        updatedAt: serverTimestamp(),
      });
      onSuccess();
      onClose();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `userLinks/${session.linkId}`);
      } catch {
        setErrorMsg('ไม่สามารถเปลี่ยนรหัสผ่านได้ ลิงก์อาจหมดอายุแล้ว');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-sm rounded-2xl border border-slate-700 bg-[#0D121C] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-[#090D14]">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-100">
            <KeyRound className="w-4 h-4 text-amber-400" />
            เปลี่ยนรหัสผ่านของคุณ
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <p className="text-[11px] text-slate-400">
            บัญชี: <span className="text-slate-200 font-medium">{session.displayName}</span>
          </p>

          {errorMsg && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          <div className="space-y-1">
            <label className="block text-[11px] text-slate-300">รหัสผ่านเดิม</label>
            <input
              type="password"
              autoComplete="current-password"
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
              placeholder="กรอกรหัสผ่านเดิม"
              className="w-full h-10 px-3 rounded-lg border border-slate-700 bg-[#090D14] text-sm text-white focus:border-amber-500 focus:outline-none"
              required
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] text-slate-300">รหัสผ่านใหม่</label>
            <input
              type="password"
              autoComplete="new-password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="อย่างน้อย 4 ตัวอักษร"
              className="w-full h-10 px-3 rounded-lg border border-slate-700 bg-[#090D14] text-sm text-white focus:border-amber-500 focus:outline-none"
              required
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] text-slate-300">ยืนยันรหัสผ่านใหม่</label>
            <input
              type="password"
              autoComplete="new-password"
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              placeholder="กรอกรหัสผ่านใหม่ซ้ำ"
              className="w-full h-10 px-3 rounded-lg border border-slate-700 bg-[#090D14] text-sm text-white focus:border-amber-500 focus:outline-none"
              required
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-9 px-4 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs hover:bg-amber-400 cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              บันทึกรหัสผ่านใหม่
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
