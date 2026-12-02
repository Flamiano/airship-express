'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
    Search,
    UserPlus,
    KeyRound,
    RefreshCw,
    Copy,
    Check,
    Eye,
    EyeOff,
    Sparkles,
    ShieldCheck,
    Building2,
    Mail,
    AlertCircle,
    Info,
    X,
    BadgeCheck,
    MailCheck,
    Trash2,
    Briefcase,
    ShoppingCart,
    CheckSquare,
    Square,
    Users,
    AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';
import { StatusBadge } from '../../../../components/ui/StatusBadge';
import { AppButton } from '../../../../components/ui/AppButton';
import { Pagination } from '../../../../components/global/pagination';
import { SearchableDropdown, SearchableDropdownOption } from '../../../../components/ui/SearchableDropdown';
import { EmployeeAccount } from '../../types';
import { supabase } from '../../../../lib/services/client/supabase';

const ROLE_OPTIONS = ['Admin', 'Purchase Officer', 'Operator'] as const;
type AssignedRole = typeof ROLE_OPTIONS[number];

// Neumorphic utility classes matching the Supply Chain design system
const NEU_CARD =
    'bg-[#ebf0f7] dark:bg-[#161826] rounded-3xl border border-white/80 dark:border-white/10 shadow-[-5px_-5px_12px_rgba(255,255,255,0.85),_5px_5px_12px_rgba(163,177,198,0.38)] dark:shadow-[-3px_-3px_8px_rgba(255,255,255,0.03),_5px_5px_14px_rgba(0,0,0,0.55)]';
const NEU_INSET =
    'bg-[#e4eaf3] dark:bg-[#10121c] border border-slate-200/60 dark:border-white/5 shadow-[inset_2px_2px_5px_rgba(163,177,198,0.42),_inset_-2px_-2px_5px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.65),_inset_-1px_-1px_3px_rgba(255,255,255,0.04)]';
const NEU_BTN =
    'bg-[#ebf0f7] dark:bg-[#1a1d2e] border border-white/80 dark:border-white/10 shadow-[-2px_-2px_5px_rgba(255,255,255,0.85),_2px_2px_6px_rgba(163,177,198,0.35)] dark:shadow-[-2px_-2px_5px_rgba(255,255,255,0.03),_2px_2px_6px_rgba(0,0,0,0.5)] active:scale-95 transition-all';

// Client-side strong password generator
function generateClientPassword(): string {
    const uppers = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lowers = 'abcdefghijkmnopqrstuvwxyz';
    const numbers = '23456789';
    const symbols = '!@#$%^&*';
    const all = uppers + lowers + numbers + symbols;

    const chars = [
        uppers[Math.floor(Math.random() * uppers.length)],
        lowers[Math.floor(Math.random() * lowers.length)],
        numbers[Math.floor(Math.random() * numbers.length)],
        symbols[Math.floor(Math.random() * symbols.length)],
    ];

    while (chars.length < 12) {
        chars.push(all[Math.floor(Math.random() * all.length)]);
    }

    for (let i = chars.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [chars[i], chars[j]] = [chars[j], chars[i]];
    }

    return chars.join('');
}

function getRoleTone(role: string): 'pink' | 'purple' | 'blue' | 'neutral' {
    const r = (role || '').toLowerCase();
    if (r === 'admin') return 'pink';
    if (r === 'purchase officer') return 'purple';
    if (r === 'operator') return 'blue';
    return 'neutral';
}

interface CreateAccountTabProps {
    onAccountsCountChange?: (count: number) => void;
}

