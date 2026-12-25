import { digest, getRandomValues } from 'expo-crypto';

if (typeof globalThis.crypto === 'undefined') {
  Object.defineProperty(globalThis, 'crypto', {
    value: { getRandomValues, subtle: { digest } },
  });
}
