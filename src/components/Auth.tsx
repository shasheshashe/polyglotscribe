import React, { useState } from 'react';
import { auth, createUserDocWithFallback } from '../lib/firebase';
import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword,
} from 'firebase/auth';
import { Languages, User, Lock, Mail, Activity, LogIn, UserPlus, Eye, EyeOff } from 'lucide-react';

export default function Auth({ onAuthSuccess }: { onAuthSuccess: () => void }) {
  const [isLogin, setIsLogin] = useState(true);
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSuccess('');

    // Treat username as email: if not containing '@', normalize to system @scribe.app domain
    const trimmedInput = username.trim();
    let email = trimmedInput.toLowerCase();
    if (email === 'shambel121419') {
      email = 'negeseshambel@gmail.com';
    } else if (!email.includes('@')) {
      email = `${email}@scribe.app`;
    }

    try {
      if (isLogin) {
        await signInWithEmailAndPassword(auth, email, password);
        onAuthSuccess();
      } else {
        const userCredential = await createUserWithEmailAndPassword(auth, email, password);
        // Create user doc - assign admin if it matches the specific email or admin username
        const assignedRole = (email.toLowerCase() === 'negeseshambel@gmail.com' || trimmedInput.toLowerCase() === 'shambel121419') ? 'admin' : 'user';
        
        try {
          const userPayload: {
            email: string;
            fullName: string;
            role: string;
            status: string;
            username?: string;
          } = {
            email: userCredential.user.email || email,
            fullName: fullName || trimmedInput,
            role: assignedRole,
            status: 'active',
          };
          if (!trimmedInput.includes('@')) {
            userPayload.username = trimmedInput.toLowerCase();
          }
          await createUserDocWithFallback(userCredential.user.uid, userPayload, userCredential.user);
        } catch (dbErr: any) {
          console.warn('User profile creation notice (will synchronize when online):', dbErr?.message || dbErr);
        }
        setSuccess('Account created successfully! You are now logged in.');
        onAuthSuccess();
      }
    } catch (err: any) {
      console.warn('Authentication notice:', err.code);
      if (err.code === 'auth/operation-not-allowed') {
        setError('Action Required: Email/Password login is not enabled. Please go to your Firebase Console -> Authentication -> Sign-in method, and enable "Email/Password".');
      } else if (err.code === 'auth/invalid-credential') {
        setError('Invalid username or password.');
      } else {
        setError(err.message || 'Authentication failed');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 rounded-2xl border border-slate-800 p-8 shadow-2xl">
        <div className="flex flex-col items-center text-center mb-8">
          <div className="mb-4">
            <div className="w-20 h-20 bg-white rounded-2xl p-1.5 shadow-xl shadow-indigo-500/10 border border-slate-700/50 flex items-center justify-center mx-auto">
              <img 
                src="/logo-emblem.png" 
                alt="Salale University Logo" 
                className="w-full h-full object-contain rounded-xl"
                onError={(e) => {
                  e.currentTarget.src = '/logo.jpg';
                }}
              />
            </div>
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-800/80 border border-slate-700/60 text-slate-300 text-[11px] font-semibold mb-2">
            <span>Salale University</span>
            <span className="text-slate-500">•</span>
            <span className="text-indigo-400">Yuunivarsiitii Salaalee</span>
          </div>
          <h1 className="text-xl font-black tracking-tight text-white">Multilingual Scribe</h1>
          <p className="text-slate-400 text-xs sm:text-sm mt-1.5 max-w-xs">
            {isLogin ? 'Sign in to access your speech & translation workspace' : 'Create an account to get started'}
          </p>
        </div>

        {error && (
          <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 p-3 rounded-xl text-xs font-medium mb-4 text-center">
            {error}
          </div>
        )}
        
        {success && (
          <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 p-3 rounded-xl text-xs font-medium mb-4 text-center">
            {success}
          </div>
        )}

        <form onSubmit={handleAuth} className="space-y-4">
          {!isLogin && (
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-300 uppercase tracking-wide">Full Name</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Mail className="h-4 w-4 text-slate-500" />
                </div>
                <input
                  type="text"
                  required={!isLogin}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none transition-all"
                  placeholder="John Doe"
                />
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300 uppercase tracking-wide">Username or Email</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <User className="h-4 w-4 text-slate-500" />
              </div>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none transition-all"
                placeholder="Username (e.g. subadmin_om) or Email"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300 uppercase tracking-wide">Password</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Lock className="h-4 w-4 text-slate-500" />
              </div>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-10 pr-10 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none transition-all"
                placeholder="••••••••"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-slate-300 transition-colors"
                title={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm transition-all shadow-lg shadow-indigo-600/20 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 mt-6"
          >
            {loading ? (
              <>
                <Activity className="w-4 h-4 animate-spin" />
                Processing...
              </>
            ) : isLogin ? (
              <>
                <LogIn className="w-4 h-4" />
                Sign In
              </>
            ) : (
              <>
                <UserPlus className="w-4 h-4" />
                Create Account
              </>
            )}
          </button>
        </form>

        <div className="mt-6 text-center">
          <button
            type="button"
            onClick={() => { setIsLogin(!isLogin); setError(''); setSuccess(''); }}
            className="text-xs text-indigo-400 hover:text-indigo-300 transition-colors font-medium"
          >
            {isLogin ? "Don't have an account? Sign up" : 'Already have an account? Sign in'}
          </button>
        </div>
      </div>
    </div>
  );
}
