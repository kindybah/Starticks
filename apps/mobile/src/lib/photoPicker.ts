import { Platform } from 'react-native';

/**
 * OTA-safe profile photo picker.
 *
 * `expo-image-picker` is a native module. Builds already installed on phones (which receive this screen as an
 * over-the-air update) don't contain it, so it is NEVER imported at the top level: we check that the native module
 * is present first, then `require` it lazily inside the handler. Any failure returns 'unavailable' so the UI can
 * show a friendly "update the app" sheet instead of crashing.
 */
export type PickResult = { status: 'picked'; uri: string; mimeType: string; fileName: string } | { status: 'cancelled' } | { status: 'denied' } | { status: 'unavailable' };

function nativeModulePresent(): boolean {
  if (Platform.OS === 'web') return true; // the web build uses a plain <input type="file">
  try {
    // `requireOptionalNativeModule` returns null instead of throwing when the module isn't in this binary.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const expo = require('expo') as { requireOptionalNativeModule?: (name: string) => unknown };
    if (typeof expo.requireOptionalNativeModule === 'function') return expo.requireOptionalNativeModule('ExponentImagePicker') != null;
  } catch {
    /* fall through to the global check */
  }
  try {
    const g = globalThis as { expo?: { modules?: Record<string, unknown> } };
    return !!g.expo?.modules?.ExponentImagePicker;
  } catch {
    return false;
  }
}

type PickerModule = {
  requestMediaLibraryPermissionsAsync: () => Promise<{ granted: boolean }>;
  launchImageLibraryAsync: (o: Record<string, unknown>) => Promise<{ canceled: boolean; assets?: { uri: string; mimeType?: string; fileName?: string | null }[] | null }>;
};

function loadPicker(): PickerModule | null {
  if (!nativeModulePresent()) return null;
  let ImagePicker: PickerModule | undefined;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    ImagePicker = require('expo-image-picker') as PickerModule;
  } catch {
    return null;
  }
  return ImagePicker && typeof ImagePicker.launchImageLibraryAsync === 'function' ? ImagePicker : null;
}

/** True when this build can pick photos (used to decide which sheet to show before asking for permission). */
export function canPickPhotos() {
  return loadPicker() != null;
}

export async function pickProfilePhoto(): Promise<PickResult> {
  const ImagePicker = loadPicker();
  if (!ImagePicker) return { status: 'unavailable' };
  try {
    if (Platform.OS !== 'web') {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return { status: 'denied' };
    }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 });
    const a = r.assets?.[0];
    if (r.canceled || !a) return { status: 'cancelled' };
    const mimeType = a.mimeType && /^image\/(jpeg|png|webp)$/.test(a.mimeType) ? a.mimeType : 'image/jpeg';
    const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    return { status: 'picked', uri: a.uri, mimeType, fileName: `avatar.${ext}` };
  } catch {
    return { status: 'unavailable' };
  }
}

/**
 * Builds the value api.uploadAvatar expects. React Native's FormData takes `{ uri, name, type }`; the web build
 * needs a real Blob, so fetch the picked blob: URL there.
 */
export async function toUploadFile(p: Extract<PickResult, { status: 'picked' }>): Promise<Blob & { type: string; name?: string }> {
  if (Platform.OS === 'web') {
    const blob = await (await fetch(p.uri)).blob();
    return Object.assign(blob, { name: p.fileName }) as Blob & { type: string; name?: string };
  }
  return { uri: p.uri, name: p.fileName, type: p.mimeType } as unknown as Blob & { type: string; name?: string };
}
