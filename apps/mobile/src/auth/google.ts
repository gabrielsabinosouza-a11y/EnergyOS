import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';
import { GoogleAuthProvider, signInWithCredential, type User } from 'firebase/auth';

import { auth } from './firebase';
import { AuthOperationError } from './context';

const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
let configured = false;

function ensureConfigured() {
  if (configured) return;
  if (!webClientId) {
    throw new AuthOperationError(
      'Login com Google não configurado: defina EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID.',
    );
  }
  GoogleSignin.configure({ webClientId });
  configured = true;
}

export type GoogleSignInResult = 'success' | 'cancelled';

/**
 * Native Google sign-in → Firebase credential → the SAME Firebase project as
 * the website, so the account (and its XP/coins/streak) is shared.
 * Throws AuthOperationError with a pt-BR message on real failures; returns
 * 'cancelled' when the user dismisses the sheet.
 */
export async function signInWithGoogle(): Promise<GoogleSignInResult> {
  if (!auth) {
    throw new AuthOperationError(
      'A autenticação Firebase do app não está configurada.',
    );
  }
  ensureConfigured();

  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  } catch {
    throw new AuthOperationError(
      'O Google Play Services está desatualizado neste aparelho.',
    );
  }

  let response;
  try {
    response = await GoogleSignin.signIn();
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === statusCodes.SIGN_IN_CANCELLED) return 'cancelled';
    if (code === statusCodes.IN_PROGRESS) return 'cancelled';
    if (code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
      throw new AuthOperationError(
        'O Google Play Services não está disponível neste aparelho.',
      );
    }
    throw new AuthOperationError(
      'Não foi possível entrar com o Google. Verifique sua conexão e tente novamente.',
    );
  }

  if (response.type !== 'success' || !response.data.idToken) {
    return 'cancelled';
  }

  try {
    const credential = GoogleAuthProvider.credential(response.data.idToken);
    await signInWithCredential(auth, credential);
    return 'success';
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'auth/network-request-failed') {
      throw new AuthOperationError(
        'Não foi possível conectar. Verifique sua internet e tente novamente.',
      );
    }
    throw new AuthOperationError(
      'Não foi possível concluir o login com o Google. Tente novamente.',
    );
  }
}

/** Best-effort: also sign out of the native Google session on app logout. */
export async function googleSignOut(): Promise<void> {
  try {
    await GoogleSignin.signOut();
  } catch {
    // Native sign-out is best-effort; Firebase sign-out is authoritative.
  }
}

export type { User };
