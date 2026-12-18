import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BedDouble,
  LockOpen,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { APK_INSTALL_STEPS, type ApkRelease } from '@lodgelink/shared';
import { api } from '../api.ts';
import { authFetch } from '../lib/staff-api.ts';
import { formatBytes, formatIstDateTime } from '../utils/format.ts';
import type { RoomWithBooking, StaffUser } from '../types.ts';
import { QrCodeCanvas } from './QrCodeCanvas.tsx';

interface AdminViewProps {
  currentUser: StaffUser;
  rooms: RoomWithBooking[];
  onRoomsChanged: () => void;
  onUserUpdated: (user: StaffUser) => void;
}

export const AdminView: React.FC<AdminViewProps> = ({
  currentUser,
  rooms,
  onRoomsChanged,
  onUserUpdated,
}) => {
  const [section, setSection] = useState<'rooms' | 'staff' | 'apk' | 'security'>('rooms');

  // Room form
  const [roomNumber, setRoomNumber] = useState('');
  const [floor, setFloor] = useState('Ground');
  const [roomType, setRoomType] = useState<'Standard' | 'Deluxe' | 'Suite'>('Standard');
  const [roomNotes, setRoomNotes] = useState('');
  const [roomError, setRoomError] = useState<string | null>(null);
  const [roomSaving, setRoomSaving] = useState(false);

  // Staff list & form
  const [staffList, setStaffList] = useState<StaffUser[]>([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffUsername, setStaffUsername] = useState('');
  const [staffDisplayName, setStaffDisplayName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffRole, setStaffRole] = useState<'receptionist' | 'admin'>('receptionist');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffError, setStaffError] = useState<string | null>(null);
  const [staffSaving, setStaffSaving] = useState(false);

  // TOTP Enrollment
  const [totpSetup, setTotpSetup] = useState<{
    secret: string;
    otpauthUri: string;
    recoveryCodes: string[];
  } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [totpError, setTotpError] = useState<string | null>(null);
  const [totpBusy, setTotpBusy] = useState(false);

  // Guest APK releases
  const [apkList, setApkList] = useState<ApkRelease[]>([]);
  const [apkLoading, setApkLoading] = useState(false);
  const [apkError, setApkError] = useState<string | null>(null);
  const [apkFile, setApkFile] = useState<File | null>(null);
  const [apkVersionName, setApkVersionName] = useState('');
  const [apkVersionCode, setApkVersionCode] = useState('');
  const [apkSaving, setApkSaving] = useState(false);
  const [apkBusyId, setApkBusyId] = useState<string | null>(null);
  const apkInputRef = useRef<HTMLInputElement>(null);

  const loadApk = useCallback(async () => {
    setApkLoading(true);
    setApkError(null);
    try {
      const data = await api.listApkReleases();
      setApkList(data.releases);
    } catch (err) {
      setApkError(err instanceof Error ? err.message : 'Could not load the APK releases.');
    } finally {
      setApkLoading(false);
    }
  }, []);

  const loadStaff = useCallback(async () => {
    setStaffLoading(true);
    try {
      const res = await authFetch('/api/staff');
      const data = await res.json();
      if (res.ok) setStaffList(data.staff ?? []);
    } finally {
      setStaffLoading(false);
    }
  }, []);

  useEffect(() => {
    if (section === 'staff') {
      queueMicrotask(() => void loadStaff());
    }
    if (section === 'apk') {
      queueMicrotask(() => void loadApk());
    }
  }, [section, loadStaff, loadApk]);

  async function handleUploadApk(e: React.FormEvent) {
    e.preventDefault();
    setApkError(null);
    const versionCode = Number(apkVersionCode);
    if (apkVersionName.trim().length === 0) {
      setApkError('Enter the version name of the release.');
      return;
    }
    if (!Number.isInteger(versionCode) || versionCode < 1) {
      setApkError('Enter the version code as a positive whole number.');
      return;
    }
    if (!apkFile) {
      setApkError('Choose the signed APK file to upload.');
      return;
    }
    setApkSaving(true);
    try {
      await api.uploadApkRelease({ file: apkFile, versionName: apkVersionName, versionCode });
      setApkFile(null);
      setApkVersionName('');
      setApkVersionCode('');
      if (apkInputRef.current) {
        apkInputRef.current.value = '';
      }
      await loadApk();
    } catch (err) {
      setApkError(err instanceof Error ? err.message : 'The APK upload failed.');
    } finally {
      setApkSaving(false);
    }
  }

  async function handleMakeCurrentApk(releaseId: string) {
    setApkError(null);
    setApkBusyId(releaseId);
    try {
      await api.makeCurrentApkRelease(releaseId);
      await loadApk();
    } catch (err) {
      setApkError(err instanceof Error ? err.message : 'Could not publish that release.');
    } finally {
      setApkBusyId(null);
    }
  }

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    setRoomError(null);
    setRoomSaving(true);
    try {
      const res = await authFetch('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({
          roomNumber,
          floor,
          roomType,
          notes: roomNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not add room.');
      setRoomNumber('');
      setRoomNotes('');
      onRoomsChanged();
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : 'Room creation failed.');
    } finally {
      setRoomSaving(false);
    }
  }

  async function handleToggleRoomActive(room: RoomWithBooking) {
    const res = await authFetch(`/api/rooms/${room.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !room.isActive }),
    });
    if (res.ok) {
      onRoomsChanged();
    }
  }

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    setStaffError(null);
    setStaffSaving(true);
    try {
      const res = await authFetch('/api/staff', {
        method: 'POST',
        body: JSON.stringify({
          username: staffUsername,
          displayName: staffDisplayName,
          email: staffEmail,
          role: staffRole,
          password: staffPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create staff account.');
      setStaffUsername('');
      setStaffDisplayName('');
      setStaffEmail('');
      setStaffPassword('');
      await loadStaff();
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'Failed to create staff.');
    } finally {
      setStaffSaving(false);
    }
  }

  async function handleStaffPatch(
    staffId: string,
    payload: { isActive?: boolean; unlockAccount?: boolean; role?: 'admin' | 'receptionist' },
  ) {
    const res = await authFetch(`/api/staff/${staffId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      await loadStaff();
    }
  }

  async function handleStartTotp() {
    setTotpError(null);
    setTotpBusy(true);
    try {
      const res = await authFetch('/api/admin/totp/setup', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not start 2FA setup.');
      setTotpSetup(data);
    } catch (err) {
      setTotpError(err instanceof Error ? err.message : 'Setup failed.');
    } finally {
      setTotpBusy(false);
    }
  }

  async function handleVerifyTotp(e: React.FormEvent) {
    e.preventDefault();
    setTotpError(null);
    setTotpBusy(true);
    try {
      const res = await authFetch('/api/admin/totp/verify', {
        method: 'POST',
        body: JSON.stringify({ code: totpCode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Verification failed.');
      setTotpSetup(null);
      setTotpCode('');
      onUserUpdated(data.user);
    } catch (err) {
      setTotpError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setTotpBusy(false);
    }
  }

  async function handleDisableTotp() {
    setTotpBusy(true);
    try {
      const res = await authFetch('/api/admin/totp/disable', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        setTotpSetup(null);
        onUserUpdated(data.user);
      }
    } finally {
      setTotpBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Admin Console</h1>
        <p className="text-sm text-[var(--muted)] mt-0.5">
          Manage Magvig lodge room inventory, reception staff accounts, and 2FA security
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[var(--surface-variant)] w-fit">
        <button
          type="button"
          onClick={() => setSection('rooms')}
          className={`min-h-[36px] px-3.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
            section === 'rooms'
              ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]'
              : 'text-[var(--muted)] hover:text-[var(--ink)]'
          }`}
        >
          <BedDouble className="w-3.5 h-3.5" />
          <span>Rooms ({rooms.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSection('staff')}
          className={`min-h-[36px] px-3.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
            section === 'staff'
              ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]'
              : 'text-[var(--muted)] hover:text-[var(--ink)]'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Staff Accounts</span>
        </button>
        <button
          type="button"
          onClick={() => setSection('apk')}
          className={`min-h-[36px] px-3.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
            section === 'apk'
              ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]'
              : 'text-[var(--muted)] hover:text-[var(--ink)]'
          }`}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Guest APK</span>
        </button>
        <button
          type="button"
          onClick={() => setSection('security')}
          className={`min-h-[36px] px-3.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
            section === 'security'
              ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]'
              : 'text-[var(--muted)] hover:text-[var(--ink)]'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Admin 2FA</span>
        </button>
      </div>

      {section === 'rooms' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateRoom}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4"
          >
            <h2 className="text-sm font-semibold">Add New Room</h2>
            {roomError && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-[var(--danger)] bg-[var(--danger-bg)] text-xs text-[var(--danger)]"
              >
                {roomError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
                  Room Number
                </label>
                <input
                  type="text"
                  required
                  value={roomNumber}
                  onChange={(e) => setRoomNumber(e.target.value)}
                  placeholder="e.g. 205"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
                  Floor
                </label>
                <input
                  type="text"
                  required
                  value={floor}
                  onChange={(e) => setFloor(e.target.value)}
                  placeholder="First"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
                  Room Type
                </label>
                <select
                  value={roomType}
                  onChange={(e) => setRoomType(e.target.value as 'Standard' | 'Deluxe' | 'Suite')}
                  className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm"
                >
                  <option value="Standard">Standard</option>
                  <option value="Deluxe">Deluxe</option>
                  <option value="Suite">Suite</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  value={roomNotes}
                  onChange={(e) => setRoomNotes(e.target.value)}
                  placeholder="Optional wing/bed notes"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={roomSaving}
                className="min-h-[44px] px-4 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>{roomSaving ? 'Adding...' : 'Add Room'}</span>
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-variant)] text-xs font-semibold text-[var(--muted)]">
                  <th className="py-3 px-4">Room #</th>
                  <th className="py-3 px-4">Floor</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Notes</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-sm">
                {rooms.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 px-4 font-mono-tabular font-semibold">{r.roomNumber}</td>
                    <td className="py-3 px-4">{r.floor}</td>
                    <td className="py-3 px-4">{r.roomType}</td>
                    <td className="py-3 px-4 text-xs text-[var(--muted)]">{r.notes || '—'}</td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2.5 py-1 rounded text-xs font-semibold ${
                          r.isActive
                            ? 'bg-[var(--success-bg)] text-[var(--success)]'
                            : 'bg-[var(--surface-variant)] text-[var(--muted)]'
                        }`}
                      >
                        {r.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        disabled={Boolean(r.activeBooking)}
                        onClick={() => handleToggleRoomActive(r)}
                        title={
                          r.activeBooking ? 'Check out active guest before deactivating' : undefined
                        }
                        className="min-h-[38px] px-3 rounded-lg border border-[var(--border)] text-xs font-semibold hover:bg-[var(--surface-variant)] disabled:opacity-40"
                      >
                        {r.isActive ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'staff' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateStaff}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4"
          >
            <h2 className="text-sm font-semibold">Create Receptionist or Admin Account</h2>
            {staffError && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-[var(--danger)] bg-[var(--danger-bg)] text-xs text-[var(--danger)]"
              >
                {staffError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
                  Username
                </label>
                <input
                  type="text"
                  required
                  value={staffUsername}
                  onChange={(e) => setStaffUsername(e.target.value)}
                  placeholder="frontdesk_day"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={staffDisplayName}
                  onChange={(e) => setStaffDisplayName(e.target.value)}
                  placeholder="Prakash Naik"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
                  Email
                </label>
                <input
                  type="email"
                  required
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  placeholder="desk@magvig.in"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">Role</label>
                <select
                  value={staffRole}
                  onChange={(e) => setStaffRole(e.target.value as 'receptionist' | 'admin')}
                  className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm"
                >
                  <option value="receptionist">Receptionist</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
                  Initial Password (min 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={staffPassword}
                  onChange={(e) => setStaffPassword(e.target.value)}
                  placeholder="Set staff login password"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={staffSaving}
                className="min-h-[44px] px-4 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <UserPlus className="w-4 h-4" />
                <span>{staffSaving ? 'Creating...' : 'Create Staff Account'}</span>
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-x-auto">
            {staffLoading ? (
              <div className="h-32 animate-pulse" />
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface-variant)] text-xs font-semibold text-[var(--muted)]">
                    <th className="py-3 px-4">Staff Member</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">2FA</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)] text-sm">
                  {staffList.map((member) => (
                    <tr key={member.id}>
                      <td className="py-3 px-4">
                        <div className="font-semibold">{member.displayName}</div>
                        <div className="text-xs font-mono-tabular text-[var(--muted)]">
                          @{member.username} · {member.email}
                        </div>
                      </td>
                      <td className="py-3 px-4 capitalize font-medium">{member.role}</td>
                      <td className="py-3 px-4 text-xs">
                        {member.totpEnabled ? 'TOTP Enabled' : 'Off'}
                      </td>
                      <td className="py-3 px-4">
                        {member.isLocked ? (
                          <span className="px-2.5 py-1 rounded text-xs font-semibold bg-[var(--danger-bg)] text-[var(--danger)]">
                            Locked
                          </span>
                        ) : (
                          <span
                            className={`px-2.5 py-1 rounded text-xs font-semibold ${
                              member.isActive
                                ? 'bg-[var(--success-bg)] text-[var(--success)]'
                                : 'bg-[var(--surface-variant)] text-[var(--muted)]'
                            }`}
                          >
                            {member.isActive ? 'Active' : 'Deactivated'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                        {member.isLocked && (
                          <button
                            type="button"
                            onClick={() => handleStaffPatch(member.id, { unlockAccount: true })}
                            className="min-h-[38px] px-3 rounded-lg border border-[var(--border)] text-xs font-semibold inline-flex items-center gap-1 hover:bg-[var(--surface-variant)]"
                          >
                            <LockOpen className="w-3.5 h-3.5" />
                            <span>Unlock</span>
                          </button>
                        )}
                        {member.id !== currentUser.id && (
                          <button
                            type="button"
                            onClick={() =>
                              handleStaffPatch(member.id, { isActive: !member.isActive })
                            }
                            className="min-h-[38px] px-3 rounded-lg border border-[var(--border)] text-xs font-semibold hover:bg-[var(--surface-variant)]"
                          >
                            {member.isActive ? 'Deactivate' : 'Reactivate'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {section === 'apk' && (
        <div className="space-y-6">
          <form
            onSubmit={handleUploadApk}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4"
          >
            <div>
              <h2 className="text-sm font-semibold">Publish Guest APK Release</h2>
              <p className="text-xs text-[var(--muted)] mt-1">
                Upload the signed release build. After upload, mark it current so reception hands
                out the new download link.
              </p>
            </div>
            {apkError && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-[var(--danger)] bg-[var(--danger-bg)] text-xs text-[var(--danger)]"
              >
                {apkError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
                  Version Name
                </label>
                <input
                  type="text"
                  required
                  value={apkVersionName}
                  onChange={(e) => setApkVersionName(e.target.value)}
                  placeholder="1.0.0"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
                  Version Code
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  step={1}
                  value={apkVersionCode}
                  onChange={(e) => setApkVersionCode(e.target.value)}
                  placeholder="1"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
                  Signed APK File (max 120 MB)
                </label>
                <input
                  type="file"
                  required
                  ref={apkInputRef}
                  accept=".apk,application/vnd.android.package-archive"
                  onChange={(e) => setApkFile(e.target.files?.[0] ?? null)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs file:mr-3 file:px-3 file:py-1.5 file:rounded-md file:border-0 file:bg-[var(--surface-variant)] file:text-xs file:font-semibold"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={apkSaving}
                className="min-h-[44px] px-4 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>{apkSaving ? 'Uploading...' : 'Upload Release'}</span>
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-x-auto">
            {apkLoading ? (
              <div className="h-32 animate-pulse" />
            ) : apkList.length === 0 ? (
              <div className="p-6 text-center text-sm text-[var(--muted)]">
                No guest APK releases yet. Upload a signed build to publish the download link.
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface-variant)] text-xs font-semibold text-[var(--muted)]">
                    <th className="py-3 px-4">Version</th>
                    <th className="py-3 px-4">Size</th>
                    <th className="py-3 px-4">SHA-256</th>
                    <th className="py-3 px-4">Uploaded</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)] text-sm">
                  {apkList.map((release) => (
                    <tr key={release.id}>
                      <td className="py-3 px-4">
                        <div className="font-semibold font-mono-tabular">{release.versionName}</div>
                        <div className="text-xs text-[var(--muted)]">
                          code {release.versionCode}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono-tabular">
                        {formatBytes(release.sizeBytes)}
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-xs" title={release.sha256}>
                        {release.sha256.slice(0, 12)}…
                      </td>
                      <td className="py-3 px-4 text-xs text-[var(--muted)]">
                        {formatIstDateTime(release.createdAt)}
                      </td>
                      <td className="py-3 px-4">
                        {release.isCurrent ? (
                          <span className="px-2.5 py-1 rounded text-xs font-semibold bg-[var(--success-bg)] text-[var(--success)]">
                            Current
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded text-xs font-semibold bg-[var(--surface-variant)] text-[var(--muted)]">
                            Archived
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {release.isCurrent ? (
                          <a
                            href="/api/download/latest.apk"
                            className="min-h-[38px] px-3 rounded-lg border border-[var(--border)] text-xs font-semibold inline-flex items-center hover:bg-[var(--surface-variant)]"
                          >
                            Download
                          </a>
                        ) : (
                          <button
                            type="button"
                            disabled={apkBusyId === release.id}
                            onClick={() => handleMakeCurrentApk(release.id)}
                            className="min-h-[38px] px-3 rounded-lg border border-[var(--border)] text-xs font-semibold hover:bg-[var(--surface-variant)] disabled:opacity-50"
                          >
                            {apkBusyId === release.id ? 'Publishing...' : 'Make current'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <h2 className="text-sm font-semibold">Guest Install Steps</h2>
            <ol className="mt-2 space-y-1.5 text-xs text-[var(--muted)] list-decimal list-inside">
              {APK_INSTALL_STEPS.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <p className="mt-3 text-xs text-[var(--muted)]">
              Share the download page over the lodge WiFi. Guests can also install the lodge CA
              certificate from <code className="font-mono-tabular">/api/download/lodge-ca.crt</code>
              .
            </p>
          </div>
        </div>
      )}

      {section === 'security' && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-5 max-w-2xl">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold">Admin Two-Factor Authentication (TOTP)</h2>
              <p className="text-xs text-[var(--muted)] mt-1">
                Protects LAN admin sign-ins using any offline RFC-6238 authenticator app (Aegis,
                Google Authenticator, 2FAS).
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded text-xs font-semibold whitespace-nowrap ${
                currentUser.totpEnabled
                  ? 'bg-[var(--success-bg)] text-[var(--success)]'
                  : 'bg-[var(--surface-variant)] text-[var(--muted)]'
              }`}
            >
              {currentUser.totpEnabled ? '2FA Enabled' : 'Not Configured'}
            </span>
          </div>

          {totpError && (
            <div className="p-3 rounded-lg border border-[var(--danger)] bg-[var(--danger-bg)] text-xs text-[var(--danger)]">
              {totpError}
            </div>
          )}

          {currentUser.totpEnabled ? (
            <div className="space-y-4">
              <p className="text-sm text-[var(--muted)]">
                Your admin account requires a 6-digit authenticator code during LAN credential
                login.
              </p>
              <button
                type="button"
                disabled={totpBusy}
                onClick={handleDisableTotp}
                className="min-h-[44px] px-4 rounded-lg border border-[var(--danger)] text-[var(--danger)] text-xs font-semibold hover:bg-[var(--danger-bg)]"
              >
                Disable 2FA
              </button>
            </div>
          ) : !totpSetup ? (
            <button
              type="button"
              disabled={totpBusy}
              onClick={handleStartTotp}
              className="min-h-[44px] px-4 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-xs font-semibold inline-flex items-center gap-2"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{totpBusy ? 'Generating Secret...' : 'Enroll TOTP Authenticator'}</span>
            </button>
          ) : (
            <div className="space-y-5 pt-2 border-t border-[var(--border)]">
              <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-6 items-center">
                <QrCodeCanvas
                  value={totpSetup.otpauthUri}
                  size={152}
                  label="TOTP enrollment QR code"
                />
                <div className="space-y-3">
                  <div>
                    <p className="text-xs font-semibold text-[var(--muted)]">Manual Secret Key</p>
                    <p className="font-mono-tabular text-sm font-bold tracking-wider mt-0.5 break-all">
                      {totpSetup.secret}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[var(--muted)] mb-1">
                      Save Recovery Codes Offline
                    </p>
                    <div className="grid grid-cols-2 gap-1.5 font-mono-tabular text-xs">
                      {totpSetup.recoveryCodes.map((code) => (
                        <div
                          key={code}
                          className="px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--bg)]"
                        >
                          {code}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <form onSubmit={handleVerifyTotp} className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
                    Confirm 6-Digit Code from App
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    className="w-44 min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm font-mono-tabular tracking-widest"
                  />
                </div>
                <button
                  type="submit"
                  disabled={totpBusy}
                  className="min-h-[44px] px-5 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-xs font-semibold"
                >
                  {totpBusy ? 'Verifying...' : 'Activate 2FA'}
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
