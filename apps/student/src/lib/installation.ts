import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { InstallationCredentials, registerInstallation } from './masterApi';

const CREDENTIALS_KEY = 'master.installation.credentials.v1';

/**
 * Creates one stable, random installation identity and keeps its secret in
 * Android Keystore-backed SecureStore (or the iOS Keychain).
 * The raw token is never written to AsyncStorage or sent to a database.
 */
export async function getOrCreateInstallation(): Promise<InstallationCredentials> {
  const existing = await SecureStore.getItemAsync(CREDENTIALS_KEY);
  if (existing) {
    try {
      const parsed = JSON.parse(existing) as InstallationCredentials;
      if (
        typeof parsed.installId === 'string' &&
        typeof parsed.installToken === 'string' &&
        /^[0-9a-f-]{36}$/i.test(parsed.installId) &&
        /^[0-9a-f]{64}$/i.test(parsed.installToken)
      ) {
        return parsed;
      }
    } catch {
      // Invalid local state is replaced with a fresh installation identity.
    }
  }

  const installId = Crypto.randomUUID();
  const bytes = await Crypto.getRandomBytesAsync(32);
  const installToken = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  const credentials = { installId, installToken };

  // Save before registration so a transient network failure can safely retry
  // with exactly the same identity and token.
  await SecureStore.setItemAsync(CREDENTIALS_KEY, JSON.stringify(credentials));
  await registerInstallation(credentials);
  return credentials;
}

export async function ensureInstallationRegistered(): Promise<InstallationCredentials> {
  const credentials = await getOrCreateInstallation();
  // Register is idempotent for an existing installation/token pair.
  await registerInstallation(credentials);
  return credentials;
}
