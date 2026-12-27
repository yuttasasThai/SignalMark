import { useCallback, useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Ban,
  Calendar,
  Check,
  Copy,
  FolderArchive,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  generateSaltHex,
  hashSecret,
  normalizePasscode,
  verifySecret,
} from '../utils/cryptoHash';
import { SourceCodePanel } from './SourceCodePanel';

interface AdminModalProps {
  onClose: () => void;
  onToast: (message: string) => void;
}

interface AdminConfigDoc {
  passcodeHash: string;
  passcodeSalt: string;
  ownerUid: string;
}

interface UserLinkItem {
  linkId: string;
  displayName: string;
  passwordHash: string;
  passwordSalt: string;
  expiresAtMs: number;
  isExpired: boolean;
  createdAtMs: number;
}

type AdminStage =
  | 'auth_loading'
  | 'sign_in'
  | 'forbidden'
  | 'config_loading'
  | 'setup_passcode'
  | 'enter_passcode'
  | 'unlocked';

function formatDateInput(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysFromNow(days: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + days);
  return formatDateInput(dt);
}

function endOfDateTimestamp(dateStr: string): Timestamp {
  const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(y, (m || 1) - 1, d || 1, 23, 59, 59, 999);
  return Timestamp.fromDate(dt);
}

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

function generateRandomLinkId(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const buf = new Uint8Array(6);
  crypto.getRandomValues(buf);
  let suffix = '';
  for (let i = 0; i < buf.length; i++) {
    suffix += chars[buf[i] % chars.length];
  }
  return `u-${suffix}`;
}

const LINK_ID_REGEX = /^[a-zA-Z0-9_-]{3,40}$/;

