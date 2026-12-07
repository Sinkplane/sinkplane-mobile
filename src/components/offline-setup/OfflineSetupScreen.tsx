import { useMemo, useState, type ReactElement } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LevelPicker, RangePicker } from '@/components/offline-setup/ChoicePickers';
import { useLibraryCount, type LibraryCount } from '@/components/offline-setup/use-library-count';
import { useApplyLibraryChoice, useOfflinePreferences } from '@/hooks/use-offline-preferences';
import { useSession, useThemeColor } from '@/shared';
import { describeEstimate } from '@/utils/offline/library-estimate';
import { initialChoice, sinceFor, type LibraryRange } from '@/utils/offline/library-ranges';
import type { OfflineLevel } from '@/utils/offline/offline-preferences';

const CONTENT_PADDING = 24;

function estimateText({ status, estimate }: LibraryCount): string {
  switch (status) {
    case 'counting':
      return `Counting posts… ${estimate.posts.toLocaleString('en-US')} so far`;
    case 'done':
      return describeEstimate(estimate);
    case 'error':
      return 'Couldn’t count the posts. Tap to try again.';
    default:
      return 'Connect to the internet to count the posts.';
  }
}

/** How many posts the range holds and the space they need; retries a failed count. */
function EstimateLine({ count }: Readonly<{ count: LibraryCount }>): ReactElement {
  const textColor = useThemeColor({}, 'text');
  return (
    <Pressable
      testID="offline-estimate"
      onPress={count.status === 'error' ? count.retry : undefined}
      disabled={count.status !== 'error'}
      accessibilityRole={count.status === 'error' ? 'button' : 'text'}
    >
      <Text style={[styles.estimate, { color: textColor }]}>{estimateText(count)}</Text>
    </Pressable>
  );
}

function confirmLabel(level: OfflineLevel, count: LibraryCount, saving: boolean): string {
  if (saving) {
    return 'Saving…';
  }
  if (level === 'none') {
    return 'Continue without offline support';
  }
  return count.status === 'done'
    ? `Download ${count.estimate.posts.toLocaleString('en-US')} posts`
    : 'Counting posts…';
}

/** The level and range being chosen, starting from the saved choice (Settings) or the defaults. */
function useChoice() {
  const saved = useOfflinePreferences();
  const [now] = useState(() => Date.now());
  const [initial] = useState(() => initialChoice(saved, now));
  const [level, setLevel] = useState(initial.level);
  const [range, setRange] = useState<LibraryRange>(initial.range);
  const since = useMemo(() => sinceFor(range, now), [range, now]);
  return { firstRun: saved === null, level, setLevel, range, setRange, since };
}

/** Saves the choice, then leaves: to the app on first run, back to Settings otherwise. */
function useFinish(choice: ReturnType<typeof useChoice>, count: LibraryCount) {
  const { token, creators } = useSession();
  const router = useRouter();
  const apply = useApplyLibraryChoice();
  const ready = choice.level === 'none' || count.status === 'done';
  const finish = (): void => {
    apply.mutate(
      {
        token: token ?? '',
        preferences: { level: choice.level, since: choice.since },
        creators: creators ?? [],
        counts: count.counts,
      },
      {
        onSuccess: () => {
          if (choice.firstRun) {
            router.replace('/');
          } else {
            router.back();
          }
        },
      },
    );
  };
  return { finish, saving: apply.isPending, failed: apply.isError, ready };
}

function ConfirmButton({
  label,
  disabled,
  onPress,
}: Readonly<{ label: string; disabled: boolean; onPress: () => void }>): ReactElement {
  const linkColor = useThemeColor({}, 'link');
  return (
    <Pressable
      testID="offline-setup-confirm"
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={[styles.button, { backgroundColor: linkColor }, disabled && styles.disabled]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

/** Leaves the wizard unchanged (from Settings; the first run has to choose). */
function CancelButton(): ReactElement {
  const router = useRouter();
  const linkColor = useThemeColor({}, 'link');
  return (
    <Pressable
      testID="offline-setup-cancel"
      onPress={() => {
        router.back();
      }}
      accessibilityRole="button"
      style={styles.cancel}
    >
      <Text style={[styles.cancelText, { color: linkColor }]}>Cancel</Text>
    </Pressable>
  );
}

/**
 * The offline support wizard: shown once after the first sign-in, and from Settings. Pick what to
 * keep (nothing; the video list and details; or also comments and reactions) and how far back; the
 * wizard counts the posts and estimates the space before anything is downloaded.
 */
export function OfflineSetupScreen(): ReactElement {
  const insets = useSafeAreaInsets();
  const textColor = useThemeColor({}, 'text');
  const mutedColor = useThemeColor({}, 'icon');
  const backgroundColor = useThemeColor({}, 'background');
  const choice = useChoice();
  const count = useLibraryCount(choice.level, choice.since);
  const { finish, saving, failed, ready } = useFinish(choice, count);
  const keeps = choice.level !== 'none';
  return (
    <ScrollView
      testID="offline-setup"
      style={{ backgroundColor }}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + CONTENT_PADDING }]}
    >
      <Text style={[styles.title, { color: textColor }]}>Offline support</Text>
      <Text style={[styles.intro, { color: mutedColor }]}>
        Choose what to keep on this device for when you’re offline. Search uses what’s kept here.
      </Text>
      <LevelPicker level={choice.level} onChange={choice.setLevel} />
      {keeps ? (
        <View style={styles.range}>
          <Text style={[styles.heading, { color: textColor }]}>How far back?</Text>
          <RangePicker range={choice.range} onChange={choice.setRange} />
          <EstimateLine count={count} />
        </View>
      ) : null}
      {failed ? (
        <Text style={[styles.intro, { color: textColor }]}>Couldn’t save that. Try again.</Text>
      ) : null}
      <ConfirmButton
        label={confirmLabel(choice.level, count, saving)}
        disabled={!ready || saving}
        onPress={finish}
      />
      {choice.firstRun ? null : <CancelButton />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: CONTENT_PADDING,
    gap: 16,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
  },
  intro: {
    fontSize: 15,
    lineHeight: 21,
  },
  heading: {
    fontSize: 17,
    fontWeight: '600',
  },
  range: {
    gap: 12,
  },
  estimate: {
    fontSize: 15,
  },
  button: {
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  disabled: {
    opacity: 0.5,
  },
  cancel: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  cancelText: {
    fontSize: 16,
    fontWeight: '600',
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
});
