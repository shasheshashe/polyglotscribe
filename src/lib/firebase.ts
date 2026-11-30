import { initializeApp } from 'firebase/app';
import { getAuth, type User } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  serverTimestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

// Initialize Firestore with auto-detect long-polling for proxy/iframe compatibility without forcing slow XHR mode
export const db = (() => {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        experimentalLongPollingOptions: {
          timeoutSeconds: 10,
        },
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
})(); /* CRITICAL: The app will break without this line */

export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;

function isOfflineOrNetworkError(err: any): boolean {
  const msg = String(err?.message || err || '').toLowerCase();
  const code = String(err?.code || '').toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('the client is offline') ||
    msg.includes('unavailable') ||
    msg.includes('network') ||
    msg.includes('failed to get document') ||
    msg.includes('timeout')
  );
}

function decodeFirestoreValue(val: any): any {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('nullValue' in val) return null;
  return undefined;
}

function decodeFirestoreDoc(docJson: any): Record<string, any> {
  const nameParts = String(docJson?.name || '').split('/');
  const id = nameParts[nameParts.length - 1] || '';
  const fields = docJson?.fields || {};
  const result: Record<string, any> = { id };
  for (const [k, v] of Object.entries(fields)) {
    result[k] = decodeFirestoreValue(v);
  }
  return result;
}

function encodeFirestoreFields(data: Record<string, any>): Record<string, any> {
  const fields: Record<string, any> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    if (v === null) {
      fields[k] = { nullValue: null };
    } else if (typeof v === 'string') {
      fields[k] = { stringValue: v };
    } else if (typeof v === 'boolean') {
      fields[k] = { booleanValue: v };
    } else if (typeof v === 'number') {
      fields[k] = Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    } else if (v instanceof Date) {
      fields[k] = { timestampValue: v.toISOString() };
    }
  }
  return fields;
}

async function getIdTokenOrNull(targetUser?: User | null): Promise<string | null> {
  const activeUser = targetUser ?? auth.currentUser;
  if (!activeUser) return null;
  try {
    return await activeUser.getIdToken();
  } catch {
    return null;
  }
}

export async function fetchUserProfileWithFallback(uid: string, targetUser?: User | null): Promise<Record<string, any> | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (snap.exists()) {
      return { id: snap.id, ...snap.data() };
    }
    return null;
  } catch (err: any) {
    if (!isOfflineOrNetworkError(err)) {
      throw err;
    }
    const token = await getIdTokenOrNull(targetUser);
    if (!token) throw err;
    const res = await fetch(`${FIRESTORE_REST_BASE}/users/${encodeURIComponent(uid)}?key=${firebaseConfig.apiKey}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody?.error?.message || `Firestore REST GET failed (${res.status})`);
    }
    const json = await res.json();
    return decodeFirestoreDoc(json);
  }
}

export async function listUsersWithFallback(targetUser?: User | null): Promise<Record<string, any>[]> {
  try {
    const snap = await getDocs(collection(db, 'users'));
    const list: Record<string, any>[] = [];
    snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
    return list;
  } catch (err: any) {
    if (!isOfflineOrNetworkError(err)) {
      throw err;
    }
    const token = await getIdTokenOrNull(targetUser);
    if (!token) throw err;
    const allDocs: Record<string, any>[] = [];
    let pageToken = '';
    do {
      const url = new URL(`${FIRESTORE_REST_BASE}/users`);
      url.searchParams.set('key', firebaseConfig.apiKey);
      url.searchParams.set('pageSize', '200');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const res = await fetch(url.toString(), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody?.error?.message || `Firestore REST LIST failed (${res.status})`);
      }
      const json = await res.json();
      if (Array.isArray(json.documents)) {
        for (const d of json.documents) {
          allDocs.push(decodeFirestoreDoc(d));
        }
      }
      pageToken = json.nextPageToken || '';
    } while (pageToken);
    return allDocs;
  }
}

export async function createUserDocWithFallback(
  uid: string,
  payload: {
    email: string;
    role: string;
    fullName?: string;
    status?: string;
    username?: string;
  },
  targetUser?: User | null
): Promise<void> {
  const sdkPayload: Record<string, any> = {
    email: payload.email,
    role: payload.role,
    createdAt: serverTimestamp(),
  };
  if (payload.fullName !== undefined) sdkPayload.fullName = payload.fullName;
  if (payload.status !== undefined) sdkPayload.status = payload.status;
  if (payload.username !== undefined) sdkPayload.username = payload.username;

  try {
    await setDoc(doc(db, 'users', uid), sdkPayload);
  } catch (err: any) {
    if (!isOfflineOrNetworkError(err)) {
      throw err;
    }
    const token = await getIdTokenOrNull(targetUser);
    if (!token) throw err;
    const { createdAt: _ignored, ...restFields } = sdkPayload;
    const commitUrl = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents:commit?key=${firebaseConfig.apiKey}`;
    const documentPath = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/users/${uid}`;
    const res = await fetch(commitUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: documentPath,
              fields: encodeFirestoreFields(restFields),
            },
            updateTransforms: [
              {
                fieldPath: 'createdAt',
                setToServerValue: 'REQUEST_TIME',
              },
            ],
          },
        ],
      }),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody?.error?.message || `Firestore REST CREATE failed (${res.status})`);
    }
  }
}

export async function updateUserDocWithFallback(
  uid: string,
  updates: Record<string, any>,
  targetUser?: User | null
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), updates);
  } catch (err: any) {
    if (!isOfflineOrNetworkError(err)) {
      throw err;
    }
    const token = await getIdTokenOrNull(targetUser);
    if (!token) throw err;
    const url = new URL(`${FIRESTORE_REST_BASE}/users/${encodeURIComponent(uid)}`);
    url.searchParams.set('key', firebaseConfig.apiKey);
    const keys = Object.keys(updates).filter((k) => updates[k] !== undefined);
    for (const k of keys) {
      url.searchParams.append('updateMask.fieldPaths', k);
    }
    const res = await fetch(url.toString(), {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: encodeFirestoreFields(updates),
      }),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody?.error?.message || `Firestore REST UPDATE failed (${res.status})`);
    }
  }
}

export async function deleteUserDocWithFallback(uid: string, targetUser?: User | null): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (err: any) {
    if (!isOfflineOrNetworkError(err)) {
      throw err;
    }
    const token = await getIdTokenOrNull(targetUser);
    if (!token) throw err;
    const res = await fetch(`${FIRESTORE_REST_BASE}/users/${encodeURIComponent(uid)}?key=${firebaseConfig.apiKey}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody?.error?.message || `Firestore REST DELETE failed (${res.status})`);
    }
  }
}

// Connection check: verifies Firebase configuration via lightweight REST probe before opening streams
async function testConnection() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${FIRESTORE_REST_BASE}/test/connection?key=${firebaseConfig.apiKey}`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (res.status === 400 || res.status === 404) {
      const body = await res.json().catch(() => null);
      const message = String(body?.error?.message || '');
      if (res.status === 400 || (message.toLowerCase().includes('database') && message.toLowerCase().includes('not'))) {
        console.error('Please check your Firebase configuration.');
      }
    }
  } catch {
    // Transient offline/network error — app remains functional in offline/fallback mode
  } finally {
    clearTimeout(timer);
  }
}
testConnection();