export const CreateAccountTab: React.FC<CreateAccountTabProps> = ({ onAccountsCountChange }) => {
    const [employees, setEmployees] = useState<EmployeeAccount[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState<'all' | 'created' | 'pending' | 'requester'>('all');
    const [positionFilter, setPositionFilter] = useState<string>('all');
    const [requestColumnExists, setRequestColumnExists] = useState(true);
    const [showSqlNotice, setShowSqlNotice] = useState(true);

    // Per-row selected role (no default value!)
    const [rowRoles, setRowRoles] = useState<Record<string, string>>({});

    // Pagination state
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    // Bulk selection state
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [bulkRole, setBulkRole] = useState<string>(''); // No default!
    const [bulkGrantRequestAccess, setBulkGrantRequestAccess] = useState(false);
    const [isBulkProcessing, setIsBulkProcessing] = useState(false);

    // Modal state for Single Create Account
    const [createModalOpen, setCreateModalOpen] = useState(false);
    const [targetEmployeeForCreate, setTargetEmployeeForCreate] = useState<EmployeeAccount | null>(null);
    const [createRole, setCreateRole] = useState<string>(''); // Required, no default
    const [createCanRequest, setCreateCanRequest] = useState(false);
    const [createPassword, setCreatePassword] = useState('');
    const [showCreatePassword, setShowCreatePassword] = useState(true);
    const [isCreatingAccount, setIsCreatingAccount] = useState(false);
    const [createSuccessData, setCreateSuccessData] = useState<{
        email: string;
        password: string;
        role: string;
        name: string;
        emailSent?: boolean;
    } | null>(null);

    // Modal state for Change Password
    const [changePasswordModalOpen, setChangePasswordModalOpen] = useState(false);
    const [targetEmployeeForChange, setTargetEmployeeForChange] = useState<EmployeeAccount | null>(null);
    const [newPassword, setNewPassword] = useState('');
    const [showNewPassword, setShowNewPassword] = useState(true);
    const [isChangingPassword, setIsChangingPassword] = useState(false);
    const [changeSuccessData, setChangeSuccessData] = useState<{
        email: string;
        password: string;
        name: string;
    } | null>(null);

    // Modal state for Remove Account (Single or Bulk)
    const [removeModalOpen, setRemoveModalOpen] = useState(false);
    const [removeTargets, setRemoveTargets] = useState<EmployeeAccount[]>([]);
    const [isRemoving, setIsRemoving] = useState(false);

    // Per-row loading trackers
    const [togglingRequestId, setTogglingRequestId] = useState<string | null>(null);
    const [updatingRoleId, setUpdatingRoleId] = useState<string | null>(null);

    // Copy to clipboard tracker
    const [copiedField, setCopiedField] = useState<string | null>(null);

    const handleCopy = (text: string, fieldId: string) => {
        navigator.clipboard.writeText(text);
        setCopiedField(fieldId);
        toast.success('Copied to clipboard!');
        setTimeout(() => setCopiedField(null), 2500);
    };

    // Fetch ALL employees (no position filter)
    const fetchEmployees = useCallback(async (manual = false) => {
        if (manual) setIsRefreshing(true);
        else setIsLoading(true);

        try {
            const res = await fetch('/api/supplyChain/employee-accounts');
            const data = await res.json();

            if (!res.ok) {
                throw new Error(data.message || 'Failed to fetch employees');
            }

            const list: EmployeeAccount[] = data.employees || [];
            setEmployees(list);
            setRequestColumnExists(data.request_access_column_exists !== false);

            if (onAccountsCountChange) {
                onAccountsCountChange(data.total || list.length);
            }
            if (manual) toast.success('Employee list refreshed');
        } catch (error: any) {
            console.error('Fetch error:', error);
            toast.error(error.message || 'Failed to load employees');
        } finally {
            setIsLoading(false);
            setIsRefreshing(false);
        }
    }, [onAccountsCountChange]);

    useEffect(() => {
        fetchEmployees();
    }, [fetchEmployees]);

    // Supabase Realtime subscription
    useEffect(() => {
        const channelId = `employee_accounts_realtime_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const channel = supabase
            .channel(channelId)
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'mock_employees' },
                () => {
                    fetchEmployees(false);
                }
            )
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'users' },
                () => {
                    fetchEmployees(false);
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [fetchEmployees]);

    // Unique positions for position filter dropdown
    const uniquePositions = useMemo(() => {
        const counts = new Map<string, number>();
        employees.forEach(emp => {
            const pos = (emp.position || 'Unassigned').trim();
            counts.set(pos, (counts.get(pos) || 0) + 1);
        });
        return Array.from(counts.entries())
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([position, count]) => ({ position, count }));
    }, [employees]);

    const positionDropdownOptions: SearchableDropdownOption[] = useMemo(() => {
        return uniquePositions.map(({ position, count }) => ({
            value: position,
            label: position,
            count,
            icon: 'fas fa-briefcase',
            badgeTone: 'pink',
        }));
    }, [uniquePositions]);

    const roleDropdownOptions: SearchableDropdownOption[] = useMemo(() => [
        { value: 'Admin', label: 'Admin', icon: 'fas fa-shield-halved', badgeTone: 'pink' },
        { value: 'Purchase Officer', label: 'Purchase Officer', icon: 'fas fa-file-invoice-dollar', badgeTone: 'blue' },
        { value: 'Operator', label: 'Operator', icon: 'fas fa-user-gear', badgeTone: 'emerald' },
    ], []);

    // Filter employees by position, status, and search (NO hardcoded ADMIN filter!)
    const filteredEmployees = useMemo(() => {
        return employees.filter(emp => {
            if (positionFilter !== 'all') {
                const pos = (emp.position || 'Unassigned').trim();
                if (pos !== positionFilter) return false;
            }

            if (statusFilter === 'created' && !emp.has_account) return false;
            if (statusFilter === 'pending' && emp.has_account) return false;
            if (statusFilter === 'requester' && (!emp.has_account || !emp.can_request_items)) return false;

            if (searchTerm.trim()) {
                const term = searchTerm.toLowerCase();
                const name = (emp.display_name || '').toLowerCase();
                const email = (emp.email || '').toLowerCase();
                const empId = (emp.employee_id || '').toLowerCase();
                const dept = (emp.department || '').toLowerCase();
                const pos = (emp.position || '').toLowerCase();
                const role = (emp.role || '').toLowerCase();

                return (
                    name.includes(term) ||
                    email.includes(term) ||
                    empId.includes(term) ||
                    dept.includes(term) ||
                    pos.includes(term) ||
                    role.includes(term)
                );
            }

            return true;
        });
    }, [employees, positionFilter, statusFilter, searchTerm]);

    // Reset to page 1 when filters change
    useEffect(() => {
        setCurrentPage(1);
    }, [positionFilter, statusFilter, searchTerm, pageSize]);

    const totalPages = Math.max(1, Math.ceil(filteredEmployees.length / pageSize));
    const safeCurrentPage = Math.min(currentPage, totalPages);
    const paginatedEmployees = useMemo(() => {
        const start = (safeCurrentPage - 1) * pageSize;
        return filteredEmployees.slice(start, start + pageSize);
    }, [filteredEmployees, safeCurrentPage, pageSize]);

    // Selection helpers
    const selectedEmployees = useMemo(
        () => employees.filter(e => selectedIds.has(e.id)),
        [employees, selectedIds]
    );
    const selectedPending = useMemo(
        () => selectedEmployees.filter(e => !e.has_account),
        [selectedEmployees]
    );
    const selectedActive = useMemo(
        () => selectedEmployees.filter(e => e.has_account),
        [selectedEmployees]
    );

    const allVisibleSelected =
        paginatedEmployees.length > 0 && paginatedEmployees.every(e => selectedIds.has(e.id));

    const toggleSelectAllVisible = () => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (allVisibleSelected) {
                paginatedEmployees.forEach(e => next.delete(e.id));
            } else {
                paginatedEmployees.forEach(e => next.add(e.id));
            }
            return next;
        });
    };

    const toggleSelectOne = (id: string) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    // Open Single Create Account Modal
    const handleOpenCreateModal = (emp: EmployeeAccount) => {
        const preselectedRowRole = rowRoles[emp.id] || '';
        setTargetEmployeeForCreate(emp);
        setCreateRole(preselectedRowRole); // Empty if not chosen yet (required, no default!)
        setCreateCanRequest(false);
        setCreatePassword(generateClientPassword());
        setShowCreatePassword(true);
        setCreateSuccessData(null);
        setCreateModalOpen(true);
    };

    // Submit Single Create Account
    const handleConfirmCreateAccount = async () => {
        if (!targetEmployeeForCreate) return;
        if (!createRole) {
            toast.error('Please select an Assigned Role (Admin, Purchase Officer, or Operator).');
            return;
        }

        setIsCreatingAccount(true);
        try {
            const res = await fetch('/api/supplyChain/employee-accounts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    employeeId: targetEmployeeForCreate.employee_id,
                    employeeDbId: targetEmployeeForCreate.id,
                    email: targetEmployeeForCreate.email,
                    displayName: targetEmployeeForCreate.display_name,
                    department: targetEmployeeForCreate.department,
                    position: targetEmployeeForCreate.position,
                    role: createRole,
                    password: createPassword,
                    canRequestItems: createCanRequest,
                }),
            });

            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.message || 'Failed to create account');
            }

            if (data.email_sent) {
                toast.success(`Account created (${createRole})! Credentials emailed to ${targetEmployeeForCreate.email}`);
            } else {
                toast.success(data.message || 'Account successfully created!');
            }

            setCreateSuccessData({
                email: targetEmployeeForCreate.email,
                password: createPassword,
                role: createRole,
                name: targetEmployeeForCreate.display_name,
                emailSent: data.email_sent,
            });

            setEmployees(prev =>
                prev.map(e =>
                    e.id === targetEmployeeForCreate.id
                        ? {
                            ...e,
                            has_account: true,
                            user_id: data.user_id || e.user_id,
                            role: createRole,
                            account_status: 'Active',
                            password_hash: createPassword,
                            has_password: true,
                            can_request_items: createCanRequest,
                        }
                        : e
                )
            );
        } catch (error: any) {
            console.error('Create account error:', error);
            toast.error(error.message || 'Failed to create account');
        } finally {
            setIsCreatingAccount(false);
        }
    };

    // Bulk Create Accounts for selected pending employees
    const handleBulkCreateAccounts = async () => {
        if (selectedPending.length === 0) {
            toast.error('Select at least one employee without an account.');
            return;
        }

        const missingRoleEmployees = selectedPending.filter(e => !rowRoles[e.id] && !bulkRole);
        if (missingRoleEmployees.length > 0) {
            toast.error(
                `Assigned Role is required! Select a role in the Bulk Role dropdown or on each selected row (${missingRoleEmployees.length} missing).`
            );
            return;
        }

        setIsBulkProcessing(true);
        try {
            const payload = selectedPending.map(emp => ({
                employeeId: emp.employee_id,
                employeeDbId: emp.id,
                email: emp.email,
                displayName: emp.display_name,
                department: emp.department,
                position: emp.position,
                role: rowRoles[emp.id] || bulkRole,
                canRequestItems: bulkGrantRequestAccess,
            }));

            const res = await fetch('/api/supplyChain/employee-accounts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ employees: payload }),
            });

            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.message || 'Bulk account creation failed');
            }

            toast.success(data.message || `Created ${data.created_count} account(s)!`);
            setSelectedIds(new Set());
            setBulkRole('');
            await fetchEmployees(false);
        } catch (error: any) {
            console.error('Bulk create error:', error);
            toast.error(error.message || 'Failed to bulk create accounts');
        } finally {
            setIsBulkProcessing(false);
        }
    };

    // Toggle Request Portal Access (Single)
    const handleToggleRequestAccess = async (emp: EmployeeAccount) => {
        if (!emp.has_account) {
            toast.error('Create an account for this employee first before granting Request Login access.');
            return;
        }

        const nextVal = !emp.can_request_items;
        setTogglingRequestId(emp.id);
        try {
            const res = await fetch('/api/supplyChain/employee-accounts', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'toggle_request_access',
                    userId: emp.user_id,
                    email: emp.email,
                    canRequestItems: nextVal,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                if (data.missing_column) {
                    setRequestColumnExists(false);
                    setShowSqlNotice(true);
                }
                throw new Error(data.message || 'Failed to update Request Portal access');
            }

            setEmployees(prev =>
                prev.map(e => (e.id === emp.id ? { ...e, can_request_items: nextVal } : e))
            );
            toast.success(
                nextVal
                    ? `${emp.display_name} now has Request Login access!`
                    : `Request Login access revoked for ${emp.display_name}.`
            );
        } catch (error: any) {
            toast.error(error.message || 'Failed to update Request Login access');
        } finally {
            setTogglingRequestId(null);
        }
    };

    // Bulk Toggle Request Portal Access
    const handleBulkToggleRequestAccess = async (grant: boolean) => {
        if (selectedActive.length === 0) {
            toast.error('Select at least one employee with an active account.');
            return;
        }
        setIsBulkProcessing(true);
        try {
            const res = await fetch('/api/supplyChain/employee-accounts', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'toggle_request_access',
                    canRequestItems: grant,
                    targets: selectedActive.map(e => ({ userId: e.user_id, email: e.email })),
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                if (data.missing_column) {
                    setRequestColumnExists(false);
                    setShowSqlNotice(true);
                }
                throw new Error(data.message || 'Bulk update failed');
            }
            toast.success(data.message);
            setSelectedIds(new Set());
            await fetchEmployees(false);
        } catch (error: any) {
            toast.error(error.message || 'Failed to update Request Portal access');
        } finally {
            setIsBulkProcessing(false);
        }
    };

    // Update role for an existing account
    const handleUpdateExistingRole = async (emp: EmployeeAccount, newRole: string) => {
        if (!newRole || newRole === emp.role) return;
        setUpdatingRoleId(emp.id);
        try {
            const res = await fetch('/api/supplyChain/employee-accounts', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'update_role',
                    userId: emp.user_id,
                    email: emp.email,
                    employeeDbId: emp.id,
                    role: newRole,
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to update role');

            setEmployees(prev =>
                prev.map(e => (e.id === emp.id ? { ...e, role: newRole } : e))
            );
            toast.success(`Updated ${emp.display_name}'s role to ${newRole}.`);
        } catch (error: any) {
            toast.error(error.message || 'Failed to update role');
        } finally {
            setUpdatingRoleId(null);
        }
    };

    // Open Remove Account Confirmation Modal (Single or Bulk)
    const handleOpenRemoveModal = (targets: EmployeeAccount[]) => {
        if (targets.length === 0) return;
        setRemoveTargets(targets);
        setRemoveModalOpen(true);
    };

    // Confirm Remove Account(s)
    const handleConfirmRemoveAccounts = async () => {
        if (removeTargets.length === 0) return;
        setIsRemoving(true);
        try {
            const payload =
                removeTargets.length === 1
                    ? {
                        userId: removeTargets[0].user_id,
                        email: removeTargets[0].email,
                        employeeDbId: removeTargets[0].id,
                    }
                    : {
                        accounts: removeTargets.map(e => ({
                            userId: e.user_id,
                            email: e.email,
                            employeeDbId: e.id,
                        })),
                    };

            const res = await fetch('/api/supplyChain/employee-accounts', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to remove account(s)');

            toast.success(data.message || 'Account(s) removed successfully!');
            setRemoveModalOpen(false);
            setRemoveTargets([]);
            setSelectedIds(new Set());
            await fetchEmployees(false);
        } catch (error: any) {
            toast.error(error.message || 'Failed to remove account(s)');
        } finally {
            setIsRemoving(false);
        }
    };

    // Open Change Password Modal
    const handleOpenChangePasswordModal = (emp: EmployeeAccount) => {
        setTargetEmployeeForChange(emp);
        setNewPassword(generateClientPassword());
        setShowNewPassword(true);
        setChangeSuccessData(null);
        setChangePasswordModalOpen(true);
    };

    // Submit Change Password
    const handleConfirmChangePassword = async () => {
        if (!targetEmployeeForChange) return;

        setIsChangingPassword(true);
        try {
            const res = await fetch('/api/supplyChain/employee-accounts', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email: targetEmployeeForChange.email,
                    employeeDbId: targetEmployeeForChange.id,
                    userId: targetEmployeeForChange.user_id,
                    newPassword: newPassword,
                }),
            });

            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.message || 'Failed to change password');
            }

            if (data.email_sent) {
                toast.success(`Password updated and notification emailed to ${targetEmployeeForChange.email}`);
            } else {
                toast.success('Password updated successfully!');
            }
            setChangeSuccessData({
                email: targetEmployeeForChange.email,
                password: newPassword,
                name: targetEmployeeForChange.display_name,
            });

            setEmployees(prev =>
                prev.map(e =>
                    e.id === targetEmployeeForChange.id
                        ? { ...e, password_hash: newPassword, has_password: true }
                        : e
                )
            );
        } catch (error: any) {
            console.error('Change password error:', error);
            toast.error(error.message || 'Failed to update password');
        } finally {
            setIsChangingPassword(false);
        }
    };

    const totalEmployees = employees.length;
    const accountsCreatedCount = employees.filter(e => e.has_account).length;
    const pendingAccountsCount = employees.filter(e => !e.has_account).length;
    const requesterCount = employees.filter(e => e.has_account && e.can_request_items).length;

    const sqlSnippet = `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS can_request_items boolean NOT NULL DEFAULT false;`;

    return (
        <div className="space-y-6 animate-in fade-in duration-300">
            {/* Header info banner - Neumorphic */}
            <div className={`${NEU_CARD} p-5 sm:p-6`}>
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-pink-500 to-rose-600 text-white flex items-center justify-center shadow-[-2px_-2px_6px_rgba(255,255,255,0.8),_3px_3px_8px_rgba(219,39,119,0.4)] shrink-0">
                            <Users className="w-6 h-6" />
                        </div>
                        <div>
                            <h2 className="text-xl font-black text-slate-800 dark:text-slate-100 flex items-center gap-2 flex-wrap">
                                Employee Portal Accounts
                                <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-pink-100 text-pink-700 dark:bg-pink-950/80 dark:text-pink-300 font-bold border border-pink-200 dark:border-pink-800">
                                    All Departments &amp; Positions
                                </span>
                            </h2>
                            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-0.5">
                                Provision accounts individually or in bulk, assign required roles (<strong className="text-pink-600 dark:text-pink-400">Admin, Purchase Officer, Operator</strong>), and manage <strong className="text-emerald-600 dark:text-emerald-400">Request Login</strong> access.
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={() => fetchEmployees(true)}
                        disabled={isRefreshing}
                        className={`${NEU_BTN} px-4 py-2.5 rounded-2xl text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2 shrink-0 cursor-pointer`}
                    >
                        <RefreshCw className={`w-3.5 h-3.5 text-pink-600 ${isRefreshing ? 'animate-spin' : ''}`} />
                        <span>{isRefreshing ? 'Refreshing...' : 'Refresh Directory'}</span>
                    </button>
                </div>

                {/* Quick stats ribbon - Neumorphic inset wells */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 mt-5 pt-5 border-t border-slate-300/60 dark:border-white/10">
                    <div className={`${NEU_INSET} p-3.5 rounded-2xl flex items-center justify-between`}>
                        <div>
                            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">All Employees</p>
                            <p className="text-2xl font-black text-slate-800 dark:text-slate-100 mt-0.5">{totalEmployees}</p>
                        </div>
                        <div className="w-9 h-9 rounded-xl bg-pink-100 text-pink-700 dark:bg-pink-950/60 dark:text-pink-300 flex items-center justify-center">
                            <Building2 className="w-4 h-4" />
                        </div>
                    </div>

                    <div className={`${NEU_INSET} p-3.5 rounded-2xl flex items-center justify-between`}>
                        <div>
                            <p className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">Accounts Active</p>
                            <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-0.5">{accountsCreatedCount}</p>
                        </div>
                        <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 flex items-center justify-center">
                            <ShieldCheck className="w-4 h-4" />
                        </div>
                    </div>

                    <div className={`${NEU_INSET} p-3.5 rounded-2xl flex items-center justify-between`}>
                        <div>
                            <p className="text-[11px] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">Pending Setup</p>
                            <p className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-0.5">{pendingAccountsCount}</p>
                        </div>
                        <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 flex items-center justify-center">
                            <UserPlus className="w-4 h-4" />
                        </div>
                    </div>

                    <div className={`${NEU_INSET} p-3.5 rounded-2xl flex items-center justify-between`}>
                        <div>
                            <p className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">Item Requesters</p>
                            <p className="text-2xl font-black text-indigo-600 dark:text-indigo-400 mt-0.5">{requesterCount}</p>
                        </div>
                        <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 flex items-center justify-center">
                            <ShoppingCart className="w-4 h-4" />
                        </div>
                    </div>
                </div>
            </div>

            {/* Optional SQL Migration Notice if users.can_request_items does not exist yet */}
            {!requestColumnExists && showSqlNotice && (
                <div className={`${NEU_CARD} p-4 border-amber-300/80 dark:border-amber-700/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3`}>
                    <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                            <AlertTriangle className="w-5 h-5" />
                        </div>
                        <div className="space-y-1">
                            <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                                Database Column Needed for Request Login Access (<code className="text-pink-600 dark:text-pink-400">users.can_request_items</code>)
                            </p>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400">
                                Run this in your Supabase SQL Editor so Request Login permissions persist on the <code className="font-mono">users</code> table:
                            </p>
                            <div className="flex items-center gap-2 flex-wrap pt-1">
                                <code className="text-[11px] font-mono px-2.5 py-1 rounded-lg bg-slate-900 text-emerald-300 select-all">
                                    {sqlSnippet}
                                </code>
                                <button
                                    type="button"
                                    onClick={() => handleCopy(sqlSnippet, 'sql-mig')}
                                    className={`${NEU_BTN} px-2.5 py-1 rounded-lg text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer`}
                                >
                                    {copiedField === 'sql-mig' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                                    Copy SQL
                                </button>
                            </div>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => setShowSqlNotice(false)}
                        className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
            )}

            {/* Search, Position Filter & Status Filter Bar - Neumorphic */}
            <div className={`${NEU_CARD} p-4 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3`}>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
                    {/* Search input */}
                    <div className="relative flex-1 max-w-md">
                        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            placeholder="Search name, email, position, dept..."
                            className={`${NEU_INSET} w-full pl-10 pr-9 py-2.5 rounded-2xl text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500/40`}
                        />
                        {searchTerm && (
                            <button
                                type="button"
                                onClick={() => setSearchTerm('')}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        )}
                    </div>

                    {/* Position Filter Dropdown */}
                    <div className="min-w-[230px]">
                        <SearchableDropdown
                            value={positionFilter}
                            onChange={(val) => setPositionFilter(val || 'all')}
                            options={positionDropdownOptions}
                            placeholder={`All Positions (${totalEmployees})`}
                            allOptionLabel={`All Positions (${totalEmployees})`}
                            searchPlaceholder="Search position..."
                            icon="fas fa-briefcase"
                            tone="pink"
                            emptyValue="all"
                            title="Filter by Position"
                            className="w-full"
                        />
                    </div>
                </div>

                {/* Status Filter Pills */}
                <div className={`${NEU_INSET} flex items-center gap-1.5 p-1.5 rounded-2xl shrink-0 overflow-x-auto`}>
                    <button
                        type="button"
                        onClick={() => setStatusFilter('all')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                            statusFilter === 'all'
                                ? 'bg-pink-600 text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                    >
                        All ({totalEmployees})
                    </button>
                    <button
                        type="button"
                        onClick={() => setStatusFilter('created')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                            statusFilter === 'created'
                                ? 'bg-emerald-600 text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                    >
                        Active ({accountsCreatedCount})
                    </button>
                    <button
                        type="button"
                        onClick={() => setStatusFilter('pending')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                            statusFilter === 'pending'
                                ? 'bg-amber-600 text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                    >
                        Pending ({pendingAccountsCount})
                    </button>
                    <button
                        type="button"
                        onClick={() => setStatusFilter('requester')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                            statusFilter === 'requester'
                                ? 'bg-indigo-600 text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                    >
                        Requesters ({requesterCount})
                    </button>
                </div>
            </div>

            {/* Bulk Action Bar (Shown when 1+ employees are checked) */}
            {selectedIds.size > 0 && (
                <div className={`${NEU_CARD} p-4 border-pink-400/50 dark:border-pink-500/40 flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3 animate-in slide-in-from-top-2 duration-200`}>
                    <div className="flex items-center gap-3 flex-wrap">
                        <span className="px-3 py-1.5 rounded-xl bg-pink-600 text-white text-xs font-black shadow-sm">
                            {selectedIds.size} Selected
                        </span>
                        <span className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                            ({selectedPending.length} pending setup, {selectedActive.length} active account{selectedActive.length === 1 ? '' : 's'})
                        </span>
                    </div>

                    <div className="flex items-center gap-2.5 flex-wrap">
                        {selectedPending.length > 0 && (
                            <>
                                <div className="min-w-[215px]">
                                    <SearchableDropdown
                                        value={bulkRole}
                                        onChange={(val) => setBulkRole(val)}
                                        options={roleDropdownOptions}
                                        hideAllOption
                                        placeholder="-- Bulk Role (Required) --"
                                        searchPlaceholder="Search role..."
                                        icon="fas fa-user-shield"
                                        tone="pink"
                                        emptyValue=""
                                        title="Bulk Assigned Role"
                                        className="w-full"
                                    />
                                </div>

                                <label className={`${NEU_BTN} px-3 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2 cursor-pointer select-none`}>
                                    <input
                                        type="checkbox"
                                        checked={bulkGrantRequestAccess}
                                        onChange={(e) => setBulkGrantRequestAccess(e.target.checked)}
                                        className="rounded accent-pink-600"
                                    />
                                    <span>Grant Request Access</span>
                                </label>

                                <AppButton
                                    variant="primary"
                                    size="xs"
                                    icon={UserPlus}
                                    loading={isBulkProcessing}
                                    onClick={handleBulkCreateAccounts}
                                >
                                    Bulk Create ({selectedPending.length})
                                </AppButton>
                            </>
                        )}

                        {selectedActive.length > 0 && (
                            <>
                                <button
                                    type="button"
                                    disabled={isBulkProcessing}
                                    onClick={() => handleBulkToggleRequestAccess(true)}
                                    className={`${NEU_BTN} px-3 py-2 rounded-xl text-xs font-bold text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5 cursor-pointer disabled:opacity-50`}
                                >
                                    <ShoppingCart className="w-3.5 h-3.5" />
                                    Grant Request Access ({selectedActive.length})
                                </button>
                                <button
                                    type="button"
                                    disabled={isBulkProcessing}
                                    onClick={() => handleOpenRemoveModal(selectedActive)}
                                    className={`${NEU_BTN} px-3 py-2 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1.5 cursor-pointer disabled:opacity-50`}
                                >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    Remove Accounts ({selectedActive.length})
                                </button>
                            </>
                        )}

                        <button
                            type="button"
                            onClick={() => setSelectedIds(new Set())}
                            className="px-2.5 py-2 text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                        >
                            Clear
                        </button>
                    </div>
                </div>
            )}

            {/* Table - Neumorphic */}
            <div className={`${NEU_CARD} overflow-hidden`}>
                <div className="overflow-x-auto">
                    <table className="table-pro w-full text-left text-sm border-collapse">
                        <thead className="bg-[#e3e9f3]/90 dark:bg-[#121422]/90 border-b border-slate-300/70 dark:border-white/10 text-slate-600 dark:text-slate-400 uppercase text-[11px] font-extrabold tracking-wider">
                            <tr>
                                <th className="pl-5 pr-2 py-4 w-10">
                                    <button
                                        type="button"
                                        onClick={toggleSelectAllVisible}
                                        title={allVisibleSelected ? 'Deselect all visible' : 'Select all visible'}
                                        className="text-slate-500 hover:text-pink-600 dark:hover:text-pink-400 flex items-center justify-center cursor-pointer"
                                    >
                                        {allVisibleSelected ? (
                                            <CheckSquare className="w-4 h-4 text-pink-600 dark:text-pink-400" />
                                        ) : (
                                            <Square className="w-4 h-4" />
                                        )}
                                    </button>
                                </th>
                                <th className="px-4 py-4">Employee</th>
                                <th className="px-4 py-4">Position &amp; Dept</th>
                                <th className="px-4 py-4">Assigned Role <span className="text-pink-600">*</span></th>
                                <th className="px-4 py-4">Account Status</th>
                                <th className="px-4 py-4">Request Login</th>
                                <th className="px-5 py-4 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/70 dark:divide-white/5">
                            {isLoading ? (
                                <tr>
                                    <td colSpan={7} className="block w-full md:table-cell px-5 py-12 text-center text-slate-500">
                                        <div className="flex flex-col items-center justify-center gap-2">
                                            <RefreshCw className="w-6 h-6 animate-spin text-pink-600" />
                                            <span>Loading all employees...</span>
                                        </div>
                                    </td>
                                </tr>
                            ) : filteredEmployees.length === 0 ? (
                                <tr>
                                    <td colSpan={7} className="block w-full md:table-cell px-5 py-12 text-center text-slate-500">
                                        <div className="flex flex-col items-center justify-center gap-2">
                                            <AlertCircle className="w-8 h-8 text-slate-400" />
                                            <span className="font-semibold text-slate-700 dark:text-slate-300">
                                                No employees found matching your filter.
                                            </span>
                                            <span className="text-xs text-slate-400">
                                                Try clearing the search term or switching the position/status filter.
                                            </span>
                                        </div>
                                    </td>
                                </tr>
                            ) : (
                                paginatedEmployees.map((emp) => {
                                    const initials = (emp.display_name || emp.email || 'U')
                                        .split(' ')
                                        .map(n => n[0])
                                        .slice(0, 2)
                                        .join('')
                                        .toUpperCase();

                                    const isChecked = selectedIds.has(emp.id);
                                    const currentRowRole = rowRoles[emp.id] || '';

                                    return (
                                        <tr
                                            key={emp.id}
                                            className={`transition-colors ${
                                                isChecked
                                                    ? 'bg-pink-500/[0.06] dark:bg-pink-500/10'
                                                    : 'hover:bg-white/40 dark:hover:bg-white/[0.02]'
                                            }`}
                                        >
                                            {/* Checkbox */}
                                            <td className="pl-5 pr-2 py-4">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSelectOne(emp.id)}
                                                    className="text-slate-400 hover:text-pink-600 dark:hover:text-pink-400 flex items-center justify-center cursor-pointer"
                                                >
                                                    {isChecked ? (
                                                        <CheckSquare className="w-4 h-4 text-pink-600 dark:text-pink-400" />
                                                    ) : (
                                                        <Square className="w-4 h-4" />
                                                    )}
                                                </button>
                                            </td>

                                            {/* Employee info */}
                                            <td data-label="Employee" className="px-4 py-4">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-pink-500 to-rose-600 text-white font-bold flex items-center justify-center text-xs shadow-sm shrink-0">
                                                        {initials}
                                                    </div>
                                                    <div>
                                                        <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                                                            <span>{emp.display_name || 'Unnamed Employee'}</span>
                                                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700">
                                                                {emp.employee_id || 'NO-ID'}
                                                            </span>
                                                        </div>
                                                        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                                            <Mail className="w-3 h-3 text-slate-400" />
                                                            <span className="font-mono">{emp.email}</span>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleCopy(emp.email, `email-${emp.id}`)}
                                                                title="Copy email"
                                                                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                                                            >
                                                                {copiedField === `email-${emp.id}` ? (
                                                                    <Check className="w-3 h-3 text-emerald-500" />
                                                                ) : (
                                                                    <Copy className="w-3 h-3" />
                                                                )}
                                                            </button>
                                                        </div>
                                                    </div>
                                                </div>
                                            </td>

                                            {/* Position & Department */}
                                            <td data-label="Position & Dept" className="px-4 py-4">
                                                <div className="space-y-1">
                                                    <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-pink-100/80 text-pink-700 dark:bg-pink-950/60 dark:text-pink-300 border border-pink-200/80 dark:border-pink-900/60">
                                                        <span>{emp.position || 'Staff'}</span>
                                                    </div>
                                                    <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                                        <Building2 className="w-3 h-3 text-slate-400" />
                                                        {emp.department || 'General'}
                                                    </p>
                                                </div>
                                            </td>

                                            {/* Assigned Role (Admin, Purchase Officer, Operator - NO default, required) */}
                                            <td data-label="Assigned Role" className="px-4 py-4">
                                                {!emp.has_account ? (
                                                    <div className="min-w-[185px]">
                                                        <SearchableDropdown
                                                            value={currentRowRole}
                                                            onChange={(val) =>
                                                                setRowRoles(prev => ({ ...prev, [emp.id]: val }))
                                                            }
                                                            options={roleDropdownOptions}
                                                            hideAllOption
                                                            placeholder="-- Select Role * --"
                                                            searchPlaceholder="Search role..."
                                                            icon="fas fa-user-tag"
                                                            tone={currentRowRole ? 'pink' : 'amber'}
                                                            emptyValue=""
                                                            title="Assigned Role"
                                                            className="w-full"
                                                        />
                                                    </div>
                                                ) : (
                                                    <div className="min-w-[185px]">
                                                        <SearchableDropdown
                                                            value={emp.role || ''}
                                                            disabled={updatingRoleId === emp.id}
                                                            onChange={(val) => handleUpdateExistingRole(emp, val)}
                                                            options={roleDropdownOptions}
                                                            hideAllOption
                                                            placeholder="Select Role"
                                                            searchPlaceholder="Search role..."
                                                            icon="fas fa-user-shield"
                                                            tone="pink"
                                                            emptyValue=""
                                                            title="Assigned Role"
                                                            className="w-full"
                                                        />
                                                    </div>
                                                )}
                                            </td>

                                            {/* Account status */}
                                            <td data-label="Account Status" className="px-4 py-4">
                                                {emp.has_account ? (
                                                    <div className="space-y-0.5">
                                                        <StatusBadge tone={getRoleTone(emp.role) === 'neutral' ? 'emerald' : 'emerald'} size="sm" icon={<BadgeCheck className="w-3.5 h-3.5" />}>
                                                            Active
                                                        </StatusBadge>
                                                        {emp.account_created_at && (
                                                            <p className="text-[10px] text-slate-400 dark:text-slate-500">
                                                                {new Date(emp.account_created_at).toLocaleDateString()}
                                                            </p>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <StatusBadge tone="amber" size="sm">
                                                        Pending Setup
                                                    </StatusBadge>
                                                )}
                                            </td>

                                            {/* Request Login Access Toggle */}
                                            <td data-label="Request Login" className="px-4 py-4">
                                                {emp.has_account ? (
                                                    <button
                                                        type="button"
                                                        disabled={togglingRequestId === emp.id}
                                                        onClick={() => handleToggleRequestAccess(emp)}
                                                        className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-50 ${
                                                            emp.can_request_items
                                                                ? 'bg-indigo-600 text-white shadow-[-1px_-1px_4px_rgba(255,255,255,0.4),_2px_2px_6px_rgba(79,70,229,0.35)] hover:bg-indigo-700'
                                                                : `${NEU_BTN} text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400`
                                                        }`}
                                                        title={emp.can_request_items ? 'Click to revoke Request Login access' : 'Click to make this employee an Item Requester'}
                                                    >
                                                        {togglingRequestId === emp.id ? (
                                                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                                        ) : (
                                                            <ShoppingCart className="w-3.5 h-3.5" />
                                                        )}
                                                        <span>{emp.can_request_items ? 'Requester: ON' : 'Make Requester'}</span>
                                                    </button>
                                                ) : (
                                                    <span className="text-[11px] text-slate-400 italic">
                                                        Needs account
                                                    </span>
                                                )}
                                            </td>

                                            {/* Action buttons */}
                                            <td data-label="Actions" className="px-5 py-4 text-right">
                                                <div className="flex items-center justify-end gap-2">
                                                    {!emp.has_account ? (
                                                        <AppButton
                                                            variant="primary"
                                                            size="xs"
                                                            icon={UserPlus}
                                                            onClick={() => handleOpenCreateModal(emp)}
                                                        >
                                                            Create Account
                                                        </AppButton>
                                                    ) : (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenChangePasswordModal(emp)}
                                                                className={`${NEU_BTN} px-2.5 py-1.5 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-pink-600 dark:hover:text-pink-400 flex items-center gap-1.5 cursor-pointer`}
                                                                title="Change Password"
                                                            >
                                                                <KeyRound className="w-3.5 h-3.5" />
                                                                <span>Password</span>
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenRemoveModal([emp])}
                                                                className={`${NEU_BTN} px-2.5 py-1.5 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-1 cursor-pointer`}
                                                                title="Remove Account"
                                                            >
                                                                <Trash2 className="w-3.5 h-3.5" />
                                                                <span>Remove</span>
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                {/* Pagination Footer - Neumorphic */}
                <div className="p-4 border-t border-slate-300/60 dark:border-white/10 bg-[#e3e9f3]/70 dark:bg-[#121422]/80 flex items-center justify-between flex-wrap gap-3">
                    <div className="flex items-center gap-3 flex-wrap">
                        <span className="text-xs text-slate-600 dark:text-slate-400 font-semibold">
                            Showing{' '}
                            <strong className="text-slate-800 dark:text-slate-200">
                                {filteredEmployees.length === 0 ? 0 : (safeCurrentPage - 1) * pageSize + 1}
                            </strong>
                            –
                            <strong className="text-slate-800 dark:text-slate-200">
                                {Math.min(safeCurrentPage * pageSize, filteredEmployees.length)}
                            </strong>{' '}
                            of <strong className="text-slate-800 dark:text-slate-200">{filteredEmployees.length}</strong> employees
                        </span>
                        <div className="flex items-center gap-1.5">
                            <span className="text-[11px] text-slate-500 font-semibold">Rows:</span>
                            <select
                                value={pageSize}
                                onChange={(e) => setPageSize(Number(e.target.value))}
                                className={`${NEU_INSET} px-2 py-1 rounded-lg text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer`}
                            >
                                <option value={10}>10</option>
                                <option value={25}>25</option>
                                <option value={50}>50</option>
                                <option value={100}>100</option>
                            </select>
                        </div>
                    </div>

                    <Pagination
                        currentPage={safeCurrentPage}
                        totalPages={totalPages}
                        onPageChange={setCurrentPage}
                    />
                </div>
            </div>

            {/* CREATE ACCOUNT MODAL - Neumorphic */}
            {createModalOpen && targetEmployeeForCreate && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
                    <div className={`${NEU_CARD} max-w-md w-full overflow-hidden p-6 space-y-5`}>
                        <div className="flex items-center justify-between pb-3 border-b border-slate-300/60 dark:border-white/10">
                            <div className="flex items-center gap-2.5">
                                <div className="w-9 h-9 rounded-xl bg-pink-100 text-pink-700 dark:bg-pink-950/80 dark:text-pink-300 flex items-center justify-center">
                                    <UserPlus className="w-5 h-5" />
                                </div>
                                <div>
                                    <h3 className="font-bold text-slate-800 dark:text-slate-100 text-base">
                                        Create Employee Account
                                    </h3>
                                    <p className="text-xs text-slate-500">Provision portal credentials</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setCreateModalOpen(false)}
                                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-lg cursor-pointer"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        {!createSuccessData ? (
                            <>
                                {/* Employee Target Info */}
                                <div className={`${NEU_INSET} p-4 rounded-2xl space-y-2`}>
                                    <div className="flex justify-between items-center text-xs">
                                        <span className="text-slate-500">Employee Name:</span>
                                        <span className="font-bold text-slate-800 dark:text-slate-200">
                                            {targetEmployeeForCreate.display_name}
                                        </span>
                                    </div>
                                    <div className="flex justify-between items-center text-xs">
                                        <span className="text-slate-500">Email:</span>
                                        <span className="font-mono text-slate-700 dark:text-slate-300">
                                            {targetEmployeeForCreate.email}
                                        </span>
                                    </div>
                                    <div className="flex justify-between items-center text-xs">
                                        <span className="text-slate-500">Position:</span>
                                        <span className="font-semibold text-pink-600 dark:text-pink-400">
                                            {targetEmployeeForCreate.position}
                                        </span>
                                    </div>
                                </div>

                                {/* Required Assigned Role (No Default!) */}
                                <div className="space-y-1.5">
                                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                                        Assigned Role <span className="text-pink-600">*</span>
                                    </label>
                                    <SearchableDropdown
                                        value={createRole}
                                        onChange={(val) => setCreateRole(val)}
                                        options={roleDropdownOptions}
                                        hideAllOption
                                        placeholder="-- Select Assigned Role (Required) --"
                                        searchPlaceholder="Search role..."
                                        icon="fas fa-user-shield"
                                        tone={createRole ? 'pink' : 'amber'}
                                        emptyValue=""
                                        title="Assigned Role"
                                        className="w-full"
                                    />
                                </div>

                                {/* Grant Request Login Access Checkbox */}
                                <label className={`${NEU_INSET} p-3 rounded-xl flex items-center justify-between cursor-pointer`}>
                                    <div className="flex items-center gap-2">
                                        <ShoppingCart className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                                        <div>
                                            <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                                                Grant Request Login Access
                                            </p>
                                            <p className="text-[10px] text-slate-500">
                                                Allows employee to log in and request department items
                                            </p>
                                        </div>
                                    </div>
                                    <input
                                        type="checkbox"
                                        checked={createCanRequest}
                                        onChange={(e) => setCreateCanRequest(e.target.checked)}
                                        className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
                                    />
                                </label>

                                {/* Autogenerated Password Box */}
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                                            <Sparkles className="w-3.5 h-3.5 text-pink-500" />
                                            Autogenerated Password
                                        </label>
                                        <button
                                            type="button"
                                            onClick={() => setCreatePassword(generateClientPassword())}
                                            className="text-[11px] font-semibold text-pink-600 hover:text-pink-700 dark:text-pink-400 flex items-center gap-1 transition-colors cursor-pointer"
                                        >
                                            <RefreshCw className="w-3 h-3" />
                                            Regenerate
                                        </button>
                                    </div>

                                    <div className="relative">
                                        <input
                                            type={showCreatePassword ? 'text' : 'password'}
                                            value={createPassword}
                                            onChange={(e) => setCreatePassword(e.target.value)}
                                            className={`${NEU_INSET} w-full pl-3.5 pr-20 py-2.5 rounded-xl font-mono text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500/30`}
                                        />
                                        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                                            <button
                                                type="button"
                                                onClick={() => setShowCreatePassword(!showCreatePassword)}
                                                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded cursor-pointer"
                                            >
                                                {showCreatePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleCopy(createPassword, 'create-pwd')}
                                                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded cursor-pointer"
                                            >
                                                {copiedField === 'create-pwd' ? (
                                                    <Check className="w-4 h-4 text-emerald-500" />
                                                ) : (
                                                    <Copy className="w-4 h-4" />
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                        <Info className="w-3.5 h-3.5 text-slate-400" />
                                        12 characters with uppercase, lowercase, numbers, and symbols.
                                    </p>
                                </div>

                                <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-300/60 dark:border-white/10">
                                    <AppButton
                                        variant="neutral"
                                        size="sm"
                                        onClick={() => setCreateModalOpen(false)}
                                        disabled={isCreatingAccount}
                                    >
                                        Cancel
                                    </AppButton>
                                    <AppButton
                                        variant="primary"
                                        size="sm"
                                        loading={isCreatingAccount}
                                        disabled={!createRole}
                                        onClick={handleConfirmCreateAccount}
                                    >
                                        Create Account
                                    </AppButton>
                                </div>
                            </>
                        ) : (
                            <div className="space-y-4 py-2">
                                <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-center space-y-1.5">
                                    <div className="w-10 h-10 rounded-full bg-emerald-100 dark:bg-emerald-900 text-emerald-600 dark:text-emerald-300 mx-auto flex items-center justify-center">
                                        <BadgeCheck className="w-6 h-6" />
                                    </div>
                                    <h4 className="font-bold text-emerald-900 dark:text-emerald-200 text-sm">
                                        Account Created Successfully!
                                    </h4>
                                    <p className="text-xs text-emerald-700 dark:text-emerald-400">
                                        Credentials for {createSuccessData.name} are ready.
                                    </p>
                                </div>

                                <div className={`p-3 rounded-xl border flex items-center gap-2.5 text-xs font-medium ${createSuccessData.emailSent ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300' : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'}`}>
                                    <MailCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                    <span>
                                        {createSuccessData.emailSent ? (
                                            <>Credentials have been sent to <strong>{createSuccessData.email}</strong> via email.</>
                                        ) : (
                                            <>Credentials ready. Copy the details below to share with the employee.</>
                                        )}
                                    </span>
                                </div>

                                <div className={`${NEU_INSET} p-4 rounded-2xl space-y-3`}>
                                    <div>
                                        <span className="text-[11px] font-semibold text-slate-500 uppercase">Login Email</span>
                                        <p className="font-mono text-sm text-slate-800 dark:text-slate-200 mt-0.5">
                                            {createSuccessData.email}
                                        </p>
                                    </div>
                                    <div>
                                        <span className="text-[11px] font-semibold text-slate-500 uppercase">Generated Password</span>
                                        <div className="flex items-center justify-between mt-0.5">
                                            <p className="font-mono text-sm font-bold text-pink-600 dark:text-pink-400">
                                                {createSuccessData.password}
                                            </p>
                                            <button
                                                type="button"
                                                onClick={() => handleCopy(createSuccessData.password, 'succ-pwd')}
                                                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded cursor-pointer"
                                            >
                                                {copiedField === 'succ-pwd' ? (
                                                    <Check className="w-4 h-4 text-emerald-500" />
                                                ) : (
                                                    <Copy className="w-4 h-4" />
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                    <div>
                                        <span className="text-[11px] font-semibold text-slate-500 uppercase">Assigned Role</span>
                                        <p className="text-sm font-bold text-purple-600 dark:text-purple-400 mt-0.5">
                                            {createSuccessData.role}
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-center justify-between gap-2.5 pt-2">
                                    <AppButton
                                        variant="neutral"
                                        size="sm"
                                        icon={Copy}
                                        onClick={() => {
                                            const payload = `Airship Portal Credentials:\nEmail: ${createSuccessData.email}\nPassword: ${createSuccessData.password}\nRole: ${createSuccessData.role}`;
                                            handleCopy(payload, 'copy-all');
                                        }}
                                    >
                                        Copy All Details
                                    </AppButton>
                                    <AppButton
                                        variant="primary"
                                        size="sm"
                                        onClick={() => setCreateModalOpen(false)}
                                    >
                                        Done
                                    </AppButton>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* CHANGE PASSWORD MODAL - Neumorphic */}
            {changePasswordModalOpen && targetEmployeeForChange && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
                    <div className={`${NEU_CARD} max-w-md w-full overflow-hidden p-6 space-y-5`}>
                        <div className="flex items-center justify-between pb-3 border-b border-slate-300/60 dark:border-white/10">
                            <div className="flex items-center gap-2.5">
                                <div className="w-9 h-9 rounded-xl bg-purple-100 text-purple-700 dark:bg-purple-950/80 dark:text-purple-300 flex items-center justify-center">
                                    <KeyRound className="w-5 h-5" />
                                </div>
                                <div>
                                    <h3 className="font-bold text-slate-800 dark:text-slate-100 text-base">
                                        Change Employee Password
                                    </h3>
                                    <p className="text-xs text-slate-500">Reset credentials as admin</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setChangePasswordModalOpen(false)}
                                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-lg cursor-pointer"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        {!changeSuccessData ? (
                            <>
                                <div className={`${NEU_INSET} p-4 rounded-2xl space-y-2`}>
                                    <div className="flex justify-between items-center text-xs">
                                        <span className="text-slate-500">Employee:</span>
                                        <span className="font-bold text-slate-800 dark:text-slate-200">
                                            {targetEmployeeForChange.display_name}
                                        </span>
                                    </div>
                                    <div className="flex justify-between items-center text-xs">
                                        <span className="text-slate-500">Email:</span>
                                        <span className="font-mono text-slate-700 dark:text-slate-300">
                                            {targetEmployeeForChange.email}
                                        </span>
                                    </div>
                                    <div className="flex justify-between items-center text-xs">
                                        <span className="text-slate-500">Position:</span>
                                        <span className="font-medium text-pink-600 dark:text-pink-400">
                                            {targetEmployeeForChange.position}
                                        </span>
                                    </div>
                                </div>

                                <div className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                                            <Sparkles className="w-3.5 h-3.5 text-pink-500" />
                                            New Autogenerated Password
                                        </label>
                                        <button
                                            type="button"
                                            onClick={() => setNewPassword(generateClientPassword())}
                                            className="text-[11px] font-semibold text-pink-600 hover:text-pink-700 dark:text-pink-400 flex items-center gap-1 transition-colors cursor-pointer"
                                        >
                                            <RefreshCw className="w-3 h-3" />
                                            Regenerate
                                        </button>
                                    </div>

                                    <div className="relative">
                                        <input
                                            type={showNewPassword ? 'text' : 'password'}
                                            value={newPassword}
                                            onChange={(e) => setNewPassword(e.target.value)}
                                            className={`${NEU_INSET} w-full pl-3.5 pr-20 py-2.5 rounded-xl font-mono text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500/30`}
                                        />
                                        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                                            <button
                                                type="button"
                                                onClick={() => setShowNewPassword(!showNewPassword)}
                                                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded cursor-pointer"
                                            >
                                                {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleCopy(newPassword, 'change-pwd')}
                                                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded cursor-pointer"
                                            >
                                                {copiedField === 'change-pwd' ? (
                                                    <Check className="w-4 h-4 text-emerald-500" />
                                                ) : (
                                                    <Copy className="w-4 h-4" />
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                        <Info className="w-3.5 h-3.5 text-slate-400" />
                                        Must be at least 8 characters with uppercase, lowercase, and numbers.
                                    </p>
                                </div>

                                <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-300/60 dark:border-white/10">
                                    <AppButton
                                        variant="neutral"
                                        size="sm"
                                        onClick={() => setChangePasswordModalOpen(false)}
                                        disabled={isChangingPassword}
                                    >
                                        Cancel
                                    </AppButton>
                                    <AppButton
                                        variant="primary"
                                        size="sm"
                                        loading={isChangingPassword}
                                        onClick={handleConfirmChangePassword}
                                    >
                                        Update Password
                                    </AppButton>
                                </div>
                            </>
                        ) : (
                            <div className="space-y-4 py-2">
                                <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-center space-y-1.5">
                                    <div className="w-10 h-10 rounded-full bg-emerald-100 dark:bg-emerald-900 text-emerald-600 dark:text-emerald-300 mx-auto flex items-center justify-center">
                                        <BadgeCheck className="w-6 h-6" />
                                    </div>
                                    <h4 className="font-bold text-emerald-900 dark:text-emerald-200 text-sm">
                                        Password Updated Successfully!
                                    </h4>
                                    <p className="text-xs text-emerald-700 dark:text-emerald-400">
                                        The employee can now log in using the newly updated password.
                                    </p>
                                </div>

                                <div className={`${NEU_INSET} p-4 rounded-2xl space-y-3`}>
                                    <div>
                                        <span className="text-[11px] font-semibold text-slate-500 uppercase">Employee</span>
                                        <p className="text-sm font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                                            {changeSuccessData.name} ({changeSuccessData.email})
                                        </p>
                                    </div>
                                    <div>
                                        <span className="text-[11px] font-semibold text-slate-500 uppercase">New Password</span>
                                        <div className="flex items-center justify-between mt-0.5">
                                            <p className="font-mono text-sm font-bold text-pink-600 dark:text-pink-400">
                                                {changeSuccessData.password}
                                            </p>
                                            <button
                                                type="button"
                                                onClick={() => handleCopy(changeSuccessData.password, 'succ-chg-pwd')}
                                                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded cursor-pointer"
                                            >
                                                {copiedField === 'succ-chg-pwd' ? (
                                                    <Check className="w-4 h-4 text-emerald-500" />
                                                ) : (
                                                    <Copy className="w-4 h-4" />
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-center justify-between gap-2.5 pt-2">
                                    <AppButton
                                        variant="neutral"
                                        size="sm"
                                        icon={Copy}
                                        onClick={() => {
                                            handleCopy(changeSuccessData.password, 'copy-new-pwd');
                                        }}
                                    >
                                        Copy New Password
                                    </AppButton>
                                    <AppButton
                                        variant="primary"
                                        size="sm"
                                        onClick={() => setChangePasswordModalOpen(false)}
                                    >
                                        Done
                                    </AppButton>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* REMOVE ACCOUNT CONFIRMATION MODAL - Neumorphic */}
            {removeModalOpen && removeTargets.length > 0 && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
                    <div className={`${NEU_CARD} max-w-md w-full overflow-hidden p-6 space-y-5`}>
                        <div className="flex items-center justify-between pb-3 border-b border-slate-300/60 dark:border-white/10">
                            <div className="flex items-center gap-2.5">
                                <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 dark:bg-rose-950/80 dark:text-rose-300 flex items-center justify-center">
                                    <Trash2 className="w-5 h-5" />
                                </div>
                                <div>
                                    <h3 className="font-bold text-slate-800 dark:text-slate-100 text-base">
                                        Remove Portal Account{removeTargets.length > 1 ? 's' : ''}
                                    </h3>
                                    <p className="text-xs text-slate-500">Revoke login access &amp; credentials</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setRemoveModalOpen(false)}
                                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-lg cursor-pointer"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div className={`${NEU_INSET} p-4 rounded-2xl space-y-2 max-h-48 overflow-y-auto`}>
                            <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                                This will delete the portal login account(s) for the following employee(s). Their employee record will remain in the directory as <strong>Pending Setup</strong>:
                            </p>
                            <ul className="space-y-1.5 pt-1">
                                {removeTargets.map(t => (
                                    <li key={t.id} className="text-xs flex items-center justify-between gap-2 bg-white/60 dark:bg-white/5 px-3 py-1.5 rounded-xl">
                                        <span className="font-bold text-slate-800 dark:text-slate-100 truncate">{t.display_name}</span>
                                        <span className="font-mono text-[11px] text-slate-500 truncate">{t.email}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>

                        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-300/60 dark:border-white/10">
                            <AppButton
                                variant="neutral"
                                size="sm"
                                onClick={() => setRemoveModalOpen(false)}
                                disabled={isRemoving}
                            >
                                Cancel
                            </AppButton>
                            <button
                                type="button"
                                disabled={isRemoving}
                                onClick={handleConfirmRemoveAccounts}
                                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                                {isRemoving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                                <span>{isRemoving ? 'Removing...' : `Confirm Remove (${removeTargets.length})`}</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
