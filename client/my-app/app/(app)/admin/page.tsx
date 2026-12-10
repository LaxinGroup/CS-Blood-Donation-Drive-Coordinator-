'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw, Trash2 } from 'lucide-react';
import { api, Drive, User } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import Modal from '@/components/Modal';

interface AuditLog {
    id: string;
    user_id?: string;
    action: string;
    details?: Record<string, unknown>;
    ip_address?: string;
    created_at: string;
    full_name?: string;
    email?: string;
    role?: string;
}

type PendingDelete = { kind: 'user'; target: User } | { kind: 'drive'; target: Drive };
type Notice = { tone: 'ok' | 'bad'; text: string };

const ROLE_NAME: Record<User['role'], string> = {
    DONOR: 'Donor',
    COORDINATOR: 'Coordinator',
    STAFF: 'Medical staff',
    ADMIN: 'Admin',
};

const STATUS_TONE: Record<Drive['status'], string> = {
    UPCOMING: 'chip--ok',
    ONGOING: 'chip--warn',
    COMPLETED: 'chip--plain',
    CANCELLED: 'chip--bad',
};

function errorText(e: unknown, fallback: string): string {
    return (e as { message?: string })?.message || fallback;
}

function formatDate(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function AdminPage() {
    const { user, isAuthenticated, isLoading: authLoading } = useAuth();
    const router = useRouter();
    const [users, setUsers] = useState<User[]>([]);
    const [drives, setDrives] = useState<Drive[]>([]);
    const [logs, setLogs] = useState<AuditLog[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [notice, setNotice] = useState<Notice | null>(null);
    const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);

    // state is set only in the request's callbacks (isLoading starts true)
    const loadAdminData = () => {
        Promise.all([api.getUsers(), api.getDrives(), api.getAuditLogs()])
            .then(([usersRes, drivesRes, logsRes]) => {
                setUsers(usersRes.users || []);
                setDrives(drivesRes.drives || []);
                setLogs((logsRes.logs as AuditLog[]) || []);
                setLoadError(null);
            })
            .catch((e) => {
                console.warn('Failed to load admin data', e);
                setLoadError('Users, drives and the audit log could not load. Check your connection and reload the page.');
            })
            .finally(() => setIsLoading(false));
    };

    useEffect(() => {
        if (authLoading) return;
        if (!isAuthenticated) {
            router.push('/login');
            return;
        }
        if (user?.role !== 'ADMIN') {
            router.push('/');
            return;
        }
        loadAdminData();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isAuthenticated, user?.role, authLoading]);

    const flash = (next: Notice) => {
        setNotice(next);
        setTimeout(() => setNotice(null), 4500);
    };

    const handleRoleChange = async (userId: string, newRole: string) => {
        try {
            await api.updateUserRole(userId, newRole);
            flash({ tone: 'ok', text: `Role changed to ${ROLE_NAME[newRole as User['role']] ?? newRole}.` });
            loadAdminData();
        } catch (e: unknown) {
            flash({ tone: 'bad', text: errorText(e, 'The role could not be changed.') });
        }
    };

    const confirmDelete = async () => {
        if (!pendingDelete) return;
        setIsDeleting(true);
        try {
            if (pendingDelete.kind === 'user') {
                const res = await api.adminDeleteUser(pendingDelete.target.id);
                flash({ tone: 'ok', text: res.message });
            } else {
                const res = await api.adminDeleteDrive(pendingDelete.target.id);
                flash({ tone: 'ok', text: `Drive deleted. ${res.notified_count} donor(s) notified.` });
            }
            setPendingDelete(null);
            loadAdminData();
        } catch (e: unknown) {
            setPendingDelete(null);
            flash({ tone: 'bad', text: errorText(e, 'The delete did not go through.') });
        } finally {
            setIsDeleting(false);
        }
    };

    return (
        <div className="grid gap-10">
            <header className="grid gap-2">
                <p className="app-label">Admin</p>
                <h1 className="app-title">Users, drives and audit log</h1>
            </header>

            {notice && (
                <div className={`notice notice--${notice.tone}`} role={notice.tone === 'ok' ? 'status' : 'alert'}>
                    {notice.text}
                </div>
            )}
            {loadError && <div className="notice notice--bad" role="alert">{loadError}</div>}

            <UsersSection
                users={users}
                currentUserId={user?.id}
                isLoading={isLoading}
                onRoleChange={handleRoleChange}
                onDelete={(target) => setPendingDelete({ kind: 'user', target })}
            />

            <DrivesSection
                drives={drives}
                isLoading={isLoading}
                onDelete={(target) => setPendingDelete({ kind: 'drive', target })}
            />

            <AuditSection logs={logs} isLoading={isLoading} />

            {pendingDelete && (
                <ConfirmDeleteModal
                    pending={pendingDelete}
                    isDeleting={isDeleting}
                    onCancel={() => { if (!isDeleting) setPendingDelete(null); }}
                    onConfirm={confirmDelete}
                />
            )}
        </div>
    );
}

function UsersSection({ users, currentUserId, isLoading, onRoleChange, onDelete }: {
    users: User[];
    currentUserId?: string;
    isLoading: boolean;
    onRoleChange: (userId: string, role: string) => void;
    onDelete: (user: User) => void;
}) {
    return (
        <section className="app-card app-card--flush" aria-labelledby="users-h">
            <div className="flex flex-wrap items-baseline justify-between gap-2 p-6">
                <h2 id="users-h" className="app-h3">Users</h2>
                <span className="text-sm text-muted">{users.length} accounts</span>
            </div>
            <div className="overflow-x-auto border-t border-line">
                {isLoading ? (
                    <div className="grid gap-3 p-6">{[0, 1, 2].map((n) => <div key={n} className="skeleton h-10" />)}</div>
                ) : (
                    <table className="table">
                        <thead>
                            <tr>
                                <th>Name</th>
                                <th>Email</th>
                                <th>Group</th>
                                <th className="text-right">Role</th>
                                <th className="text-right"><span className="sr-only">Actions</span></th>
                            </tr>
                        </thead>
                        <tbody>
                            {users.length === 0 ? (
                                <tr>
                                    <td colSpan={5} className="text-center text-muted py-10">No accounts yet.</td>
                                </tr>
                            ) : users.map((u) => {
                                const isSelf = u.id === currentUserId;
                                return (
                                    <tr key={u.id}>
                                        <td className="font-medium">
                                            {u.full_name}
                                            {isSelf && <span className="chip chip--plain ml-2">You</span>}
                                        </td>
                                        <td className="text-muted">{u.email}</td>
                                        <td className="font-mono">{u.blood_group || '–'}</td>
                                        <td className="text-right">
                                            <label className="sr-only" htmlFor={`role-${u.id}`}>Role for {u.full_name}</label>
                                            <select
                                                id={`role-${u.id}`}
                                                className="input w-44 h-10"
                                                value={u.role}
                                                disabled={isSelf}
                                                onChange={(e) => onRoleChange(u.id, e.target.value)}
                                            >
                                                <option value="DONOR">Donor</option>
                                                <option value="COORDINATOR">Coordinator</option>
                                                <option value="STAFF">Medical staff</option>
                                                <option value="ADMIN">Admin</option>
                                            </select>
                                        </td>
                                        <td className="text-right">
                                            <button
                                                type="button"
                                                className="btn btn--secondary btn--sm"
                                                disabled={isSelf}
                                                onClick={() => onDelete(u)}
                                                aria-label={`Delete ${u.full_name}`}
                                            >
                                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                                                Delete
                                            </button>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                )}
            </div>
        </section>
    );
}

function DrivesSection({ drives, isLoading, onDelete }: {
    drives: Drive[];
    isLoading: boolean;
    onDelete: (drive: Drive) => void;
}) {
    return (
        <section className="app-card app-card--flush" aria-labelledby="drives-h">
            <div className="flex flex-wrap items-baseline justify-between gap-2 p-6">
                <h2 id="drives-h" className="app-h3">Drives</h2>
                <span className="text-sm text-muted">{drives.length} drives</span>
            </div>
            <div className="overflow-x-auto border-t border-line">
                {isLoading ? (
                    <div className="grid gap-3 p-6">{[0, 1, 2].map((n) => <div key={n} className="skeleton h-10" />)}</div>
                ) : drives.length === 0 ? (
                    <p className="empty">No drives yet.</p>
                ) : (
                    <table className="table">
                        <thead>
                            <tr>
                                <th>Drive</th>
                                <th>Date</th>
                                <th>Location</th>
                                <th>Status</th>
                                <th className="text-right">Booked</th>
                                <th className="text-right"><span className="sr-only">Actions</span></th>
                            </tr>
                        </thead>
                        <tbody>
                            {drives.map((d) => (
                                <tr key={d.id}>
                                    <td className="font-medium">{d.title}</td>
                                    <td className="text-muted tabular-nums">{formatDate(d.drive_date)}</td>
                                    <td className="text-muted">{d.location_name}</td>
                                    <td><span className={`chip ${STATUS_TONE[d.status] ?? 'chip--plain'}`}>{d.status}</span></td>
                                    <td className="text-right tabular-nums">{d.total_bookings ?? 0}/{d.total_capacity ?? 0}</td>
                                    <td className="text-right">
                                        <button
                                            type="button"
                                            className="btn btn--secondary btn--sm"
                                            onClick={() => onDelete(d)}
                                            aria-label={`Delete ${d.title}`}
                                        >
                                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                                            Delete
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
        </section>
    );
}

function AuditSection({ logs, isLoading }: { logs: AuditLog[]; isLoading: boolean }) {
    return (
        <section className="app-card app-card--flush" aria-labelledby="audit-h">
            <div className="flex flex-wrap items-baseline justify-between gap-2 p-6">
                <h2 id="audit-h" className="app-h3">Audit log</h2>
                <span className="text-sm text-muted">Newest first</span>
            </div>
            <div className="max-h-96 overflow-y-auto border-t border-line">
                {isLoading ? (
                    <div className="grid gap-3 p-6">{[0, 1, 2].map((n) => <div key={n} className="skeleton h-12" />)}</div>
                ) : logs.length === 0 ? (
                    <p className="empty">No actions recorded yet.</p>
                ) : (
                    <ul>
                        {logs.map((log) => (
                            <li key={log.id} className="flex items-start justify-between gap-4 border-b border-line px-6 py-4 last:border-b-0">
                                <div className="grid gap-1 min-w-0">
                                    <span className="text-sm">
                                        <span className="font-mono font-medium">{log.action}</span>
                                        <span className="text-muted"> · {log.full_name || log.email || 'System'}</span>
                                    </span>
                                    <span className="font-mono text-[13px] text-muted break-all">{JSON.stringify(log.details || {})}</span>
                                </div>
                                <span className="text-[13px] text-muted tabular-nums shrink-0">
                                    {new Date(log.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </section>
    );
}

function ConfirmDeleteModal({ pending, isDeleting, onCancel, onConfirm }: {
    pending: PendingDelete;
    isDeleting: boolean;
    onCancel: () => void;
    onConfirm: () => void;
}) {
    const isUser = pending.kind === 'user';
    const name = isUser ? pending.target.full_name : pending.target.title;
    const body = isUser
        ? 'Their sign-in account, bookings, donation history and notifications will be deleted permanently. They will no longer be able to sign in. This can\'t be undone.'
        : 'Its time slots, bookings and donation records will be deleted permanently. Donors with an active booking will get a "Drive cancelled" notification. This can\'t be undone.';

    return (
        <Modal
            title={`Delete ${name}?`}
            onClose={onCancel}
            footer={
                <>
                    <button type="button" className="btn btn--secondary" onClick={onCancel} disabled={isDeleting}>
                        Keep {isUser ? 'user' : 'drive'}
                    </button>
                    <button type="button" className="btn btn--primary" onClick={onConfirm} disabled={isDeleting}>
                        {isDeleting ? (
                            <>
                                <RefreshCw className="w-4 h-4 spin" aria-hidden="true" />
                                Deleting
                            </>
                        ) : (
                            <>
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                                Delete {isUser ? 'user' : 'drive'}
                            </>
                        )}
                    </button>
                </>
            }
        >
            <p className="text-muted">{body}</p>
        </Modal>
    );
}
