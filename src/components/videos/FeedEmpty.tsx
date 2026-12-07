import type { ReactElement } from 'react';
import { ActivityIndicator, StyleSheet, Text } from 'react-native';

import { useThemeColor } from '@/shared';

function emptyFeedMessage(error: Error | null, search: string | undefined): string {
  if (error !== null) {
    return `Error loading videos: ${error.message}`;
  }
  return search === undefined ? 'No videos found.' : `No videos found for “${search}”.`;
}

export function FeedEmpty({
  isLoading,
  error,
  search,
}: Readonly<{
  isLoading: boolean;
  error: Error | null;
  search: string | undefined;
}>): ReactElement {
  const mutedColor = useThemeColor({}, 'icon');
  if (isLoading) {
    return <ActivityIndicator style={styles.status} size="large" />;
  }
  return (
    <Text style={[styles.message, styles.status, { color: mutedColor }]}>
      {emptyFeedMessage(error, search)}
    </Text>
  );
}

const styles = StyleSheet.create({
  status: {
    marginTop: 48,
  },
  message: {
    fontSize: 15,
    textAlign: 'center',
  },
});