export function AdminModal({ onClose, onToast }: AdminModalProps) {
  const [user, setUser] = useState<User | null>(null);
  const [stage, setStage] = useState<AdminStage>('auth_loading');
  const [activeTab, setActiveTab] = useState<'links' | 'source'>('links');
  const [adminConfig, setAdminConfig] = useState<AdminConfigDoc | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Masked passcode setup / unlock fields
  const [passcodeInput, setPasscodeInput] = useState('');
  const [setupPasscode, setSetupPasscode] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  // Admin passcode rotation inside dashboard
  const [showChangeAdminPass, setShowChangeAdminPass] = useState(false);
  const [oldAdminPass, setOldAdminPass] = useState('');
  const [newAdminPass, setNewAdminPass] = useState('');
  const [newAdminPassConfirm, setNewAdminPassConfirm] = useState('');

  // User links CRUD state
  const [links, setLinks] = useState<UserLinkItem[]>([]);
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [linkIdInput, setLinkIdInput] = useState(() => generateRandomLinkId());
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [initialPasswordInput, setInitialPasswordInput] = useState('');
  const [expiryDateInput, setExpiryDateInput] = useState(() => addDaysFromNow(30));

  // Inline row states
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [resetPwId, setResetPwId] = useState<string | null>(null);
  const [resetPwValue, setResetPwValue] = useState('');
  const [renewId, setRenewId] = useState<string | null>(null);
  const [renewDate, setRenewDate] = useState(() => addDaysFromNow(30));
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadAdminConfig = useCallback(async (currentUser: User) => {
    setStage('config_loading');
    setErrorMsg(null);
    try {
      const snap = await getDoc(doc(db, 'adminConfig', 'settings'));
      if (!snap.exists()) {
        setAdminConfig(null);
        setStage('setup_passcode');
        return;
      }
      const data = snap.data() as AdminConfigDoc;
      if (!data.passcodeHash || !data.passcodeSalt) {
        setAdminConfig(null);
        setStage('setup_passcode');
        return;
      }
      setAdminConfig(data);
      setStage('enter_passcode');
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      const msg = err instanceof Error ? err.message : String(err);
      if (code === 'permission-denied' || msg.includes('permission')) {
        setStage('forbidden');
        setErrorMsg(`บัญชี ${currentUser.email ?? ''} ไม่มีสิทธิ์เข้าใช้งานหน้า Admin`);
      } else {
        setStage('sign_in');
        setErrorMsg('ไม่สามารถตรวจสอบสิทธิ์ Admin ได้ กรุณาลองใหม่อีกครั้ง');
      }
    }
  }, []);

  const fetchUserLinks = useCallback(async () => {
    setLoadingLinks(true);
    setErrorMsg(null);
    try {
      const q = query(
        collection(db, 'userLinks'),
        orderBy('createdAt', 'desc'),
        limit(100)
      );
      const snap = await getDocs(q);
      const items: UserLinkItem[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          linkId: typeof data.linkId === 'string' ? data.linkId : d.id,
          displayName: typeof data.displayName === 'string' ? data.displayName : d.id,
          passwordHash: typeof data.passwordHash === 'string' ? data.passwordHash : '',
          passwordSalt: typeof data.passwordSalt === 'string' ? data.passwordSalt : '',
          expiresAtMs: data.expiresAt?.toMillis?.() ?? 0,
          isExpired: Boolean(data.isExpired),
          createdAtMs: data.createdAt?.toMillis?.() ?? 0,
        };
      });
      setLinks(items);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'userLinks');
      } catch {
        setErrorMsg('ไม่สามารถโหลดรายการลิงก์ผู้ใช้ได้ กรุณากดรีเฟรชอีกครั้ง');
      }
    } finally {
      setLoadingLinks(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (!u) {
        setAdminConfig(null);
        setLinks([]);
        setStage('sign_in');
        return;
      }
      void loadAdminConfig(u);
    });
    return () => unsub();
  }, [loadAdminConfig]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        setErrorMsg('ยกเลิกการเข้าสู่ระบบด้วย Google');
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg('เบราว์เซอร์บล็อกหน้าต่างเข้าสู่ระบบ กรุณาอนุญาตป๊อปอัปแล้วลองใหม่');
      } else {
        setErrorMsg('เข้าสู่ระบบด้วย Google ไม่สำเร็จ กรุณาลองอีกครั้ง');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    try {
      await signOut(auth);
      setPasscodeInput('');
      setSetupPasscode('');
      setSetupConfirm('');
      setShowChangeAdminPass(false);
    } finally {
      setBusy(false);
    }
  };

  const handleSetupPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const normalized = normalizePasscode(setupPasscode);
    const normalizedConfirm = normalizePasscode(setupConfirm);
    if (normalized.length < 4) {
      setErrorMsg('กรุณาตั้งรหัสเข้า Admin อย่างน้อย 4 ตัวอักษรหรือตัวเลข');
      return;
    }
    if (normalized !== normalizedConfirm) {
      setErrorMsg('รหัสเข้า Admin ทั้งสองช่องไม่ตรงกัน');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const salt = generateSaltHex(16);
      const hash = await hashSecret(normalized, salt);
      await setDoc(doc(db, 'adminConfig', 'settings'), {
        passcodeHash: hash,
        passcodeSalt: salt,
        ownerUid: user.uid,
        updatedAt: serverTimestamp(),
      });
      setAdminConfig({ passcodeHash: hash, passcodeSalt: salt, ownerUid: user.uid });
      setSetupPasscode('');
      setSetupConfirm('');
      setStage('unlocked');
      onToast('ตั้งรหัสเข้า Admin เรียบร้อยแล้ว');
      await fetchUserLinks();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'adminConfig/settings');
      } catch {
        setErrorMsg('บันทึกรหัสเข้า Admin ไม่สำเร็จ กรุณาตรวจสอบสิทธิ์บัญชี');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUnlockAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminConfig) return;
    const normalized = normalizePasscode(passcodeInput);
    if (!normalized) {
      setErrorMsg('กรุณากรอกรหัสเข้า Admin');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const ok = await verifySecret(
        normalized,
        adminConfig.passcodeSalt,
        adminConfig.passcodeHash
      );
      if (!ok) {
        setPasscodeInput('');
        setErrorMsg('รหัสเข้า Admin ไม่ถูกต้อง');
        return;
      }
      setPasscodeInput('');
      setStage('unlocked');
      await fetchUserLinks();
    } catch {
      setErrorMsg('เกิดข้อผิดพลาดในการตรวจสอบรหัส');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateAdminPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminConfig) return;
    const normOld = normalizePasscode(oldAdminPass);
    const normNew = normalizePasscode(newAdminPass);
    const normConfirm = normalizePasscode(newAdminPassConfirm);

    if (normNew.length < 4) {
      setErrorMsg('รหัสเข้า Admin ใหม่ต้องมีอย่างน้อย 4 ตัว');
      return;
    }
    if (normNew !== normConfirm) {
      setErrorMsg('รหัสเข้า Admin ใหม่ทั้งสองช่องไม่ตรงกัน');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const ok = await verifySecret(
        normOld,
        adminConfig.passcodeSalt,
        adminConfig.passcodeHash
      );
      if (!ok) {
        setErrorMsg('รหัสเข้า Admin เดิมไม่ถูกต้อง');
        return;
      }
      const nextSalt = generateSaltHex(16);
      const nextHash = await hashSecret(normNew, nextSalt);
      await updateDoc(doc(db, 'adminConfig', 'settings'), {
        passcodeHash: nextHash,
        passcodeSalt: nextSalt,
        updatedAt: serverTimestamp(),
      });
      setAdminConfig({
        ...adminConfig,
        passcodeHash: nextHash,
        passcodeSalt: nextSalt,
      });
      setOldAdminPass('');
      setNewAdminPass('');
      setNewAdminPassConfirm('');
      setShowChangeAdminPass(false);
      onToast('เปลี่ยนรหัสเข้า Admin เรียบร้อยแล้ว');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, 'adminConfig/settings');
      } catch {
        setErrorMsg('ไม่สามารถเปลี่ยนรหัสเข้า Admin ได้');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreateUserLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const cleanId = linkIdInput.trim();
    const cleanName = displayNameInput.trim();
    const cleanPw = initialPasswordInput;

    if (!LINK_ID_REGEX.test(cleanId)) {
      setErrorMsg('รหัสลิงก์ต้องเป็นภาษาอังกฤษ ตัวเลข _ หรือ - ความยาว 3–40 ตัว');
      return;
    }
    if (!cleanName || cleanName.length > 60) {
      setErrorMsg('กรุณากรอกชื่อผู้ใช้ (1–60 ตัวอักษร)');
      return;
    }
    if (cleanPw.length < 4) {
      setErrorMsg('รหัสผ่านเริ่มต้นต้องมีอย่างน้อย 4 ตัวอักษร');
      return;
    }
    if (!expiryDateInput) {
      setErrorMsg('กรุณากำหนดวันหมดอายุของลิงก์');
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      const ref = doc(db, 'userLinks', cleanId);
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        setErrorMsg(`มีรหัสลิงก์ "${cleanId}" อยู่ในระบบแล้ว กรุณาเปลี่ยนรหัสใหม่`);
        return;
      }

      const salt = generateSaltHex(16);
      const hash = await hashSecret(cleanPw, salt);
      const expTs = endOfDateTimestamp(expiryDateInput);

      await setDoc(ref, {
        linkId: cleanId,
        displayName: cleanName,
        passwordHash: hash,
        passwordSalt: salt,
        expiresAt: expTs,
        isExpired: false,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const createdItem: UserLinkItem = {
        linkId: cleanId,
        displayName: cleanName,
        passwordHash: hash,
        passwordSalt: salt,
        expiresAtMs: expTs.toMillis(),
        isExpired: false,
        createdAtMs: Date.now(),
      };
      setLinks((prev) => [createdItem, ...prev]);
      setLinkIdInput(generateRandomLinkId());
      setDisplayNameInput('');
      setInitialPasswordInput('');
      onToast(`สร้างลิงก์ผู้ใช้ "${cleanName}" เรียบร้อยแล้ว`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `userLinks/${cleanId}`);
      } catch {
        setErrorMsg('ไม่สามารถสร้างลิงก์ผู้ใช้ได้ กรุณาตรวจสอบข้อมูลแล้วลองใหม่');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleExpireNow = async (item: UserLinkItem) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, 'userLinks', item.linkId), {
        isExpired: true,
        updatedAt: serverTimestamp(),
      });
      setLinks((prev) =>
        prev.map((l) => (l.linkId === item.linkId ? { ...l, isExpired: true } : l))
      );
      onToast(`สั่งหมดอายุลิงก์ "${item.displayName}" ทันทีแล้ว`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `userLinks/${item.linkId}`);
      } catch {
        setErrorMsg('ไม่สามารถสั่งหมดอายุลิงก์ได้');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRenewLink = async (item: UserLinkItem) => {
    if (!renewDate) {
      setErrorMsg('กรุณาเลือกวันหมดอายุใหม่');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const expTs = endOfDateTimestamp(renewDate);
      await updateDoc(doc(db, 'userLinks', item.linkId), {
        expiresAt: expTs,
        isExpired: false,
        updatedAt: serverTimestamp(),
      });
      setLinks((prev) =>
        prev.map((l) =>
          l.linkId === item.linkId
            ? { ...l, expiresAtMs: expTs.toMillis(), isExpired: false }
            : l
        )
      );
      setRenewId(null);
      onToast(`ต่ออายุและเปิดใช้งานลิงก์ "${item.displayName}" แล้ว`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `userLinks/${item.linkId}`);
      } catch {
        setErrorMsg('ไม่สามารถต่ออายุลิงก์ได้');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleResetUserPassword = async (item: UserLinkItem) => {
    if (resetPwValue.length < 4) {
      setErrorMsg('รหัสผ่านใหม่ต้องมีอย่างน้อย 4 ตัวอักษร');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const salt = generateSaltHex(16);
      const hash = await hashSecret(resetPwValue, salt);
      await updateDoc(doc(db, 'userLinks', item.linkId), {
        passwordHash: hash,
        passwordSalt: salt,
        updatedAt: serverTimestamp(),
      });
      setLinks((prev) =>
        prev.map((l) =>
          l.linkId === item.linkId
            ? { ...l, passwordHash: hash, passwordSalt: salt }
            : l
        )
      );
      setResetPwId(null);
      setResetPwValue('');
      onToast(`เปลี่ยนรหัสผ่านของ "${item.displayName}" เรียบร้อยแล้ว`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `userLinks/${item.linkId}`);
      } catch {
        setErrorMsg('ไม่สามารถตั้งรหัสผ่านใหม่ให้ผู้ใช้ได้');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteLink = async (item: UserLinkItem) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await deleteDoc(doc(db, 'userLinks', item.linkId));
      setLinks((prev) => prev.filter((l) => l.linkId !== item.linkId));
      setConfirmDeleteId(null);
      onToast(`ลบลิงก์ "${item.displayName}" แล้ว`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `userLinks/${item.linkId}`);
      } catch {
        setErrorMsg('ไม่สามารถลบลิงก์ผู้ใช้ได้');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCopyLink = async (linkId: string) => {
    const url = `${window.location.origin}/?u=${encodeURIComponent(linkId)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(linkId);
      onToast('คัดลอกลิงก์ผู้ใช้แล้ว');
      window.setTimeout(() => setCopiedId((cur) => (cur === linkId ? null : cur)), 2200);
    } catch {
      onToast(`ลิงก์: ${url}`);
    }
  };

  const getStatusBadge = (item: UserLinkItem) => {
    const now = Date.now();
    if (item.isExpired) {
      return {
        label: 'ถูกปิดโดย Admin',
        cls: 'bg-rose-500/15 border-rose-500/40 text-rose-300',
        active: false,
      };
    }
    if (item.expiresAtMs <= now) {
      return {
        label: 'หมดอายุแล้ว',
        cls: 'bg-slate-700/50 border-slate-600 text-slate-300',
        active: false,
      };
    }
    const daysLeft = Math.ceil((item.expiresAtMs - now) / (1000 * 60 * 60 * 24));
    if (daysLeft <= 3) {
      return {
        label: `ใกล้หมดอายุ (${daysLeft} วัน)`,
        cls: 'bg-amber-500/15 border-amber-500/40 text-amber-300',
        active: true,
      };
    }
    return {
      label: `ใช้งานได้ (${daysLeft} วัน)`,
      cls: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300',
      active: true,
    };
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-700/90 bg-[#0D121C] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-800 bg-[#090D14] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
              {stage === 'unlocked' ? (
                <ShieldCheck className="w-4 h-4 text-amber-400" />
              ) : (
                <Shield className="w-4 h-4 text-amber-400" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-100 truncate">
                หน้าจัดการระบบ (Admin)
              </h2>
              {user && (
                <p className="text-[11px] text-slate-400 truncate">{user.email}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {stage === 'unlocked' && (
              <>
                <button
                  type="button"
                  onClick={() => void fetchUserLinks()}
                  disabled={loadingLinks}
                  title="รีเฟรชรายการ"
                  className="p-2 rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:text-white hover:border-slate-500 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingLinks ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowChangeAdminPass((v) => !v)}
                  title="เปลี่ยนรหัสเข้า Admin"
                  className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-slate-700 bg-slate-900 text-[11px] text-slate-300 hover:text-amber-300 hover:border-amber-500/50 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">เปลี่ยนรหัส</span>
                </button>
              </>
            )}
            {user && (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={busy}
                title="ออกจากระบบ Google"
                className="p-2 rounded-lg border border-slate-700 bg-slate-900 text-slate-400 hover:text-rose-300 hover:border-rose-500/50 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="ปิดหน้าต่าง Admin"
              className="p-2 rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {errorMsg && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 flex items-start justify-between gap-2">
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="text-rose-300 hover:text-white shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {(stage === 'auth_loading' || stage === 'config_loading') && (
            <div className="py-16 flex flex-col items-center gap-3 text-slate-400 text-xs">
              <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
              <span>กำลังตรวจสอบสิทธิ์ผู้ดูแลระบบ...</span>
            </div>
          )}

          {stage === 'sign_in' && (
            <div className="max-w-sm mx-auto py-8 text-center space-y-4">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center">
                <Lock className="w-6 h-6 text-amber-400" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-white">ยืนยันตัวตนผู้ดูแลระบบ</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  เข้าสู่ระบบด้วยบัญชี Google ของเจ้าของแอป เพื่อสร้างลิงก์ผู้ใช้ กำหนดรหัสผ่าน และควบคุมวันหมดอายุ
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                disabled={busy}
                className="w-full h-11 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 active:bg-amber-600 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Shield className="w-4 h-4" />
                )}
                เข้าสู่ระบบด้วย Google
              </button>
            </div>
          )}

          {stage === 'forbidden' && (
            <div className="max-w-sm mx-auto py-8 text-center space-y-4">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-500/10 border border-rose-500/40 flex items-center justify-center">
                <Ban className="w-6 h-6 text-rose-400" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-rose-200">ไม่มีสิทธิ์เข้าถึง</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  กรุณาสลับไปใช้บัญชี Google ของผู้ดูแลระบบที่ได้รับอนุญาต
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="px-4 h-10 rounded-xl border border-slate-700 bg-slate-900 text-xs font-medium text-slate-200 hover:border-amber-500/50 cursor-pointer"
              >
                ออกจากระบบและเปลี่ยนบัญชี
              </button>
            </div>
          )}

          {stage === 'setup_passcode' && (
            <form onSubmit={(e) => void handleSetupPasscode(e)} className="max-w-sm mx-auto py-6 space-y-4">
              <div className="text-center space-y-1.5">
                <h3 className="text-base font-bold text-white">ตั้งรหัสเข้า Admin ครั้งแรก</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  กรอกรหัสเข้าหน้า Admin ที่ต้องการใช้งาน ระบบจะซ่อนตัวอักษรขณะพิมพ์และเข้ารหัสก่อนบันทึกอย่างปลอดภัย
                </p>
              </div>
              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1">
                    รหัสเข้า Admin
                  </label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    inputMode="numeric"
                    value={setupPasscode}
                    onChange={(e) => setSetupPasscode(e.target.value)}
                    placeholder="กรอกรหัส (ไม่แสดงตัวอักษร)"
                    className="w-full h-10 px-3 rounded-lg border border-slate-700 bg-[#090D14] text-sm text-white tracking-widest focus:border-amber-500 focus:outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1">
                    ยืนยันรหัสเข้า Admin
                  </label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    inputMode="numeric"
                    value={setupConfirm}
                    onChange={(e) => setSetupConfirm(e.target.value)}
                    placeholder="กรอกรหัสซ้ำอีกครั้ง"
                    className="w-full h-10 px-3 rounded-lg border border-slate-700 bg-[#090D14] text-sm text-white tracking-widest focus:border-amber-500 focus:outline-none"
                    required
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full h-10 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                บันทึกรหัสและเข้าหน้าจัดการ
              </button>
            </form>
          )}

          {stage === 'enter_passcode' && (
            <form onSubmit={(e) => void handleUnlockAdmin(e)} className="max-w-sm mx-auto py-8 space-y-4">
              <div className="text-center space-y-1.5">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mb-2">
                  <KeyRound className="w-6 h-6 text-amber-400" />
                </div>
                <h3 className="text-base font-bold text-white">กรอกรหัสผ่านเข้า Admin</h3>
                <p className="text-xs text-slate-400">
                  ระบบซ่อนตัวเลขและตัวอักษรทั้งหมดขณะพิมพ์เพื่อความปลอดภัย
                </p>
              </div>
              <input
                type="password"
                autoComplete="off"
                autoFocus
                inputMode="numeric"
                value={passcodeInput}
                onChange={(e) => setPasscodeInput(e.target.value)}
                placeholder="กรอกรหัสผ่าน"
                className="w-full h-11 px-4 rounded-xl border border-slate-700 bg-[#090D14] text-center text-base text-white tracking-[0.25em] focus:border-amber-500 focus:outline-none"
                required
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                ปลดล็อกหน้า Admin
              </button>
            </form>
          )}

          {stage === 'unlocked' && (
            <>
              {/* Admin Section Switcher Tabs */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#090D14] border border-slate-800">
                <button
                  type="button"
                  onClick={() => setActiveTab('links')}
                  className={`inline-flex items-center justify-center gap-1.5 h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'links'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  จัดการลิงก์ผู้ใช้ ({links.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('source')}
                  className={`inline-flex items-center justify-center gap-1.5 h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'source'
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                  }`}
                >
                  <FolderArchive className="w-3.5 h-3.5 shrink-0" />
                  โค้ด GitHub / Patch
                </button>
              </div>

              {activeTab === 'source' ? (
                <SourceCodePanel onToast={onToast} />
              ) : (
                <>
              {/* Optional Change Admin Passcode Section */}
              {showChangeAdminPass && (
                <form
                  onSubmit={(e) => void handleUpdateAdminPasscode(e)}
                  className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-amber-200">
                      เปลี่ยนรหัสเข้า Admin
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowChangeAdminPass(false)}
                      className="text-xs text-slate-400 hover:text-white cursor-pointer"
                    >
                      ยกเลิก
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={oldAdminPass}
                      onChange={(e) => setOldAdminPass(e.target.value)}
                      placeholder="รหัสเดิม"
                      className="h-9 px-3 rounded-lg border border-slate-700 bg-[#090D14] text-xs text-white focus:border-amber-500 focus:outline-none"
                      required
                    />
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={newAdminPass}
                      onChange={(e) => setNewAdminPass(e.target.value)}
                      placeholder="รหัสใหม่"
                      className="h-9 px-3 rounded-lg border border-slate-700 bg-[#090D14] text-xs text-white focus:border-amber-500 focus:outline-none"
                      required
                    />
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={newAdminPassConfirm}
                      onChange={(e) => setNewAdminPassConfirm(e.target.value)}
                      placeholder="ยืนยันรหัสใหม่"
                      className="h-9 px-3 rounded-lg border border-slate-700 bg-[#090D14] text-xs text-white focus:border-amber-500 focus:outline-none"
                      required
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="h-9 px-4 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs hover:bg-amber-400 cursor-pointer disabled:opacity-60"
                  >
                    บันทึกรหัส Admin ใหม่
                  </button>
                </form>
              )}

              {/* Create New User Link Form */}
              <form
                onSubmit={(e) => void handleCreateUserLink(e)}
                className="rounded-xl border border-slate-800 bg-[#090D14] p-4 space-y-3"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                  <Plus className="w-4 h-4 text-amber-400" />
                  สร้างลิงก์ผู้ใช้งานใหม่
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400 flex items-center justify-between">
                      <span>รหัสลิงก์ (ใช้ต่อท้าย ?u=)</span>
                      <button
                        type="button"
                        onClick={() => setLinkIdInput(generateRandomLinkId())}
                        className="text-amber-400 hover:text-amber-300 cursor-pointer"
                      >
                        สุ่มใหม่
                      </button>
                    </label>
                    <input
                      type="text"
                      value={linkIdInput}
                      onChange={(e) => setLinkIdInput(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''))}
                      maxLength={40}
                      placeholder="เช่น team-a1"
                      className="w-full h-9 px-3 rounded-lg border border-slate-700 bg-[#0D121C] text-xs font-mono text-white focus:border-amber-500 focus:outline-none"
                      required
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400 block">
                      ชื่อผู้ใช้ที่แสดง
                    </label>
                    <input
                      type="text"
                      value={displayNameInput}
                      onChange={(e) => setDisplayNameInput(e.target.value)}
                      maxLength={60}
                      placeholder="เช่น ช่างเอ ทีม A"
                      className="w-full h-9 px-3 rounded-lg border border-slate-700 bg-[#0D121C] text-xs text-white focus:border-amber-500 focus:outline-none"
                      required
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400 block">
                      รหัสผ่านเริ่มต้น (ซ่อนตัวอักษร)
                    </label>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={initialPasswordInput}
                      onChange={(e) => setInitialPasswordInput(e.target.value)}
                      placeholder="อย่างน้อย 4 ตัวอักษร"
                      className="w-full h-9 px-3 rounded-lg border border-slate-700 bg-[#0D121C] text-xs text-white focus:border-amber-500 focus:outline-none"
                      required
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400 block">
                      วันหมดอายุลิงก์
                    </label>
                    <input
                      type="date"
                      value={expiryDateInput}
                      onChange={(e) => setExpiryDateInput(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-700 bg-[#0D121C] text-xs text-white focus:border-amber-500 focus:outline-none"
                      required
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { label: '+7 วัน', days: 7 },
                      { label: '+30 วัน', days: 30 },
                      { label: '+90 วัน', days: 90 },
                      { label: '+1 ปี', days: 365 },
                    ].map((preset) => (
                      <button
                        key={preset.days}
                        type="button"
                        onClick={() => setExpiryDateInput(addDaysFromNow(preset.days))}
                        className="px-2 py-1 rounded-md border border-slate-700 bg-slate-900 text-[11px] text-slate-300 hover:border-amber-500/60 hover:text-amber-200 cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="h-9 px-4 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs hover:bg-amber-400 cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
                    สร้างลิงก์ผู้ใช้
                  </button>
                </div>
              </form>

              {/* Existing User Links List */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-200">
                    รายการลิงก์ผู้ใช้ทั้งหมด ({links.length})
                  </h3>
                </div>

                {loadingLinks ? (
                  <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                    กำลังโหลดรายการ...
                  </div>
                ) : links.length === 0 ? (
                  <div className="py-10 text-center rounded-xl border border-dashed border-slate-800 text-xs text-slate-500">
                    ยังไม่มีลิงก์ผู้ใช้ สร้างลิงก์แรกได้จากแบบฟอร์มด้านบน
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {links.map((item) => {
                      const badge = getStatusBadge(item);
                      const isCopied = copiedId === item.linkId;
                      return (
                        <div
                          key={item.linkId}
                          className="rounded-xl border border-slate-800 bg-[#090D14] p-3.5 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-slate-100">
                                  {item.displayName}
                                </span>
                                <span className={`px-2 py-0.5 rounded border text-[10px] font-medium ${badge.cls}`}>
                                  {badge.label}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                                <span className="font-mono text-cyan-300/90">/?u={item.linkId}</span>
                                <span className="inline-flex items-center gap-1">
                                  <Calendar className="w-3 h-3" />
                                  หมดอายุ: {formatThaiDate(item.expiresAtMs)}
                                </span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleCopyLink(item.linkId)}
                                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-slate-700 bg-slate-900 text-[11px] text-slate-200 hover:border-cyan-500/60 hover:text-cyan-200 cursor-pointer"
                              >
                                {isCopied ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-400" />
                                    คัดลอกแล้ว
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    คัดลอกลิงก์
                                  </>
                                )}
                              </button>

                              {badge.active ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleExpireNow(item)}
                                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20 cursor-pointer disabled:opacity-50"
                                >
                                  <Ban className="w-3 h-3" />
                                  หมดอายุทันที
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenewId((cur) => (cur === item.linkId ? null : item.linkId));
                                    setRenewDate(addDaysFromNow(30));
                                    setResetPwId(null);
                                  }}
                                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20 cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  ต่ออายุ / เปิดใช้
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => {
                                  setResetPwId((cur) => (cur === item.linkId ? null : item.linkId));
                                  setResetPwValue('');
                                  setRenewId(null);
                                }}
                                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-slate-700 bg-slate-900 text-[11px] text-slate-300 hover:border-amber-500/50 hover:text-amber-200 cursor-pointer"
                              >
                                <KeyRound className="w-3 h-3" />
                                ตั้งรหัสใหม่
                              </button>

                              {confirmDeleteId === item.linkId ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleDeleteLink(item)}
                                    className="h-7 px-2 rounded-lg bg-rose-600 text-white text-[11px] font-medium hover:bg-rose-500 cursor-pointer"
                                  >
                                    ยืนยันลบ
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="h-7 px-2 rounded-lg border border-slate-700 text-slate-400 text-[11px] hover:text-white cursor-pointer"
                                  >
                                    ยกเลิก
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(item.linkId)}
                                  title="ลบลิงก์"
                                  className="p-1.5 rounded-lg border border-slate-700 bg-slate-900 text-slate-400 hover:text-rose-400 hover:border-rose-500/50 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Inline Renew Panel */}
                          {renewId === item.linkId && (
                            <div className="pt-2.5 border-t border-slate-800 flex flex-wrap items-center gap-2">
                              <input
                                type="date"
                                value={renewDate}
                                onChange={(e) => setRenewDate(e.target.value)}
                                className="h-8 px-2.5 rounded-lg border border-slate-700 bg-[#0D121C] text-xs text-white"
                              />
                              <button
                                type="button"
                                onClick={() => setRenewDate(addDaysFromNow(30))}
                                className="h-8 px-2 rounded-lg border border-slate-700 text-[11px] text-slate-300 hover:text-amber-200 cursor-pointer"
                              >
                                +30 วัน
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenewDate(addDaysFromNow(90))}
                                className="h-8 px-2 rounded-lg border border-slate-700 text-[11px] text-slate-300 hover:text-amber-200 cursor-pointer"
                              >
                                +90 วัน
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleRenewLink(item)}
                                className="h-8 px-3 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs hover:bg-emerald-400 cursor-pointer"
                              >
                                บันทึกเปิดใช้
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenewId(null)}
                                className="h-8 px-2 text-xs text-slate-400 hover:text-white cursor-pointer"
                              >
                                ยกเลิก
                              </button>
                            </div>
                          )}

                          {/* Inline Reset User Password Panel */}
                          {resetPwId === item.linkId && (
                            <div className="pt-2.5 border-t border-slate-800 flex flex-wrap items-center gap-2">
                              <input
                                type="password"
                                autoComplete="new-password"
                                value={resetPwValue}
                                onChange={(e) => setResetPwValue(e.target.value)}
                                placeholder="รหัสผ่านใหม่สำหรับผู้ใช้ (ซ่อนตัวอักษร)"
                                className="flex-1 min-w-[180px] h-8 px-3 rounded-lg border border-slate-700 bg-[#0D121C] text-xs text-white focus:border-amber-500 focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleResetUserPassword(item)}
                                className="h-8 px-3 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs hover:bg-amber-400 cursor-pointer"
                              >
                                บันทึกรหัสใหม่
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setResetPwId(null);
                                  setResetPwValue('');
                                }}
                                className="h-8 px-2 text-xs text-slate-400 hover:text-white cursor-pointer"
                              >
                                ยกเลิก
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
