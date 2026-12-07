import {initializeApp} from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  OAuthProvider,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile as updateFirebaseAuthProfile,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db =
  firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)'
    ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
    : getFirestore(app);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({prompt: 'select_account'});

const appleProvider = new OAuthProvider('apple.com');
appleProvider.addScope('email');
appleProvider.addScope('name');

export const FIREBASE_AUTH_DOMAIN = firebaseConfig.authDomain;
export const FIREBASE_APPLE_CALLBACK_URL = `https://${firebaseConfig.authDomain}/__/auth/handler`;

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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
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

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

interface NativeGoogleAuthDetail {
  ok: boolean;
  idToken?: string;
  cancelled?: boolean;
  code?: string;
  packageName?: string;
  sha1?: string;
  message?: string;
}

interface MudaiNativeAuthBridge {
  signInWithGoogle?: (serverClientId: string) => void;
  getAndroidPackageInfoJson?: () => string;
}

function getNativeAuthBridge(): MudaiNativeAuthBridge | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as {MudaiNative?: MudaiNativeAuthBridge}).MudaiNative || null;
}

export function getAndroidNativePackageInfo(): {packageName: string; sha1: string} | null {
  const bridge = getNativeAuthBridge();
  if (!bridge?.getAndroidPackageInfoJson) return null;
  try {
    const parsed = JSON.parse(bridge.getAndroidPackageInfoJson()) as {
      packageName?: string;
      sha1?: string;
    };
    return {
      packageName: parsed.packageName || 'com.devjorak.mudai',
      sha1: parsed.sha1 || '',
    };
  } catch {
    return null;
  }
}

function isAndroidStandaloneContext(): boolean {
  if (typeof window === 'undefined') return false;
  const host = (window.location?.hostname || '').toLowerCase();
  return host === 'appassets.androidplatform.net' || Boolean(getNativeAuthBridge());
}

function isAiStudioPreviewHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = (window.location?.hostname || '').toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.startsWith('ais-dev-') ||
    host.startsWith('ais-pre-')
  );
}

function isInstalledPwaStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  if (isAndroidStandaloneContext() || isAiStudioPreviewHost()) return false;
  const nav = navigator as Navigator & {standalone?: boolean};
  const standaloneDisplay =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  return Boolean(standaloneDisplay || nav.standalone === true);
}

function requestNativeGoogleIdToken(serverClientId: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const bridge = getNativeAuthBridge();
    if (!bridge?.signInWithGoogle) {
      reject({
        code: 'auth/android-rebuild-required',
        message:
          'Rebuild the Android app in Android Studio (Sync Gradle + Run) to activate native Google Sign-In.',
      });
      return;
    }

    let settled = false;
    const cleanup = () => {
      window.removeEventListener('mudai-native-google-auth', handleEvent as EventListener);
      window.clearTimeout(timer);
    };

    const handleEvent = (event: Event) => {
      if (settled) return;
      settled = true;
      cleanup();
      const detail = ((event as CustomEvent<NativeGoogleAuthDetail>).detail ||
        {}) as NativeGoogleAuthDetail;

      if (detail.ok && detail.idToken) {
        resolve(detail.idToken);
        return;
      }
      if (detail.cancelled || detail.code === 'cancelled') {
        reject({
          code: 'auth/popup-closed-by-user',
          message: detail.message || 'Google Sign-In was cancelled.',
        });
        return;
      }
      if (detail.code === 'android_sha1_required') {
        reject({
          code: 'auth/android-sha1-required',
          packageName: detail.packageName || 'com.devjorak.mudai',
          sha1: detail.sha1 || '',
          message:
            detail.message ||
            'Add this Android app package name and SHA-1 fingerprint in Firebase Console.',
        });
        return;
      }
      reject({
        code: detail.code || 'auth/native-google-error',
        packageName: detail.packageName || 'com.devjorak.mudai',
        sha1: detail.sha1 || '',
        message: detail.message || 'Unable to sign in with Google right now.',
      });
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject({
        code: 'auth/popup-closed-by-user',
        message: 'Google Sign-In timed out. Please try again.',
      });
    }, 120_000);

    window.addEventListener('mudai-native-google-auth', handleEvent as EventListener);
    try {
      bridge.signInWithGoogle(serverClientId);
    } catch (err) {
      if (!settled) {
        settled = true;
        cleanup();
        reject(err);
      }
    }
  });
}

export async function resolveGoogleRedirectSignIn() {
  if (isAndroidStandaloneContext() || isAiStudioPreviewHost()) return null;
  return getRedirectResult(auth);
}

export async function signInWithGooglePopup() {
  const nativeBridge = getNativeAuthBridge();
  if (nativeBridge?.signInWithGoogle) {
    const webClientId = firebaseConfig.oAuthClientId || '';
    const idToken = await requestNativeGoogleIdToken(webClientId);
    const credential = GoogleAuthProvider.credential(idToken);
    return signInWithCredential(auth, credential);
  }
  // Never fall through to signInWithPopup inside the Android WebView APK — it causes a blank white screen.
  if (isAndroidStandaloneContext()) {
    throw {
      code: 'auth/android-rebuild-required',
      message:
        'Your Android APK needs a fresh Gradle Sync & Run in Android Studio so native Google Sign-In is active.',
    };
  }
  // Installed Home Screen PWAs break window.opener popups into a blank white screen — use same-window redirect.
  if (isInstalledPwaStandalone()) {
    await signInWithRedirect(auth, googleProvider);
    return null;
  }
  return signInWithPopup(auth, googleProvider);
}

export async function signInWithApplePopup() {
  return signInWithPopup(auth, appleProvider);
}

export async function signUpWithEmailPassword(email: string, password: string, displayName?: string) {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (displayName && displayName.trim()) {
    await updateFirebaseAuthProfile(cred.user, {displayName: displayName.trim().slice(0, 80)}).catch(
      () => {},
    );
  }
  return cred;
}

export async function signInWithEmailPassword(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function sendPasswordReset(email: string) {
  return sendPasswordResetEmail(auth, email.trim());
}

export async function signInAsAnonymousGuest() {
  return signInAnonymously(auth);
}

export async function signOutFirebase() {
  return signOut(auth);
}

export function sanitizeFirestoreId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || 'item_default';
}

export function clampStr(value: string, maxLen: number, fallback = ''): string {
  const trimmed = (value || fallback).trim();
  return trimmed.slice(0, maxLen) || fallback.slice(0, maxLen);
}

export function clampInt(value: number, min: number, max: number): number {
  const rounded = Math.round(Number.isFinite(value) ? value : min);
  return Math.min(Math.max(rounded, min), max);
}
