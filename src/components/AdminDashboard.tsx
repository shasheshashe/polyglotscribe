import React, { useEffect, useState, useMemo } from 'react';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, createUserWithEmailAndPassword, signOut } from 'firebase/auth';
import {
  auth,
  listUsersWithFallback,
  createUserDocWithFallback,
  updateUserDocWithFallback,
  deleteUserDocWithFallback,
} from '../lib/firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import { 
  Users, 
  UserPlus, 
  Activity, 
  Clock, 
  Filter, 
  Trash2, 
  ShieldAlert, 
  ShieldCheck, 
  ShieldOff,
  UserCheck, 
  UserX, 
  Edit3, 
  Search, 
  RefreshCw, 
  Download, 
  X, 
  AlertTriangle,
  User as UserIcon,
  CheckCircle2,
  AlertCircle,
  Key,
  Eye,
  EyeOff,
  Copy,
  Check,
  Sparkles
} from 'lucide-react';
import { 
  AreaChart, 
  Area, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer 
} from 'recharts';
import { format, startOfDay, subDays, isAfter } from 'date-fns';

export interface UserData {
  id: string;
  email: string;
  username?: string;
  fullName?: string;
  role: 'admin' | 'subadmin' | 'user';
  status?: 'active' | 'suspended' | 'pending';
  createdAt: any;
}

interface AdminDashboardProps {
  currentUser?: any;
  currentUserRole?: string | null;
  onUserCountUpdate?: (count: number) => void;
}

