import type { ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';

import { useLibraryPostCount } from '@/hooks/use-library';
import { useOfflinePreferences } from '@/hooks/use-offline-preferences';
import { useThemeColor } from '@/shared';
import {
  keepsLibrary,
  type OfflineLevel,
  type OfflinePreferences,
} from '@/utils/offline/offline-preferences';

const CHEVRON: SymbolViewProps['name'] = {
  ios: 'chevron.right',
  android: 'chevron_right',
  web: 'chevron_right',
};
const ICON_SIZE = 16;

const LEVEL_NAMES: Record<OfflineLevel, string> = {
  none: 'Off',
  metadata: 'Video list and details',
  comments: 'Videos, comments and reactions',
};

const rangeName = (since: string | null): string =>
  since === null
    ? 'everything'
    : `since ${new Date(since).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })}`;

/** `Video list and details · since Jun 2026 · 1,234 posts`, or `Off`. */
function summaryOf(preferences: OfflinePreferences | null | undefined, posts: number | undefined) {
  if (!keepsLibrary(preferences)) {
    return LEVEL_NAMES.none;
  }
  const parts = [LEVEL_NAMES[preferences.level], rangeName(preferences.since)];
  if (posts !== undefined) {
    parts.push(posts === 1 ? '1 post' : `${posts.toLocaleString('en-US')} posts`);
  }
  return parts.join(' · ');
}

/** Settings › Offline support: what the offline library keeps; reopens the wizard to change it. */
export function OfflineSupportRow(): ReactElement {
  const router = useRouter();
  const textColor = useThemeColor({}, 'text');
  const mutedColor = useThemeColor({}, 'icon');
  const preferences = useOfflinePreferences();
  const summary = summaryOf(preferences, useLibraryPostCount(keepsLibrary(preferences)));
  return (
    <Pressable
      testID="settings-offline-support"
      onPress={() => {
        router.push('/offline-setup');
      }}
      style={({ pressed }) => [
        styles.card,
        { borderColor: `${mutedColor}22` },
        pressed && styles.pressed,
      ]}
      accessibilityRole="button"
      accessibilityLabel={`Offline library, ${summary}`}
    >
      <View style={styles.text}>
        <Text style={[styles.title, { color: textColor }]}>Offline library</Text>
        <Text style={[styles.summary, { color: mutedColor }]}>{summary}</Text>
      </View>
      <SymbolView name={CHEVRON} size={ICON_SIZE} tintColor={mutedColor} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
  },
  pressed: {
    opacity: 0.7,
  },
  text: {
    flex: 1,
  },
  title: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  summary: {
    fontSize: 15,
  },
});
