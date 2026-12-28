import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query as firestoreQuery,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { StatusBadge } from '../../components/DesignSystem';
import {
  EmptyState,
  ErrorState,
  FormattedErrorText,
  TableSkeleton,
} from '../../components/StatePanels';
import { useAppContext } from '../../contexts/AppContext';
import { networkConverter } from '../../firebase/converters';
import { getUserFacingErrorMessage } from '../../firebase/errors';
import { getFirebaseServices } from '../../firebase/init';
import type { NetworkDoc } from '../../firebase/types';
import { PASSWORD_REVEAL_DURATION_MS } from '../../lib/constants';

export function NetworksTab() {
  const { hotelName, online } = useAppContext();

  // Hotel name editor state
  const [hotelNameDraft, setHotelNameDraft] = useState(hotelName);
  const [hotelSaving, setHotelSaving] = useState(false);
  const [hotelFeedback, setHotelFeedback] = useState<string | null>(null);
  const [hotelError, setHotelError] = useState<string | null>(null);

  useEffect(() => {
    setHotelNameDraft(hotelName);
  }, [hotelName]);

  // Networks list state
  const [networks, setNetworks] = useState<NetworkDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  // Per-row 10-second password reveal state
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());
  const revealTimersRef = useRef<Map<string, ReturnType<typeof globalThis.setTimeout>>>(
    new Map(),
  );

  // Add / edit form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingNetwork, setEditingNetwork] = useState<NetworkDoc | null>(null);
  const [label, setLabel] = useState('');
  const [ssid, setSsid] = useState('');
  const [password, setPassword] = useState('');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Delete confirm state
  const [deleteTarget, setDeleteTarget] = useState<NetworkDoc | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    const timers = revealTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        globalThis.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  useEffect(() => {
    const services = getFirebaseServices();
    if (!services) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    const col = collection(services.db, 'networks').withConverter(networkConverter);
    const unsubscribe = onSnapshot(
      firestoreQuery(col, limit(50)),
      (snapshot) => {
        setNetworks(snapshot.docs.map((d) => d.data()));
        setLoading(false);
        setError(null);
      },
      (err) => {
        setError(getUserFacingErrorMessage(err, 'Could not load WiFi networks.'));
        setLoading(false);
      },
    );

    return () => unsubscribe();
  }, [retryKey]);

  const toggleRevealPassword = (id: string) => {
    const existingTimer = revealTimersRef.current.get(id);
    if (existingTimer) {
      globalThis.clearTimeout(existingTimer);
      revealTimersRef.current.delete(id);
    }

    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
        const timer = globalThis.setTimeout(() => {
          setRevealedIds((curr) => {
            const updated = new Set(curr);
            updated.delete(id);
            return updated;
          });
          revealTimersRef.current.delete(id);
        }, PASSWORD_REVEAL_DURATION_MS);
        revealTimersRef.current.set(id, timer);
      }
      return next;
    });
  };

  const handleSaveHotelName = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const services = getFirebaseServices();
    if (!services) {
      return;
    }
    const trimmed = hotelNameDraft.trim();
    if (!trimmed) {
      setHotelError('Hotel name cannot be empty.');
      return;
    }

    setHotelSaving(true);
    setHotelError(null);
    setHotelFeedback(null);
    try {
      await setDoc(doc(services.db, 'lodge', 'config'), { hotelName: trimmed }, { merge: true });
      setHotelFeedback('Hotel name saved.');
      globalThis.setTimeout(() => setHotelFeedback(null), 2500);
    } catch (err) {
      setHotelError(getUserFacingErrorMessage(err, 'Could not save hotel name.'));
    } finally {
      setHotelSaving(false);
    }
  };

  const openAddForm = () => {
    setEditingNetwork(null);
    setLabel('');
    setSsid('');
    setPassword('');
    setActive(true);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditForm = (network: NetworkDoc) => {
    setEditingNetwork(network);
    setLabel(network.label);
    setSsid(network.ssid);
    setPassword(network.password);
    setActive(network.active);
    setFormError(null);
    setFormOpen(true);
  };

  const handleSaveNetwork = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const services = getFirebaseServices();
    if (!services) {
      return;
    }

    const cleanLabel = label.trim();
    const cleanSsid = ssid.trim();
    if (!cleanLabel) {
      setFormError('Enter a short label for this router or hotspot.');
      return;
    }
    if (!cleanSsid) {
      setFormError('Enter the WiFi network name (SSID).');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      if (editingNetwork) {
        await updateDoc(doc(services.db, 'networks', editingNetwork.id), {
          label: cleanLabel,
          ssid: cleanSsid,
          password,
          active,
        });
      } else {
        await addDoc(collection(services.db, 'networks'), {
          label: cleanLabel,
          ssid: cleanSsid,
          password,
          active,
        });
      }
      setFormOpen(false);
      setEditingNetwork(null);
      setPassword('');
    } catch (err) {
      setFormError(getUserFacingErrorMessage(err, 'Could not save WiFi network.'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (network: NetworkDoc) => {
    const services = getFirebaseServices();
    if (!services) {
      return;
    }
    setActionError(null);
    try {
      await updateDoc(doc(services.db, 'networks', network.id), {
        active: !network.active,
      });
    } catch (err) {
      setActionError(getUserFacingErrorMessage(err, 'Could not update network status.'));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) {
      return;
    }
    const services = getFirebaseServices();
    if (!services) {
      return;
    }
    setDeleteBusy(true);
    setActionError(null);
    try {
      await deleteDoc(doc(services.db, 'networks', deleteTarget.id));
      setDeleteTarget(null);
    } catch (err) {
      setActionError(getUserFacingErrorMessage(err, 'Could not delete network.'));
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <section className="space-y-6">
      <div className="ll-card">
        <p className="ll-eyebrow text-accent">Property</p>
        <h2 className="ll-title mt-1 text-ink">Hotel name</h2>
        <p className="mt-1 text-[14px] leading-[20px] text-muted">
          Shown in the sidebar, WhatsApp messages, and incoming intercom calls on guest phones.
        </p>

        <form onSubmit={handleSaveHotelName} className="mt-4 flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            value={hotelNameDraft}
            onChange={(e) => {
              setHotelNameDraft(e.target.value);
              setHotelError(null);
            }}
            maxLength={100}
            aria-label="Hotel name"
            placeholder="Enter lodge or hotel name"
            className="ll-input block min-h-[50px] flex-1 px-4 py-2"
          />
          <button
            type="submit"
            disabled={hotelSaving || !online}
            className="ll-btn-primary"
          >
            {hotelSaving ? 'Saving...' : 'Save name'}
          </button>
        </form>
        {hotelError ? (
          <p role="alert" className="mt-2 text-[14px] leading-[20px] text-danger">
            {hotelError}
          </p>
        ) : null}
        {hotelFeedback ? (
          <p className="mt-2 text-[14px] leading-[20px] text-success">{hotelFeedback}</p>
        ) : null}
      </div>

      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="ll-eyebrow text-accent">Connectivity</p>
            <h1 className="ll-headline mt-1 text-ink">WiFi networks</h1>
            <p className="mt-1 max-w-2xl text-[14px] leading-[20px] text-muted">
              Add every router, or every demo hotspot, here. The guest app joins any active
              network automatically during the stay.
            </p>
          </div>
          <button
            type="button"
            onClick={openAddForm}
            disabled={!online}
            className="ll-btn-primary"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add network</span>
          </button>
        </div>

        {actionError ? (
          <div
            role="alert"
            className="break-words rounded-[18px] border border-danger-border bg-danger-container px-5 py-4 text-[14px] leading-[20px] text-danger [overflow-wrap:anywhere]"
          >
            <FormattedErrorText message={actionError} />
          </div>
        ) : null}

        {loading ? (
          <TableSkeleton rows={3} label="Loading WiFi networks..." />
        ) : error ? (
          <ErrorState message={error} onRetry={() => setRetryKey((k) => k + 1)} />
        ) : networks.length === 0 ? (
          <EmptyState
            title="No WiFi networks added"
            description="Add a lodge router or demo hotspot so checked-in guests can connect automatically."
            actionLabel="Add network"
            onAction={openAddForm}
          />
        ) : (
          <div className="overflow-x-auto rounded-[18px] border border-border bg-surface">
            <table className="min-w-full divide-y divide-border text-left text-[14px] leading-[20px]">
              <thead className="bg-surface-variant">
                <tr>
                  <th scope="col" className="ll-eyebrow px-6 py-4 text-muted">
                    Label
                  </th>
                  <th scope="col" className="ll-eyebrow px-4 py-4 text-muted">
                    SSID
                  </th>
                  <th scope="col" className="ll-eyebrow px-4 py-4 text-muted">
                    Password
                  </th>
                  <th scope="col" className="ll-eyebrow px-4 py-4 text-muted">
                    Status
                  </th>
                  <th scope="col" className="ll-eyebrow px-6 py-4 text-right text-muted">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {networks.map((network) => {
                  const revealed = revealedIds.has(network.id);
                  return (
                    <tr key={network.id} className="transition-colors hover:bg-surface-variant/60">
                      <td className="px-6 py-4 font-semibold text-ink">{network.label}</td>
                      <td className="px-4 py-4 font-mono text-[13px] text-ink">{network.ssid}</td>
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[13px] text-ink">
                            {revealed ? network.password || '(open)' : '••••••••'}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleRevealPassword(network.id)}
                            aria-label={
                              revealed
                                ? `Hide password for ${network.label}`
                                : `Show password for ${network.label}`
                            }
                            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full border border-border bg-primary-container px-3 py-1 text-[13px] font-semibold text-ink transition-colors hover:border-accent"
                          >
                            {revealed ? (
                              <>
                                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Hide</span>
                              </>
                            ) : (
                              <>
                                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Show</span>
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <StatusBadge tone={network.active ? 'success' : 'neutral'}>
                          {network.active ? 'Active' : 'Disabled'}
                        </StatusBadge>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => void handleToggleActive(network)}
                            disabled={!online}
                            className="inline-flex min-h-[36px] items-center rounded-full border border-border bg-primary-container px-4 py-1.5 text-[13px] font-semibold text-ink transition-colors hover:border-accent disabled:opacity-45"
                          >
                            {network.active ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditForm(network)}
                            disabled={!online}
                            className="inline-flex min-h-[36px] items-center rounded-full border border-border bg-primary-container px-4 py-1.5 text-[13px] font-semibold text-ink transition-colors hover:border-accent disabled:opacity-45"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(network)}
                            disabled={!online}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-danger-border bg-danger-container px-4 py-1.5 text-[13px] font-semibold text-danger transition-opacity hover:opacity-85 disabled:opacity-45"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {formOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="network-dialog-title"
          className="fixed inset-0 z-40 flex items-center justify-center bg-scrim p-4"
        >
          <form onSubmit={handleSaveNetwork} className="ll-card w-full max-w-md">
            <h2 id="network-dialog-title" className="ll-title text-ink">
              {editingNetwork ? 'Edit WiFi network' : 'Add WiFi network'}
            </h2>

            <div className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="net-label"
                  className="block text-[14px] leading-[20px] font-semibold text-ink"
                >
                  Label
                </label>
                <input
                  id="net-label"
                  type="text"
                  required
                  maxLength={60}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Floor 1 Router"
                  className="ll-input mt-1.5 block min-h-[48px] w-full px-4 py-2"
                />
              </div>

              <div>
                <label
                  htmlFor="net-ssid"
                  className="block text-[14px] leading-[20px] font-semibold text-ink"
                >
                  WiFi name (SSID)
                </label>
                <input
                  id="net-ssid"
                  type="text"
                  required
                  maxLength={64}
                  value={ssid}
                  onChange={(e) => setSsid(e.target.value)}
                  placeholder="Exact network name"
                  className="ll-input mt-1.5 block min-h-[48px] w-full px-4 py-2 font-mono text-[14px]"
                />
              </div>

              <div>
                <label
                  htmlFor="net-password"
                  className="block text-[14px] leading-[20px] font-semibold text-ink"
                >
                  Password
                </label>
                <input
                  id="net-password"
                  type="password"
                  autoComplete="new-password"
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Leave blank only for open networks"
                  className="ll-input mt-1.5 block min-h-[48px] w-full px-4 py-2 font-mono text-[14px]"
                />
              </div>

              <label className="flex items-center gap-2.5 pt-1 text-[14px] leading-[20px] text-ink">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="h-4 w-4 rounded border-border accent-primary"
                />
                <span>Active (available to checked-in guests)</span>
              </label>
            </div>

            {formError ? (
              <p role="alert" className="mt-4 text-[14px] leading-[20px] text-danger">
                {formError}
              </p>
            ) : null}

            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                disabled={saving}
                className="ll-btn-secondary"
              >
                Cancel
              </button>
              <button type="submit" disabled={saving} className="ll-btn-primary">
                {saving ? 'Saving...' : 'Save network'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      <ConfirmDialog
        open={deleteTarget !== null}
        title={`Delete ${deleteTarget?.label ?? 'network'}?`}
        description="Guests will no longer receive this network configuration automatically."
        confirmLabel="Delete network"
        destructive
        busy={deleteBusy}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