function parseDate(val: any): Date | null {
  if (!val) return null;
  if (typeof val.toDate === 'function') {
    try {
      return val.toDate();
    } catch {
      return null;
    }
  }
  if (val instanceof Date) {
    return isNaN(val.getTime()) ? null : val;
  }
  if (typeof val === 'string' || typeof val === 'number') {
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export default function AdminDashboard({ currentUser, currentUserRole, onUserCountUpdate }: AdminDashboardProps) {
  const isSubAdmin = currentUserRole === 'subadmin';

  const [users, setUsers] = useState<UserData[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'admin' | 'subadmin' | 'user'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [dateFilter, setDateFilter] = useState<'all' | '7days' | '24hours'>('all');
  
  // Feedback Notification
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  // Modals & Action States
  const [deleteTarget, setDeleteTarget] = useState<UserData | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [roleChangeTarget, setRoleChangeTarget] = useState<{ user: UserData; nextRole: 'admin' | 'subadmin' | 'user' } | null>(null);
  const [isChangingRole, setIsChangingRole] = useState(false);

  const [editingUser, setEditingUser] = useState<UserData | null>(null);
  const [editFormData, setEditFormData] = useState<{ fullName: string; role: 'admin' | 'subadmin' | 'user'; status: 'active' | 'suspended' }>({
    fullName: '',
    role: 'user',
    status: 'active'
  });
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const [showAddModal, setShowAddModal] = useState(false);
  const [newUserData, setNewUserData] = useState<{ 
    username: string; 
    email: string; 
    fullName: string; 
    role: 'admin' | 'subadmin' | 'user'; 
    status: 'active' | 'suspended';
    password: string;
  }>({
    username: '',
    email: '',
    fullName: '',
    role: 'subadmin',
    status: 'active',
    password: ''
  });
  const [showNewUserPassword, setShowNewUserPassword] = useState(false);
  const [isAddingUser, setIsAddingUser] = useState(false);
  const [createdCredentialsModal, setCreatedCredentialsModal] = useState<{
    username: string;
    email: string;
    password: string;
    role: string;
    fullName: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyToClipboard = async (text: string, keyId: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(keyId);
      setTimeout(() => setCopiedKey(null), 2500);
      showToast('Copied to clipboard!', 'info');
    } catch {
      showToast('Could not copy to clipboard', 'error');
    }
  };

  const generateRandomPassword = () => {
    const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%&*';
    let result = '';
    for (let i = 0; i < 12; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setNewUserData((prev) => ({ ...prev, password: result }));
    setShowNewUserPassword(true);
    showToast('Secure random password generated!', 'info');
  };

  // Active user identity check to prevent accidental self-lockout
  const activeAdminUid = currentUser?.uid || auth.currentUser?.uid;
  const activeAdminEmail = currentUser?.email || auth.currentUser?.email;

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'info') => {
    setFeedback({ type, message });
    setTimeout(() => {
      setFeedback((prev) => (prev?.message === message ? null : prev));
    }, 5000);
  };

  const fetchUsers = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setLoading(true);

    try {
      const rawUsers = await listUsersWithFallback(currentUser || auth.currentUser);
      const fetched: UserData[] = rawUsers.map((data) => {
        const roleVal = data.role === 'admin' ? 'admin' : data.role === 'subadmin' ? 'subadmin' : 'user';
        return {
          id: data.id,
          email: data.email || 'No email',
          username: data.username || '',
          fullName: data.fullName || '',
          role: roleVal,
          status: data.status || 'active',
          createdAt: data.createdAt,
        };
      });

      // Sort in memory by createdAt descending
      fetched.sort((a, b) => {
        const timeA = parseDate(a.createdAt)?.getTime() || 0;
        const timeB = parseDate(b.createdAt)?.getTime() || 0;
        return timeB - timeA;
      });

      setUsers(fetched);
      onUserCountUpdate?.(fetched.length);
      if (isManual) {
        showToast(`User database refreshed: ${fetched.length} users active`, 'success');
      }
    } catch (error: any) {
      console.warn("User records fetch status notice:", error?.message || error);
      showToast('Operating in cached/offline mode: displaying available records.', 'info');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  // Filter calculations
  const filteredUsers = useMemo(() => {
    const now = new Date();
    const sevenDaysAgo = subDays(now, 7);
    const oneDayAgo = subDays(now, 1);

    return users.filter((u) => {
      // Search match
      const queryLower = searchQuery.toLowerCase().trim();
      if (queryLower) {
        const matchEmail = u.email.toLowerCase().includes(queryLower);
        const matchName = (u.fullName || '').toLowerCase().includes(queryLower);
        const matchId = u.id.toLowerCase().includes(queryLower);
        if (!matchEmail && !matchName && !matchId) return false;
      }

      // Role filter
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;

      // Status filter
      if (statusFilter !== 'all') {
        const userStatus = u.status || 'active';
        if (userStatus !== statusFilter) return false;
      }

      // Date filter
      if (dateFilter !== 'all') {
        const d = parseDate(u.createdAt);
        if (!d) return false;
        if (dateFilter === '7days' && !isAfter(d, sevenDaysAgo)) return false;
        if (dateFilter === '24hours' && !isAfter(d, oneDayAgo)) return false;
      }

      return true;
    });
  }, [users, searchQuery, roleFilter, statusFilter, dateFilter]);

  // Chart calculation (Accessible to General Admin and Sub-Admin)
  const chartData = useMemo(() => {
    const signupCounts: Record<string, number> = {};
    const sortedChronological = [...users].reverse();

    sortedChronological.forEach((u) => {
      const d = parseDate(u.createdAt);
      if (d) {
        const dayKey = format(startOfDay(d), 'MMM dd');
        signupCounts[dayKey] = (signupCounts[dayKey] || 0) + 1;
      }
    });

    return Object.keys(signupCounts).map((date) => ({
      date,
      signups: signupCounts[date],
    }));
  }, [users]);

  // Statistics KPIs
  const totalCount = users.length;
  const adminCount = users.filter((u) => u.role === 'admin').length;
  const subAdminCount = users.filter((u) => u.role === 'subadmin').length;
  const activeCount = users.filter((u) => (u.status || 'active') === 'active').length;
  const suspendedCount = users.filter((u) => u.status === 'suspended').length;
  const new24hCount = users.filter((u) => {
    const d = parseDate(u.createdAt);
    return d && isAfter(d, subDays(new Date(), 1));
  }).length;
  const new7dCount = users.filter((u) => {
    const d = parseDate(u.createdAt);
    return d && isAfter(d, subDays(new Date(), 7));
  }).length;

  // USER ACTION HANDLERS

  // 1. Role Change Handler (General Admin only)
  const handleConfirmRoleChange = async () => {
    if (!roleChangeTarget) return;
    if (isSubAdmin) {
      showToast('Sub-admins are not permitted to change user roles.', 'error');
      setRoleChangeTarget(null);
      return;
    }

    const { user, nextRole } = roleChangeTarget;

    if (user.id === activeAdminUid || user.email === activeAdminEmail) {
      showToast('Security guard: You cannot modify your own administrative role.', 'error');
      setRoleChangeTarget(null);
      return;
    }

    setIsChangingRole(true);
    try {
      await updateUserDocWithFallback(user.id, { role: nextRole }, currentUser || auth.currentUser);
      
      // Update local state immediately
      setUsers((prev) => 
        prev.map((u) => (u.id === user.id ? { ...u, role: nextRole } : u))
      );
      const roleName = nextRole === 'admin' ? 'an Administrator' : nextRole === 'subadmin' ? 'a Sub-Admin (Moderator)' : 'a Standard User';
      showToast(`User ${user.email} is now ${roleName}.`, 'success');
    } catch (err: any) {
      console.error('Role update failed:', err);
      showToast(`Failed to update role: ${err.message || 'Permission denied'}`, 'error');
    } finally {
      setIsChangingRole(false);
      setRoleChangeTarget(null);
    }
  };

  // 2. Status Toggle Handler (Suspend / Activate)
  const handleToggleStatus = async (user: UserData) => {
    if (user.id === activeAdminUid || user.email === activeAdminEmail) {
      showToast('Security guard: You cannot suspend your own account.', 'error');
      return;
    }

    // Subadmin restriction: Can ONLY suspend standard users
    if (isSubAdmin && user.role !== 'user') {
      showToast('Sub-admins can only suspend standard user accounts.', 'error');
      return;
    }

    const currentStatus = user.status || 'active';
    const nextStatus = currentStatus === 'active' ? 'suspended' : 'active';

    try {
      await updateUserDocWithFallback(user.id, { status: nextStatus }, currentUser || auth.currentUser);

      setUsers((prev) => 
        prev.map((u) => (u.id === user.id ? { ...u, status: nextStatus } : u))
      );
      showToast(
        `Account for ${user.email} has been ${nextStatus === 'suspended' ? 'suspended' : 'reactivated'}.`,
        'success'
      );
    } catch (err: any) {
      console.error('Status toggle failed:', err);
      showToast(`Failed to update status: ${err.message || 'Network error'}`, 'error');
    }
  };

  // 3. User Deletion Handler
  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;

    if (deleteTarget.id === activeAdminUid || deleteTarget.email === activeAdminEmail) {
      showToast('Security guard: You cannot delete your own account.', 'error');
      setDeleteTarget(null);
      return;
    }

    // Subadmin restriction: Can ONLY delete standard users
    if (isSubAdmin && deleteTarget.role !== 'user') {
      showToast('Sub-admins can only delete standard user accounts.', 'error');
      setDeleteTarget(null);
      return;
    }

    setIsDeleting(true);
    try {
      await deleteUserDocWithFallback(deleteTarget.id, currentUser || auth.currentUser);

      setUsers((prev) => {
        const nextList = prev.filter((u) => u.id !== deleteTarget.id);
        onUserCountUpdate?.(nextList.length);
        return nextList;
      });
      showToast(`User ${deleteTarget.email} record deleted permanently.`, 'success');
    } catch (err: any) {
      console.error('User deletion failed:', err);
      showToast(`Failed to delete user: ${err.message || 'Permission denied'}`, 'error');
    } finally {
      setIsDeleting(false);
      setDeleteTarget(null);
    }
  };

  // 4. Edit User Handler (General Admin only)
  const handleOpenEdit = (user: UserData) => {
    if (isSubAdmin) return;
    setEditingUser(user);
    setEditFormData({
      fullName: user.fullName || '',
      role: user.role,
      status: user.status || 'active'
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser || isSubAdmin) return;

    if ((editingUser.id === activeAdminUid || editingUser.email === activeAdminEmail) && editFormData.role !== 'admin') {
      showToast('Security guard: You cannot remove your own admin privileges.', 'error');
      return;
    }

    setIsSavingEdit(true);
    try {
      await updateUserDocWithFallback(
        editingUser.id,
        {
          fullName: editFormData.fullName.trim(),
          role: editFormData.role,
          status: editFormData.status,
        },
        currentUser || auth.currentUser
      );

      setUsers((prev) => 
        prev.map((u) => 
          u.id === editingUser.id 
            ? { ...u, fullName: editFormData.fullName.trim(), role: editFormData.role, status: editFormData.status }
            : u
        )
      );

      showToast(`User details for ${editingUser.email} updated successfully.`, 'success');
      setEditingUser(null);
    } catch (err: any) {
      console.error('User update failed:', err);
      showToast(`Failed to update user: ${err.message || 'Error occurred'}`, 'error');
    } finally {
      setIsSavingEdit(false);
    }
  };

  // 5. Add / Provision User Handler (General Admin only)
  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubAdmin) {
      showToast('Sub-admins are not permitted to provision user accounts.', 'error');
      return;
    }

    const trimmedUsername = newUserData.username.trim().toLowerCase().replace(/\s+/g, '_');
    if (!trimmedUsername) {
      showToast('Please provide a username for this account.', 'error');
      return;
    }
    if (trimmedUsername.length < 3) {
      showToast('Username must be at least 3 characters long.', 'error');
      return;
    }
    if (!/^[a-z0-9_.-]+$/.test(trimmedUsername)) {
      showToast('Username can only contain letters, numbers, underscores, dots, or hyphens.', 'error');
      return;
    }

    if (!newUserData.password || newUserData.password.length < 6) {
      showToast('Password must be at least 6 characters long.', 'error');
      return;
    }

    // Determine target login email
    let targetEmail = newUserData.email.trim().toLowerCase();
    if (!targetEmail || !targetEmail.includes('@')) {
      targetEmail = `${trimmedUsername}@scribe.app`;
    }

    setIsAddingUser(true);
    const tempAppName = `provision-user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    let tempApp: any = null;

    try {
      // 1. Create user in Firebase Auth without logging out current active General Admin
      tempApp = initializeApp(firebaseConfig, tempAppName);
      const tempAuth = getAuth(tempApp);
      
      const cred = await createUserWithEmailAndPassword(tempAuth, targetEmail, newUserData.password);
      const newUid = cred.user.uid;
      
      await signOut(tempAuth);

      // 2. Write User profile in Firestore using the active General Admin authenticated session
      const userPayload = {
        email: targetEmail,
        username: trimmedUsername,
        fullName: newUserData.fullName.trim() || trimmedUsername,
        role: newUserData.role,
        status: newUserData.status,
      };

      await createUserDocWithFallback(newUid, userPayload, currentUser || auth.currentUser);

      // 3. Update local state
      const createdUser: UserData = {
        id: newUid,
        email: userPayload.email,
        username: userPayload.username,
        fullName: userPayload.fullName,
        role: userPayload.role,
        status: userPayload.status,
        createdAt: new Date()
      };

      setUsers((prev) => {
        const nextList = [createdUser, ...prev];
        onUserCountUpdate?.(nextList.length);
        return nextList;
      });

      // 4. Open credentials confirmation modal
      setCreatedCredentialsModal({
        username: trimmedUsername,
        email: targetEmail,
        password: newUserData.password,
        role: newUserData.role,
        fullName: userPayload.fullName
      });

      showToast(`Account for @${trimmedUsername} (${newUserData.role}) provisioned successfully!`, 'success');
      setShowAddModal(false);
      setNewUserData({
        username: '',
        email: '',
        fullName: '',
        role: 'subadmin',
        status: 'active',
        password: ''
      });
      setShowNewUserPassword(false);
    } catch (err: any) {
      console.error('Account provisioning failed:', err);
      let errMsg = err.message || 'Failed to create user account';
      if (err.code === 'auth/email-already-in-use') {
        errMsg = `An account with email/username "${targetEmail}" already exists. Please choose a different username.`;
      } else if (err.code === 'auth/weak-password') {
        errMsg = 'The chosen password is too weak. Please use at least 6 characters.';
      }
      showToast(errMsg, 'error');
    } finally {
      if (tempApp) {
        try {
          await deleteApp(tempApp);
        } catch {
          // ignore cleanup errors
        }
      }
      setIsAddingUser(false);
    }
  };

  // 6. CSV Export Handler (General Admin only)
  const handleExportCSV = () => {
    if (isSubAdmin) return;
    if (filteredUsers.length === 0) {
      showToast('No user records available to export.', 'info');
      return;
    }

    const headers = ['User ID', 'Email', 'Full Name', 'Role', 'Status', 'Joined Date'];
    const rows = filteredUsers.map((u) => {
      const d = parseDate(u.createdAt);
      const formattedDate = d ? format(d, 'yyyy-MM-dd HH:mm:ss') : 'Unknown';
      return [
        `"${u.id}"`,
        `"${u.email}"`,
        `"${u.fullName || ''}"`,
        `"${u.role}"`,
        `"${u.status || 'active'}"`,
        `"${formattedDate}"`
      ];
    });

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `multilingual_scribe_users_${format(new Date(), 'yyyyMMdd_HHmm')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast(`Exported ${filteredUsers.length} user records to CSV`, 'success');
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-slate-400 gap-4">
        <Activity className="w-10 h-10 text-indigo-500 animate-spin" />
        <p className="text-sm font-semibold tracking-wide">Connecting to Firestore Database...</p>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-8 animate-in fade-in duration-300">
      
      {/* Toast Feedback Notification Banner */}
      {feedback && (
        <div 
          className={`p-4 rounded-xl text-sm flex items-center justify-between shadow-xl transition-all border ${
            feedback.type === 'success' 
              ? 'bg-emerald-950/90 border-emerald-700/60 text-emerald-200' 
              : feedback.type === 'error'
              ? 'bg-rose-950/90 border-rose-700/60 text-rose-200'
              : 'bg-indigo-950/90 border-indigo-700/60 text-indigo-200'
          }`}
        >
          <div className="flex items-center gap-3">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            ) : feedback.type === 'error' ? (
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
            ) : (
              <Activity className="w-5 h-5 text-indigo-400 shrink-0" />
            )}
            <span className="font-medium">{feedback.message}</span>
          </div>
          <button 
            onClick={() => setFeedback(null)}
            className="p-1 hover:bg-white/10 rounded-lg text-slate-400 hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header with Action Bar & Official Logo */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-slate-900 border border-slate-800 p-6 rounded-2xl shadow-lg">
        <div className="flex items-center gap-4">
          <div
            className="w-14 h-14 bg-white rounded-2xl p-1 shadow-md border border-slate-700/60 flex items-center justify-center shrink-0 select-none"
            title="Salale University Official Emblem"
            aria-label="Salale University Official Emblem"
          >
            <img 
              src="/logo-emblem.png" 
              alt="Salale University Logo" 
              className="w-full h-full object-contain rounded-xl"
              onError={(e) => {
                e.currentTarget.src = '/logo.jpg';
              }}
            />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-2xl font-black text-white tracking-tight">
                {isSubAdmin ? 'Sub-Admin User Management' : 'Admin User Control Center'}
              </h2>
              <span className={`px-2 py-0.5 text-[10px] font-bold rounded-full border uppercase tracking-wider ${
                isSubAdmin 
                  ? 'bg-purple-500/20 text-purple-300 border-purple-500/30' 
                  : 'bg-rose-500/20 text-rose-300 border-rose-500/30'
              }`}>
                {isSubAdmin ? 'Sub-Admin (Moderator)' : 'General Admin (Full RBAC)'}
              </span>
            </div>
            <p className="text-slate-400 text-xs sm:text-sm mt-0.5">
              {isSubAdmin 
                ? 'Salale University User Directory • View user counts, registration analytics, and suspend or delete regular user accounts.'
                : 'Salale University System Management • Promote/demote roles, suspend accounts, and manage users.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => fetchUsers(true)}
            disabled={refreshing}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-all flex items-center gap-2 disabled:opacity-50 cursor-pointer"
            title="Reload user list from database"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-indigo-400 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Syncing...' : 'Sync Data'}</span>
          </button>

          {!isSubAdmin && (
            <>
              <button
                onClick={handleExportCSV}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-all flex items-center gap-2 cursor-pointer"
                title="Download CSV report"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                <span>Export CSV</span>
              </button>

              <button
                onClick={() => {
                  setNewUserData({
                    username: '',
                    email: '',
                    fullName: '',
                    role: 'subadmin',
                    status: 'active',
                    password: ''
                  });
                  setShowAddModal(true);
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white shadow-md shadow-purple-600/30 transition-all flex items-center gap-2 cursor-pointer"
                title="Create a dedicated Sub-Admin account with username and password"
              >
                <ShieldCheck className="w-4 h-4 text-purple-200" />
                <span>+ Add Sub-Admin</span>
              </button>

              <button
                onClick={() => {
                  setNewUserData({
                    username: '',
                    email: '',
                    fullName: '',
                    role: 'user',
                    status: 'active',
                    password: ''
                  });
                  setShowAddModal(true);
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/30 transition-all flex items-center gap-2 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>+ Add User</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Sub-Admin Dedicated Prominent User Count Card */}
      {isSubAdmin && (
        <div className="bg-gradient-to-r from-purple-950/70 via-slate-900 to-indigo-950/70 border border-purple-500/30 rounded-2xl p-6 shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className="p-3.5 bg-purple-500/20 text-purple-300 rounded-2xl border border-purple-500/30 shrink-0">
              <Users className="w-8 h-8" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-black uppercase tracking-wider text-purple-300">Live User Statistics</span>
                <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Synced
                </span>
              </div>
              <h3 className="text-3xl font-black text-white mt-1">
                {totalCount} <span className="text-lg font-bold text-slate-300">Total Users</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {activeCount} active user accounts • {suspendedCount} suspended • Sub-Admin permissions: Suspend and delete standard user accounts.
              </p>
            </div>
          </div>
          
          <div className="flex items-center gap-3 w-full md:w-auto">
            <div className="bg-slate-950/80 border border-slate-800 px-4 py-2.5 rounded-xl text-center flex-1 md:flex-initial">
              <div className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Active</div>
              <div className="text-lg font-black text-emerald-400">{activeCount}</div>
            </div>
            <div className="bg-slate-950/80 border border-slate-800 px-4 py-2.5 rounded-xl text-center flex-1 md:flex-initial">
              <div className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Suspended</div>
              <div className="text-lg font-black text-amber-400">{suspendedCount}</div>
            </div>
          </div>
        </div>
      )}

      {/* KPI Stats Cards */}
      {isSubAdmin ? (
        /* Scoped KPI cards for Subadmin: user counts and registration velocity */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm flex items-center gap-4">
            <div className="p-3.5 bg-indigo-500/10 text-indigo-400 rounded-xl">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <p className="text-slate-400 text-xs font-semibold uppercase tracking-wider">Number of Users</p>
              <p className="text-2xl font-black text-white mt-0.5">{totalCount}</p>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm flex items-center gap-4">
            <div className="p-3.5 bg-emerald-500/10 text-emerald-400 rounded-xl">
              <UserCheck className="w-6 h-6" />
            </div>
            <div>
              <p className="text-slate-400 text-xs font-semibold uppercase tracking-wider">Active Users</p>
              <p className="text-2xl font-black text-white mt-0.5">{activeCount}</p>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm flex items-center gap-4">
            <div className="p-3.5 bg-amber-500/10 text-amber-400 rounded-xl">
              <Clock className="w-6 h-6" />
            </div>
            <div>
              <p className="text-slate-400 text-xs font-semibold uppercase tracking-wider">Suspended Users</p>
              <p className="text-2xl font-black text-white mt-0.5">{suspendedCount}</p>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm flex items-center gap-4">
            <div className="p-3.5 bg-purple-500/10 text-purple-400 rounded-xl">
              <Activity className="w-6 h-6" />
            </div>
            <div>
              <p className="text-slate-400 text-xs font-semibold uppercase tracking-wider">New (Last 24h)</p>
              <p className="text-2xl font-black text-white mt-0.5">{new24hCount}</p>
            </div>
          </div>
        </div>
      ) : (
        /* Full KPI cards for General Admin */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm flex items-center gap-4">
            <div className="p-3.5 bg-indigo-500/10 text-indigo-400 rounded-xl">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <p className="text-slate-400 text-xs font-semibold uppercase tracking-wider">Total Registered</p>
              <p className="text-2xl font-black text-white mt-0.5">{totalCount}</p>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm flex items-center gap-4">
            <div className="p-3.5 bg-rose-500/10 text-rose-400 rounded-xl">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <p className="text-slate-400 text-xs font-semibold uppercase tracking-wider">Admins / Subadmins</p>
              <p className="text-2xl font-black text-white mt-0.5">{adminCount} <span className="text-sm font-medium text-slate-400">+ {subAdminCount} sub</span></p>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm flex items-center gap-4">
            <div className="p-3.5 bg-emerald-500/10 text-emerald-400 rounded-xl">
              <UserCheck className="w-6 h-6" />
            </div>
            <div>
              <p className="text-slate-400 text-xs font-semibold uppercase tracking-wider">Active Accounts</p>
              <p className="text-2xl font-black text-white mt-0.5">{activeCount}</p>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm flex items-center gap-4">
            <div className="p-3.5 bg-amber-500/10 text-amber-400 rounded-xl">
              <Clock className="w-6 h-6" />
            </div>
            <div>
              <p className="text-slate-400 text-xs font-semibold uppercase tracking-wider">New (Last 24h)</p>
              <p className="text-2xl font-black text-white mt-0.5">{new24hCount}</p>
            </div>
          </div>
        </div>
      )}

      {/* Registration Analytics Chart & Trends (Accessible to both General Admin and Sub-Admin) */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-md">
        <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold text-white">Registration Analytics</h3>
              <span className={`px-2 py-0.5 text-[10px] font-bold rounded-full border ${
                isSubAdmin 
                  ? 'bg-purple-500/20 text-purple-300 border-purple-500/30' 
                  : 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30'
              }`}>
                Live Analytics
              </span>
            </div>
            <p className="text-slate-400 text-xs mt-0.5">Growth curve of user registrations across time and recent signup trends.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-800 text-indigo-400 border border-slate-700">
              {users.length} accounts indexed
            </span>
            <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              +{new7dCount} in last 7d
            </span>
          </div>
        </div>
        
        {chartData.length > 0 ? (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorSignupsAdmin" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={isSubAdmin ? "#a855f7" : "#6366f1"} stopOpacity={0.45}/>
                    <stop offset="95%" stopColor={isSubAdmin ? "#a855f7" : "#6366f1"} stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" vertical={false} />
                <XAxis 
                  dataKey="date" 
                  stroke="#94a3b8" 
                  fontSize={11}
                  tickLine={false} 
                />
                <YAxis 
                  stroke="#94a3b8" 
                  fontSize={11}
                  tickLine={false} 
                  allowDecimals={false}
                />
                <Tooltip 
                  contentStyle={{ 
                    backgroundColor: '#0f172a', 
                    borderColor: '#334155', 
                    borderRadius: '0.75rem',
                    color: '#f8fafc',
                    fontSize: '12px'
                  }} 
                />
                <Area 
                  type="monotone" 
                  dataKey="signups" 
                  stroke={isSubAdmin ? "#a855f7" : "#6366f1"} 
                  strokeWidth={2.5}
                  fillOpacity={1} 
                  fill="url(#colorSignupsAdmin)" 
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="h-36 flex items-center justify-center text-slate-500 text-xs">
            No registration history available yet.
          </div>
        )}
      </div>

      {/* User Directory & Table Section */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-md space-y-5">
        
        {/* Table Filters & Search Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              placeholder="Search by email, name or ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <Filter className="w-3.5 h-3.5 text-indigo-400" />
              <span>Filter:</span>
            </div>

            {/* Role Filter */}
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as any)}
              className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="all">All Roles</option>
              <option value="admin">Administrators</option>
              <option value="subadmin">Sub-Admins</option>
              <option value="user">Standard Users</option>
            </select>

            {/* Status Filter */}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active Only</option>
              <option value="suspended">Suspended Only</option>
            </select>

            {/* Date Quick Filter */}
            <select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value as any)}
              className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="all">All Time</option>
              <option value="7days">Joined &lt; 7 Days</option>
              <option value="24hours">Joined &lt; 24 Hours</option>
            </select>

            {(searchQuery || roleFilter !== 'all' || statusFilter !== 'all' || dateFilter !== 'all') && (
              <button
                onClick={() => {
                  setSearchQuery('');
                  setRoleFilter('all');
                  setStatusFilter('all');
                  setDateFilter('all');
                }}
                className="px-2.5 py-1.5 rounded-xl text-xs text-indigo-400 hover:text-white bg-indigo-500/10 hover:bg-indigo-500/20 transition-colors cursor-pointer"
              >
                Reset Filters
              </button>
            )}
          </div>
        </div>

        {/* User Table */}
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="bg-slate-950 text-slate-400 uppercase tracking-wider text-[11px] font-semibold">
              <tr>
                <th className="px-4 py-3.5">User</th>
                <th className="px-4 py-3.5 hidden md:table-cell">User ID</th>
                <th className="px-4 py-3.5">Role</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5 hidden lg:table-cell">Joined</th>
                <th className="px-4 py-3.5 text-right font-bold text-slate-300">
                  {isSubAdmin ? 'Moderator Actions' : 'Admin Actions'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 bg-slate-900/60">
              {filteredUsers.map((user) => {
                const isCurrentUser = user.id === activeAdminUid || user.email === activeAdminEmail;
                const createdDate = parseDate(user.createdAt);
                const userStatus = user.status || 'active';
                const isProtectedFromSubAdmin = isSubAdmin && (user.role === 'admin' || user.role === 'subadmin');

                return (
                  <tr key={user.id} className="hover:bg-slate-800/40 transition-colors">
                    {/* User Profile */}
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300 font-bold text-xs uppercase shrink-0">
                          {user.fullName ? user.fullName[0] : user.email[0]}
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-200 flex items-center gap-1.5 truncate">
                            <span>{user.fullName || 'No Name Provided'}</span>
                            {isCurrentUser && (
                              <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                                You
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-400 truncate flex items-center gap-1.5 flex-wrap">
                            <span>{user.email}</span>
                            {user.username && (
                              <span className="text-[10px] text-purple-300 font-mono bg-purple-500/15 px-1.5 py-0.2 rounded border border-purple-500/30">
                                @{user.username}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* UID */}
                    <td className="px-4 py-3.5 hidden md:table-cell">
                      <span className="text-slate-400 font-mono text-xs bg-slate-950 px-2 py-1 rounded border border-slate-800 truncate block max-w-[140px]" title={user.id}>
                        {user.id}
                      </span>
                    </td>

                    {/* Role Badge */}
                    <td className="px-4 py-3.5">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold ${
                        user.role === 'admin' 
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30' 
                          : user.role === 'subadmin'
                          ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                          : 'bg-slate-800 text-slate-300 border border-slate-700'
                      }`}>
                        {user.role === 'admin' ? (
                          <>
                            <ShieldAlert className="w-3 h-3 text-rose-400" />
                            Admin
                          </>
                        ) : user.role === 'subadmin' ? (
                          <>
                            <ShieldCheck className="w-3 h-3 text-purple-400" />
                            Sub-Admin
                          </>
                        ) : (
                          <>
                            <UserIcon className="w-3 h-3 text-slate-400" />
                            User
                          </>
                        )}
                      </span>
                    </td>

                    {/* Status Badge */}
                    <td className="px-4 py-3.5">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold ${
                        userStatus === 'active'
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                          : userStatus === 'suspended'
                          ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                          : 'bg-slate-800 text-slate-400 border border-slate-700'
                      }`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${userStatus === 'active' ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                        {userStatus === 'active' ? 'Active' : 'Suspended'}
                      </span>
                    </td>

                    {/* Joined Date */}
                    <td className="px-4 py-3.5 text-slate-400 text-xs hidden lg:table-cell">
                      {createdDate ? format(createdDate, 'MMM dd, yyyy h:mm a') : 'Recently'}
                    </td>

                    {/* Action Buttons */}
                    <td className="px-4 py-3.5 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        
                        {/* Change Role Button (General Admin Only - hidden from subadmin) */}
                        {!isSubAdmin && (
                          <button
                            onClick={() => {
                              // Cycle next role: user -> subadmin -> admin -> user
                              const nextRole = user.role === 'user' ? 'subadmin' : user.role === 'subadmin' ? 'admin' : 'user';
                              setRoleChangeTarget({ user, nextRole });
                            }}
                            disabled={isCurrentUser}
                            className={`p-1.5 rounded-lg border transition-all ${
                              isCurrentUser
                                ? 'opacity-30 cursor-not-allowed bg-slate-800 border-slate-700 text-slate-500'
                                : user.role === 'admin'
                                ? 'bg-rose-500/10 hover:bg-rose-500 hover:text-white text-rose-400 border-rose-500/20'
                                : user.role === 'subadmin'
                                ? 'bg-purple-500/10 hover:bg-purple-500 hover:text-white text-purple-400 border-purple-500/20'
                                : 'bg-indigo-500/10 hover:bg-indigo-600 hover:text-white text-indigo-400 border-indigo-500/20'
                            }`}
                            title={
                              isCurrentUser 
                                ? 'Cannot alter own role' 
                                : `Change Role (${user.role})`
                            }
                          >
                            <ShieldCheck className="w-4 h-4" />
                          </button>
                        )}

                        {/* Suspend / Activate Account Button */}
                        <button
                          onClick={() => handleToggleStatus(user)}
                          disabled={isCurrentUser || isProtectedFromSubAdmin}
                          className={`p-1.5 rounded-lg border transition-all ${
                            isCurrentUser || isProtectedFromSubAdmin
                              ? 'opacity-30 cursor-not-allowed bg-slate-800 border-slate-700 text-slate-500'
                              : userStatus === 'suspended'
                              ? 'bg-emerald-500/10 hover:bg-emerald-500 hover:text-white text-emerald-400 border-emerald-500/20'
                              : 'bg-slate-800 hover:bg-amber-500 hover:text-slate-950 text-slate-400 hover:border-amber-500 border-slate-700'
                          }`}
                          title={
                            isCurrentUser
                              ? 'Cannot suspend own account'
                              : isProtectedFromSubAdmin
                              ? 'Sub-admins cannot suspend administrators or other sub-admins'
                              : userStatus === 'suspended'
                              ? 'Re-activate account'
                              : 'Suspend account'
                          }
                        >
                          {userStatus === 'suspended' ? (
                            <UserCheck className="w-4 h-4" />
                          ) : (
                            <UserX className="w-4 h-4" />
                          )}
                        </button>

                        {/* Edit User Details Button (General Admin Only - hidden from subadmin) */}
                        {!isSubAdmin && (
                          <button
                            onClick={() => handleOpenEdit(user)}
                            className="p-1.5 bg-slate-800 hover:bg-indigo-600 hover:text-white text-slate-300 border border-slate-700 rounded-lg transition-colors cursor-pointer"
                            title="Edit user profile"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        )}

                        {/* Delete User Button (General Admin can delete any non-self user; Sub-admin can only delete standard users) */}
                        <button
                          onClick={() => setDeleteTarget(user)}
                          disabled={isCurrentUser || isProtectedFromSubAdmin}
                          className={`p-1.5 rounded-lg border transition-colors ${
                            isCurrentUser || isProtectedFromSubAdmin
                              ? 'opacity-30 cursor-not-allowed bg-slate-800 border-slate-700 text-slate-500'
                              : 'bg-rose-500/10 hover:bg-rose-600 hover:text-white text-rose-400 border-rose-500/20 cursor-pointer'
                          }`}
                          title={
                            isCurrentUser 
                              ? 'Cannot delete your own account' 
                              : isProtectedFromSubAdmin
                              ? 'Sub-admins cannot delete administrators or other sub-admins'
                              : 'Delete user record'
                          }
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>

                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredUsers.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Users className="w-8 h-8 text-slate-600" />
                      <p className="text-sm font-semibold text-slate-400">No matching user accounts found</p>
                      <p className="text-xs text-slate-500">Try adjusting your search criteria or filter options.</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL 1: Role Change Confirmation Dialog (General Admin only) */}
      {roleChangeTarget && !isSubAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-start gap-4">
              <div className={`p-3 rounded-xl ${
                roleChangeTarget.nextRole === 'admin' 
                  ? 'bg-rose-500/20 text-rose-400' 
                  : roleChangeTarget.nextRole === 'subadmin'
                  ? 'bg-purple-500/20 text-purple-400'
                  : 'bg-slate-800 text-slate-400'
              }`}>
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h4 className="text-lg font-bold text-white">
                  Change Account Role
                </h4>
                <p className="text-slate-400 text-xs">
                  Select the target role for <span className="text-slate-200 font-semibold">{roleChangeTarget.user.email}</span>:
                </p>
              </div>
            </div>

            {/* Role Options */}
            <div className="space-y-2">
              <label 
                className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                  roleChangeTarget.nextRole === 'admin' 
                    ? 'bg-rose-500/10 border-rose-500/40 text-rose-200' 
                    : 'bg-slate-950/80 border-slate-800 text-slate-400 hover:border-slate-700'
                }`}
                onClick={() => setRoleChangeTarget({ ...roleChangeTarget, nextRole: 'admin' })}
              >
                <div>
                  <div className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
                    General Administrator
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">Full administrative control, metrics, CSV export, and role management.</div>
                </div>
                <input 
                  type="radio" 
                  name="roleRadio" 
                  checked={roleChangeTarget.nextRole === 'admin'} 
                  onChange={() => {}} 
                  className="accent-rose-500"
                />
              </label>

              <label 
                className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                  roleChangeTarget.nextRole === 'subadmin' 
                    ? 'bg-purple-500/10 border-purple-500/40 text-purple-200' 
                    : 'bg-slate-950/80 border-slate-800 text-slate-400 hover:border-slate-700'
                }`}
                onClick={() => setRoleChangeTarget({ ...roleChangeTarget, nextRole: 'subadmin' })}
              >
                <div>
                  <div className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-purple-400" />
                    Sub-Administrator (Moderator)
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">Can see user count, suspend and delete regular users only. No back-end, code, or chat access.</div>
                </div>
                <input 
                  type="radio" 
                  name="roleRadio" 
                  checked={roleChangeTarget.nextRole === 'subadmin'} 
                  onChange={() => {}} 
                  className="accent-purple-500"
                />
              </label>

              <label 
                className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                  roleChangeTarget.nextRole === 'user' 
                    ? 'bg-indigo-500/10 border-indigo-500/40 text-indigo-200' 
                    : 'bg-slate-950/80 border-slate-800 text-slate-400 hover:border-slate-700'
                }`}
                onClick={() => setRoleChangeTarget({ ...roleChangeTarget, nextRole: 'user' })}
              >
                <div>
                  <div className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                    <UserIcon className="w-3.5 h-3.5 text-slate-400" />
                    Standard User
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">Speech dictation and translation features only.</div>
                </div>
                <input 
                  type="radio" 
                  name="roleRadio" 
                  checked={roleChangeTarget.nextRole === 'user'} 
                  onChange={() => {}} 
                  className="accent-indigo-500"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setRoleChangeTarget(null)}
                disabled={isChangingRole}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmRoleChange}
                disabled={isChangingRole}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 shadow-indigo-600/30 shadow-lg transition-all cursor-pointer"
              >
                {isChangingRole && <Activity className="w-3.5 h-3.5 animate-spin" />}
                <span>Save New Role</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Delete User Confirmation Dialog */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-start gap-4">
              <div className="p-3 bg-rose-500/20 text-rose-400 rounded-xl">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h4 className="text-lg font-bold text-white">Delete User Profile?</h4>
                <p className="text-slate-400 text-xs">
                  This will permanently remove the Firestore user record for <span className="text-rose-300 font-bold">{deleteTarget.email}</span>. This action cannot be undone.
                </p>
              </div>
            </div>

            <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 text-xs space-y-1">
              <div className="text-slate-400 font-medium">Account Details:</div>
              <div className="text-slate-200 font-semibold">{deleteTarget.fullName || 'No name'} • {deleteTarget.email}</div>
              <div className="text-slate-500 font-mono text-[11px]">Role: <span className="uppercase font-bold text-slate-400">{deleteTarget.role}</span> • ID: {deleteTarget.id}</div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-600/30 flex items-center gap-2 transition-all cursor-pointer"
              >
                {isDeleting && <Activity className="w-3.5 h-3.5 animate-spin" />}
                <span>Permanently Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: Edit User Details (General Admin only) */}
      {editingUser && !isSubAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <Edit3 className="w-5 h-5 text-indigo-400" />
                <h4 className="text-lg font-bold text-white">Edit User Record</h4>
              </div>
              <button
                onClick={() => setEditingUser(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Email Address</label>
                <input
                  type="email"
                  value={editingUser.email}
                  disabled
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-slate-400 cursor-not-allowed"
                />
                <span className="text-[10px] text-slate-500 mt-1 block">Primary login email cannot be edited directly.</span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Full Name / Display Name</label>
                <input
                  type="text"
                  value={editFormData.fullName}
                  onChange={(e) => setEditFormData({ ...editFormData, fullName: e.target.value })}
                  placeholder="Enter full name"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Role</label>
                  <select
                    value={editFormData.role}
                    onChange={(e) => setEditFormData({ ...editFormData, role: e.target.value as any })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
                  >
                    <option value="user">Standard User</option>
                    <option value="subadmin">Sub-Admin (Moderator)</option>
                    <option value="admin">Administrator</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Status</label>
                  <select
                    value={editFormData.status}
                    onChange={(e) => setEditFormData({ ...editFormData, status: e.target.value as any })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
                  >
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  disabled={isSavingEdit}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30 flex items-center gap-2 transition-all cursor-pointer"
                >
                  {isSavingEdit && <Activity className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Changes</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: Add New User / Sub-Admin (General Admin only) */}
      {showAddModal && !isSubAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full p-6 space-y-5 shadow-2xl animate-in zoom-in-95 duration-200 my-8">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                {newUserData.role === 'subadmin' ? (
                  <div className="p-2 rounded-xl bg-purple-500/20 text-purple-400 border border-purple-500/30">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                ) : (
                  <div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-400 border border-indigo-500/30">
                    <UserPlus className="w-5 h-5" />
                  </div>
                )}
                <div>
                  <h4 className="text-base font-bold text-white">
                    {newUserData.role === 'subadmin' ? 'Create Sub-Admin Account' : 'Provision User Account'}
                  </h4>
                  <p className="text-xs text-slate-400">
                    Assign login credentials (username & password)
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Sub-Admin Scope Explanatory Card */}
            {newUserData.role === 'subadmin' && (
              <div className="bg-purple-950/40 border border-purple-800/50 rounded-xl p-3.5 text-xs space-y-1.5 text-purple-200">
                <div className="flex items-center gap-2 font-bold text-purple-300">
                  <ShieldCheck className="w-4 h-4 text-purple-400 shrink-0" />
                  <span>Sub-Admin Scope & Boundary</span>
                </div>
                <p className="text-[11px] text-purple-300/80 leading-relaxed">
                  Sub-Admins can see total user counts and manage standard users (suspend / delete). They cannot access the backend of the app, source code, chat/dictation areas, or general admin settings.
                </p>
              </div>
            )}

            <form onSubmit={handleCreateUser} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Assigned Role *</label>
                  <select
                    value={newUserData.role}
                    onChange={(e) => setNewUserData({ ...newUserData, role: e.target.value as any })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
                  >
                    <option value="subadmin">Sub-Admin (Moderator)</option>
                    <option value="user">Standard User</option>
                    <option value="admin">Administrator</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Status</label>
                  <select
                    value={newUserData.status}
                    onChange={(e) => setNewUserData({ ...newUserData, status: e.target.value as any })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
                  >
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
              </div>

              {/* Username Input */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-300">
                    Username * <span className="text-slate-500 font-normal">(for login)</span>
                  </label>
                  <span className="text-[10px] text-slate-500">Min 3 characters, letters & numbers</span>
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500 font-mono text-xs">
                    @
                  </div>
                  <input
                    type="text"
                    required
                    value={newUserData.username}
                    onChange={(e) => {
                      const val = e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, '');
                      setNewUserData((prev) => ({
                        ...prev,
                        username: val,
                        email: prev.email && !prev.email.endsWith('@scribe.app') ? prev.email : (val ? `${val}@scribe.app` : '')
                      }));
                    }}
                    placeholder={newUserData.role === 'subadmin' ? 'e.g. subadmin_om' : 'e.g. john_doe'}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-8 pr-3.5 py-2 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-mono"
                  />
                </div>
              </div>

              {/* Full Name */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Full Name / Display Name</label>
                <input
                  type="text"
                  value={newUserData.fullName}
                  onChange={(e) => setNewUserData({ ...newUserData, fullName: e.target.value })}
                  placeholder="e.g. Oromo Language Moderator"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              {/* System Login Email */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-300">
                    System Login Email <span className="text-slate-500 font-normal">(auto-generated or custom)</span>
                  </label>
                </div>
                <input
                  type="email"
                  required
                  value={newUserData.email}
                  onChange={(e) => setNewUserData({ ...newUserData, email: e.target.value })}
                  placeholder={newUserData.username ? `${newUserData.username}@scribe.app` : 'e.g. subadmin@scribe.app'}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-mono text-[11px]"
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  User can sign in using either their username <span className="text-indigo-400 font-mono">@{newUserData.username || 'username'}</span> or this email.
                </p>
              </div>

              {/* Password Input with Generator & Toggle */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-300">
                    Password * <span className="text-slate-500 font-normal">(Min 6 characters)</span>
                  </label>
                  <button
                    type="button"
                    onClick={generateRandomPassword}
                    className="text-[10px] text-indigo-400 hover:text-indigo-300 flex items-center gap-1 font-semibold cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    Generate Strong Password
                  </button>
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500">
                    <Key className="w-3.5 h-3.5" />
                  </div>
                  <input
                    type={showNewUserPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={newUserData.password}
                    onChange={(e) => setNewUserData({ ...newUserData, password: e.target.value })}
                    placeholder="••••••••••••"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-10 py-2 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewUserPassword(!showNewUserPassword)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
                    title={showNewUserPassword ? 'Hide password' : 'Show password'}
                  >
                    {showNewUserPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  disabled={isAddingUser}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isAddingUser}
                  className={`px-4 py-2 rounded-xl text-xs font-bold text-white shadow-lg flex items-center gap-2 transition-all cursor-pointer ${
                    newUserData.role === 'subadmin'
                      ? 'bg-purple-600 hover:bg-purple-500 shadow-purple-600/30'
                      : 'bg-indigo-600 hover:bg-indigo-500 shadow-indigo-600/30'
                  }`}
                >
                  {isAddingUser && <Activity className="w-3.5 h-3.5 animate-spin" />}
                  <span>{newUserData.role === 'subadmin' ? 'Create Sub-Admin' : 'Create User'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 5: Created Credentials Confirmation Modal */}
      {createdCredentialsModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h4 className="text-base font-bold text-white">Account Created Successfully!</h4>
                <p className="text-xs text-slate-400">
                  {createdCredentialsModal.role === 'subadmin' 
                    ? 'Sub-Admin account is ready for login' 
                    : 'User account is ready'}
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Copy and share these login credentials with the user. They can log in immediately from the login screen.
            </p>

            {/* Credentials Card */}
            <div className="bg-slate-950 rounded-xl border border-slate-800 p-4 space-y-3 font-mono text-xs">
              <div className="flex items-center justify-between pb-2 border-b border-slate-800/80">
                <span className="text-slate-400 text-[11px] font-sans">Role</span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                  createdCredentialsModal.role === 'subadmin'
                    ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                    : 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                }`}>
                  {createdCredentialsModal.role === 'subadmin' ? 'Sub-Admin (Moderator)' : createdCredentialsModal.role}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[10px] text-slate-500 font-sans">Username</div>
                  <div className="text-slate-200 font-bold">@{createdCredentialsModal.username}</div>
                </div>
                <button
                  onClick={() => copyToClipboard(createdCredentialsModal.username, 'cred-username')}
                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] flex items-center gap-1 transition-colors cursor-pointer"
                >
                  {copiedKey === 'cred-username' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedKey === 'cred-username' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[10px] text-slate-500 font-sans">Login Email</div>
                  <div className="text-slate-200 truncate max-w-[200px]">{createdCredentialsModal.email}</div>
                </div>
                <button
                  onClick={() => copyToClipboard(createdCredentialsModal.email, 'cred-email')}
                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] flex items-center gap-1 transition-colors cursor-pointer"
                >
                  {copiedKey === 'cred-email' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedKey === 'cred-email' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              <div className="flex items-center justify-between pt-1">
                <div>
                  <div className="text-[10px] text-slate-500 font-sans">Password</div>
                  <div className="text-emerald-400 font-bold tracking-wide">{createdCredentialsModal.password}</div>
                </div>
                <button
                  onClick={() => copyToClipboard(createdCredentialsModal.password, 'cred-password')}
                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] flex items-center gap-1 transition-colors cursor-pointer"
                >
                  {copiedKey === 'cred-password' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedKey === 'cred-password' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-2">
              <button
                onClick={() => {
                  const summaryText = `Multilingual Scribe Credentials\nRole: ${createdCredentialsModal.role === 'subadmin' ? 'Sub-Admin (Moderator)' : createdCredentialsModal.role}\nUsername: ${createdCredentialsModal.username}\nLogin Email: ${createdCredentialsModal.email}\nPassword: ${createdCredentialsModal.password}\nLogin URL: ${window.location.origin}`;
                  copyToClipboard(summaryText, 'cred-all');
                }}
                className="w-full py-2.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/30 flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                {copiedKey === 'cred-all' ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
                <span>{copiedKey === 'cred-all' ? 'All Credentials Copied!' : 'Copy All Login Credentials'}</span>
              </button>

              <button
                onClick={() => setCreatedCredentialsModal(null)}
                className="w-full py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer"
              >
                Done & Close
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
