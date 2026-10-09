import React, { useEffect, useState, useMemo } from 'react';
import { 
  collection, 
  getDocs, 
  query, 
  orderBy, 
  doc, 
  updateDoc, 
  deleteDoc, 
  setDoc,
  serverTimestamp 
} from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { 
  Users, 
  UserPlus, 
  Activity, 
  CalendarDays, 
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
  Check, 
  AlertTriangle,
  Lock,
  Mail,
  User as UserIcon,
  CheckCircle2,
  AlertCircle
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
  fullName?: string;
  role: 'admin' | 'user';
  status?: 'active' | 'suspended' | 'pending';
  createdAt: any;
}

interface AdminDashboardProps {
  currentUser?: any;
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

export default function AdminDashboard({ currentUser }: AdminDashboardProps) {
  const [users, setUsers] = useState<UserData[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'admin' | 'user'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [dateFilter, setDateFilter] = useState<'all' | '7days' | '24hours'>('all');
  
  // Feedback Notification
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  // Modals & Action States
  const [deleteTarget, setDeleteTarget] = useState<UserData | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [roleChangeTarget, setRoleChangeTarget] = useState<{ user: UserData; nextRole: 'admin' | 'user' } | null>(null);
  const [isChangingRole, setIsChangingRole] = useState(false);

  const [editingUser, setEditingUser] = useState<UserData | null>(null);
  const [editFormData, setEditFormData] = useState<{ fullName: string; role: 'admin' | 'user'; status: 'active' | 'suspended' }>({
    fullName: '',
    role: 'user',
    status: 'active'
  });
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const [showAddModal, setShowAddModal] = useState(false);
  const [newUserData, setNewUserData] = useState<{ email: string; fullName: string; role: 'admin' | 'user'; status: 'active' | 'suspended' }>({
    email: '',
    fullName: '',
    role: 'user',
    status: 'active'
  });
  const [isAddingUser, setIsAddingUser] = useState(false);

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
      const q = query(collection(db, 'users'), orderBy('createdAt', 'desc'));
      const querySnapshot = await getDocs(q);
      
      const fetched: UserData[] = [];
      querySnapshot.forEach((d) => {
        const data = d.data();
        fetched.push({
          id: d.id,
          email: data.email || 'No email',
          fullName: data.fullName || '',
          role: data.role === 'admin' ? 'admin' : 'user',
          status: data.status || 'active',
          createdAt: data.createdAt,
        });
      });

      setUsers(fetched);
      if (isManual) {
        showToast('User database refreshed successfully', 'success');
      }
    } catch (error: any) {
      console.warn("Admin fetch status notice:", error?.message || error);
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

  // Chart calculation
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
  const activeCount = users.filter((u) => (u.status || 'active') === 'active').length;
  const suspendedCount = users.filter((u) => u.status === 'suspended').length;
  const new24hCount = users.filter((u) => {
    const d = parseDate(u.createdAt);
    return d && isAfter(d, subDays(new Date(), 1));
  }).length;

  // USER ACTION HANDLERS

  // 1. Role Change Handler
  const handleConfirmRoleChange = async () => {
    if (!roleChangeTarget) return;
    const { user, nextRole } = roleChangeTarget;

    if (user.id === activeAdminUid || user.email === activeAdminEmail) {
      showToast('Security guard: You cannot modify your own administrative role.', 'error');
      setRoleChangeTarget(null);
      return;
    }

    setIsChangingRole(true);
    try {
      const userRef = doc(db, 'users', user.id);
      await updateDoc(userRef, { role: nextRole });
      
      // Update local state immediately
      setUsers((prev) => 
        prev.map((u) => (u.id === user.id ? { ...u, role: nextRole } : u))
      );
      showToast(`User ${user.email} is now ${nextRole === 'admin' ? 'an Administrator' : 'a Standard User'}.`, 'success');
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
      showToast('Security guard: You cannot suspend your own administrative account.', 'error');
      return;
    }

    const currentStatus = user.status || 'active';
    const nextStatus = currentStatus === 'active' ? 'suspended' : 'active';

    try {
      const userRef = doc(db, 'users', user.id);
      await updateDoc(userRef, { status: nextStatus });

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
      showToast('Security guard: You cannot delete your own administrative account.', 'error');
      setDeleteTarget(null);
      return;
    }

    setIsDeleting(true);
    try {
      const userRef = doc(db, 'users', deleteTarget.id);
      await deleteDoc(userRef);

      setUsers((prev) => prev.filter((u) => u.id !== deleteTarget.id));
      showToast(`User ${deleteTarget.email} record deleted permanently.`, 'success');
    } catch (err: any) {
      console.error('User deletion failed:', err);
      showToast(`Failed to delete user: ${err.message || 'Permission denied'}`, 'error');
    } finally {
      setIsDeleting(false);
      setDeleteTarget(null);
    }
  };

  // 4. Edit User Handler
  const handleOpenEdit = (user: UserData) => {
    setEditingUser(user);
    setEditFormData({
      fullName: user.fullName || '',
      role: user.role,
      status: user.status || 'active'
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;

    if ((editingUser.id === activeAdminUid || editingUser.email === activeAdminEmail) && editFormData.role !== 'admin') {
      showToast('Security guard: You cannot remove your own admin privileges.', 'error');
      return;
    }

    setIsSavingEdit(true);
    try {
      const userRef = doc(db, 'users', editingUser.id);
      await updateDoc(userRef, {
        fullName: editFormData.fullName.trim(),
        role: editFormData.role,
        status: editFormData.status
      });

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

  // 5. Add / Provision User Handler
  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserData.email.trim()) {
      showToast('Please provide a valid email address.', 'error');
      return;
    }

    setIsAddingUser(true);
    try {
      // Use clean generated doc ID in Firestore
      const newDocRef = doc(collection(db, 'users'));
      const payload = {
        email: newUserData.email.trim().toLowerCase(),
        fullName: newUserData.fullName.trim() || 'New User',
        role: newUserData.role,
        status: newUserData.status,
        createdAt: serverTimestamp()
      };

      await setDoc(newDocRef, payload);

      const createdUser: UserData = {
        id: newDocRef.id,
        email: payload.email,
        fullName: payload.fullName,
        role: payload.role,
        status: payload.status,
        createdAt: new Date()
      };

      setUsers((prev) => [createdUser, ...prev]);
      showToast(`User ${payload.email} provisioned successfully in Firestore!`, 'success');
      setShowAddModal(false);
      setNewUserData({ email: '', fullName: '', role: 'user', status: 'active' });
    } catch (err: any) {
      console.error('User creation failed:', err);
      showToast(`Failed to provision user: ${err.message || 'Check firestore permissions'}`, 'error');
    } finally {
      setIsAddingUser(false);
    }
  };

  // 6. CSV Export Handler
  const handleExportCSV = () => {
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

      {/* Admin Header with Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-slate-900 border border-slate-800 p-6 rounded-2xl shadow-lg">
        <div className="flex items-center gap-3.5">
          <div className="p-3 bg-indigo-600/20 text-indigo-400 rounded-xl border border-indigo-500/30">
            <Activity className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-2xl font-black text-white tracking-tight">Admin User Control Center</h2>
              <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30 uppercase tracking-wider">
                Full RBAC Access
              </span>
            </div>
            <p className="text-slate-400 text-xs sm:text-sm mt-0.5">
              Control, promote, manage roles, suspend accounts, and view user records.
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

          <button
            onClick={handleExportCSV}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-all flex items-center gap-2 cursor-pointer"
            title="Download CSV report"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span>Export CSV</span>
          </button>

          <button
            onClick={() => setShowAddModal(true)}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/30 transition-all flex items-center gap-2 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add User</span>
          </button>
        </div>
      </div>

      {/* KPI Stats Cards */}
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
            <p className="text-slate-400 text-xs font-semibold uppercase tracking-wider">Admins / Managers</p>
            <p className="text-2xl font-black text-white mt-0.5">{adminCount}</p>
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

      {/* Sign-ups Over Time Chart */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-md">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-white">Registration Analytics</h3>
            <p className="text-slate-400 text-xs mt-0.5">Growth curve of user registrations across time.</p>
          </div>
          <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-800 text-indigo-400 border border-slate-700">
            {users.length} accounts indexed
          </span>
        </div>
        
        {chartData.length > 0 ? (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorSignupsAdmin" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#6366f1" stopOpacity={0.45}/>
                    <stop offset="95%" stopColor="#6366f1" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" vertical={false} />
                <XAxis 
                  dataKey="date" 
                  stroke="#94a3b8" 
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  dy={8}
                />
                <YAxis 
                  stroke="#94a3b8" 
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                />
                <Tooltip 
                  contentStyle={{ 
                    backgroundColor: '#0f172a', 
                    borderColor: '#1e293b', 
                    borderRadius: '0.75rem', 
                    color: '#f8fafc',
                    boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.5)'
                  }}
                  itemStyle={{ color: '#818cf8', fontWeight: 600, fontSize: '12px' }}
                  labelStyle={{ color: '#94a3b8', marginBottom: '2px', fontSize: '11px' }}
                />
                <Area 
                  type="monotone" 
                  dataKey="signups" 
                  name="New Users" 
                  stroke="#818cf8" 
                  strokeWidth={2.5}
                  fillOpacity={1} 
                  fill="url(#colorSignupsAdmin)" 
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="h-44 w-full flex items-center justify-center border border-dashed border-slate-800 rounded-xl text-slate-500 text-xs">
            No registration history recorded yet.
          </div>
        )}
      </div>

      {/* User Management & Filtering Table Container */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-md space-y-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <span>User Directory & Permission Controls</span>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 font-normal">
                {filteredUsers.length} of {users.length} users
              </span>
            </h3>
            <p className="text-slate-400 text-xs mt-0.5">
              Manage accounts, promote to Admin, suspend or delete users with real-time Firestore synchronization.
            </p>
          </div>

          {/* Quick Filters */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Search Input */}
            <div className="relative min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search name, email, ID..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
              {searchQuery && (
                <button 
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* Role Filter */}
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as any)}
              className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="all">All Roles</option>
              <option value="admin">Admins Only</option>
              <option value="user">Regular Users</option>
            </select>

            {/* Status Filter */}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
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
                className="px-2.5 py-1.5 rounded-xl text-xs text-indigo-400 hover:text-white bg-indigo-500/10 hover:bg-indigo-500/20 transition-colors"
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
                <th className="px-4 py-3.5 text-right font-bold text-slate-300">Admin Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 bg-slate-900/60">
              {filteredUsers.map((user) => {
                const isCurrentUser = user.id === activeAdminUid || user.email === activeAdminEmail;
                const createdDate = parseDate(user.createdAt);
                const userStatus = user.status || 'active';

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
                          <div className="text-xs text-slate-400 truncate">{user.email}</div>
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
                          : 'bg-slate-800 text-slate-300 border border-slate-700'
                      }`}>
                        {user.role === 'admin' ? (
                          <>
                            <ShieldAlert className="w-3 h-3 text-rose-400" />
                            Admin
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
                        
                        {/* Promote / Demote Role Button */}
                        <button
                          onClick={() => {
                            const nextRole = user.role === 'admin' ? 'user' : 'admin';
                            setRoleChangeTarget({ user, nextRole });
                          }}
                          disabled={isCurrentUser}
                          className={`p-1.5 rounded-lg border transition-all ${
                            isCurrentUser
                              ? 'opacity-30 cursor-not-allowed bg-slate-800 border-slate-700 text-slate-500'
                              : user.role === 'admin'
                              ? 'bg-amber-500/10 hover:bg-amber-500 hover:text-slate-950 text-amber-400 border-amber-500/20'
                              : 'bg-indigo-500/10 hover:bg-indigo-600 hover:text-white text-indigo-400 border-indigo-500/20'
                          }`}
                          title={
                            isCurrentUser 
                              ? 'Cannot alter own role' 
                              : user.role === 'admin' 
                              ? 'Demote to regular User' 
                              : 'Promote to Administrator'
                          }
                        >
                          {user.role === 'admin' ? (
                            <ShieldOff className="w-4 h-4" />
                          ) : (
                            <ShieldCheck className="w-4 h-4" />
                          )}
                        </button>

                        {/* Suspend / Activate Account Button */}
                        <button
                          onClick={() => handleToggleStatus(user)}
                          disabled={isCurrentUser}
                          className={`p-1.5 rounded-lg border transition-all ${
                            isCurrentUser
                              ? 'opacity-30 cursor-not-allowed bg-slate-800 border-slate-700 text-slate-500'
                              : userStatus === 'suspended'
                              ? 'bg-emerald-500/10 hover:bg-emerald-500 hover:text-white text-emerald-400 border-emerald-500/20'
                              : 'bg-slate-800 hover:bg-amber-500 hover:text-slate-950 text-slate-400 hover:border-amber-500 border-slate-700'
                          }`}
                          title={
                            isCurrentUser
                              ? 'Cannot suspend own account'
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

                        {/* Edit User Details Button */}
                        <button
                          onClick={() => handleOpenEdit(user)}
                          className="p-1.5 bg-slate-800 hover:bg-indigo-600 hover:text-white text-slate-300 border border-slate-700 rounded-lg transition-colors"
                          title="Edit user profile"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>

                        {/* Delete User Button */}
                        <button
                          onClick={() => setDeleteTarget(user)}
                          disabled={isCurrentUser}
                          className={`p-1.5 rounded-lg border transition-colors ${
                            isCurrentUser
                              ? 'opacity-30 cursor-not-allowed bg-slate-800 border-slate-700 text-slate-500'
                              : 'bg-rose-500/10 hover:bg-rose-600 hover:text-white text-rose-400 border-rose-500/20'
                          }`}
                          title={isCurrentUser ? 'Cannot delete your own account' : 'Delete user record'}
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

      {/* MODAL 1: Role Change Confirmation Dialog */}
      {roleChangeTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-start gap-4">
              <div className={`p-3 rounded-xl ${roleChangeTarget.nextRole === 'admin' ? 'bg-indigo-500/20 text-indigo-400' : 'bg-amber-500/20 text-amber-400'}`}>
                {roleChangeTarget.nextRole === 'admin' ? <ShieldAlert className="w-6 h-6" /> : <ShieldOff className="w-6 h-6" />}
              </div>
              <div className="space-y-1">
                <h4 className="text-lg font-bold text-white">
                  {roleChangeTarget.nextRole === 'admin' ? 'Promote User to Administrator?' : 'Demote Administrator to Standard User?'}
                </h4>
                <p className="text-slate-400 text-xs">
                  {roleChangeTarget.nextRole === 'admin'
                    ? `Granting administrative rights to ${roleChangeTarget.user.email} will allow them to manage all users and data.`
                    : `Demoting ${roleChangeTarget.user.email} will revoke their admin dashboard access and control permissions.`}
                </p>
              </div>
            </div>

            <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 text-xs space-y-1">
              <div className="text-slate-400 font-medium">Target Account:</div>
              <div className="text-slate-200 font-bold">{roleChangeTarget.user.fullName || 'No Name'} ({roleChangeTarget.user.email})</div>
              <div className="text-slate-500 font-mono text-[11px]">UID: {roleChangeTarget.user.id}</div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setRoleChangeTarget(null)}
                disabled={isChangingRole}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmRoleChange}
                disabled={isChangingRole}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white flex items-center gap-2 shadow-lg transition-all ${
                  roleChangeTarget.nextRole === 'admin'
                    ? 'bg-indigo-600 hover:bg-indigo-500 shadow-indigo-600/30'
                    : 'bg-amber-600 hover:bg-amber-500 shadow-amber-600/30'
                }`}
              >
                {isChangingRole && <Activity className="w-3.5 h-3.5 animate-spin" />}
                <span>{roleChangeTarget.nextRole === 'admin' ? 'Confirm Promotion' : 'Confirm Demotion'}</span>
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
              <div className="text-slate-500 font-mono text-[11px]">ID: {deleteTarget.id}</div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-600/30 flex items-center gap-2 transition-all"
              >
                {isDeleting && <Activity className="w-3.5 h-3.5 animate-spin" />}
                <span>Permanently Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: Edit User Details */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <Edit3 className="w-5 h-5 text-indigo-400" />
                <h4 className="text-lg font-bold text-white">Edit User Record</h4>
              </div>
              <button
                onClick={() => setEditingUser(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg"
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
                    <option value="user">User</option>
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
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30 flex items-center gap-2 transition-all"
                >
                  {isSavingEdit && <Activity className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Changes</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: Add New User */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <UserPlus className="w-5 h-5 text-indigo-400" />
                <h4 className="text-lg font-bold text-white">Add New User to Platform</h4>
              </div>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Email Address *</label>
                <input
                  type="email"
                  required
                  value={newUserData.email}
                  onChange={(e) => setNewUserData({ ...newUserData, email: e.target.value })}
                  placeholder="e.g. colleague@example.com"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Full Name</label>
                <input
                  type="text"
                  value={newUserData.fullName}
                  onChange={(e) => setNewUserData({ ...newUserData, fullName: e.target.value })}
                  placeholder="e.g. Dr. Abebe Bikila"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Assigned Role</label>
                  <select
                    value={newUserData.role}
                    onChange={(e) => setNewUserData({ ...newUserData, role: e.target.value as any })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
                  >
                    <option value="user">User</option>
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

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  disabled={isAddingUser}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isAddingUser}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30 flex items-center gap-2 transition-all"
                >
                  {isAddingUser && <Activity className="w-3.5 h-3.5 animate-spin" />}
                  <span>Provision User</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
