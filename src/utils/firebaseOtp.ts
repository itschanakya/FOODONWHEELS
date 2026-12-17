import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  type Auth,
  type ConfirmationResult,
} from 'firebase/auth';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim() || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() || '',
};

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let activeVerifier: RecaptchaVerifier | null = null;

export function isFirebaseOtpEnabled(): boolean {
  return Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.authDomain &&
      firebaseConfig.projectId &&
      firebaseConfig.appId
  );
}

function getFirebaseAuth(): Auth {
  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  }
  if (!cachedAuth) {
    cachedAuth = getAuth(cachedApp);
    cachedAuth.languageCode = 'en';
  }
  return cachedAuth;
}

export function resetFirebaseRecaptcha(recaptchaContainerId = 'fow-firebase-recaptcha'): void {
  if (activeVerifier) {
    try {
      activeVerifier.clear();
    } catch {
      // ignore cleanup errors
    }
    activeVerifier = null;
  }
  if (typeof document !== 'undefined') {
    const el = document.getElementById(recaptchaContainerId);
    if (el) {
      el.innerHTML = '';
    }
  }
}

export async function sendFirebasePhoneOtp(
  phone10Digits: string,
  recaptchaContainerId: string
): Promise<ConfirmationResult> {
  const auth = getFirebaseAuth();
  resetFirebaseRecaptcha(recaptchaContainerId);

  activeVerifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
    size: 'invisible',
  });

  const e164Phone = `+91${phone10Digits}`;
  return signInWithPhoneNumber(auth, e164Phone, activeVerifier);
}

export async function verifyFirebasePhoneOtp(
  confirmation: ConfirmationResult,
  otpCode: string
): Promise<void> {
  await confirmation.confirm(otpCode);
  resetFirebaseRecaptcha();
}
