// On Android and iOS, the browser-style localStorage comes from expo-sqlite.
import 'expo-sqlite/localStorage/install';

export const authStorage = globalThis.localStorage;
