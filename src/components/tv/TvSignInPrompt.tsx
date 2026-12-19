import { useEffect, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';

import { DownloadSheetFrame } from '@/components/downloads/DownloadQualitySheet';
import { SheetRow } from '@/components/downloads/SheetRow';
import { tvStatusQuery } from '@/components/tv/use-tv-statuses';
import {
  useTvSignInPrompt,
  type TvSignInPrompt as Prompt,
  type TvSignInView,
} from '@/components/tv/use-tv-sign-in-prompt';
import { useThemeColor } from '@/shared';
import type { LanTv } from '@/utils/tv/lan-tvs';

/** While the user approves the code in the browser, the TV is asked this often whether it's in. */
const APPROVAL_POLL_MS = 3000;

type ShownView = Exclude<TvSignInView, { kind: 'none' }>;

/** Calls `onApproved` once the TV reports it is signed in. */
function ApprovalWatcher({
  tv,
  onApproved,
}: Readonly<{ tv: LanTv; onApproved: () => void }>): null {
  const { data } = useQuery(tvStatusQuery(tv, APPROVAL_POLL_MS));
  const signedIn = data?.signedIn === true;
  useEffect(() => {
    if (signedIn) {
      onApproved();
    }
  }, [signedIn, onApproved]);
  return null;
}

/** The sheet's title and message for each step. */
export function promptCopy(view: ShownView): { title: string; message: string } {
  const { name } = view.tv;
  switch (view.kind) {
    case 'ask':
      return {
        title: `Sign in to ${name}?`,
        message: `${name} is on this Wi-Fi network and signed out. Check that it shows the code ${view.userCode}, then approve it with your Floatplane account.`,
      };
    case 'waiting':
      return {
        title: `Signing in ${name}…`,
        message: `Approve the code ${view.userCode} on the Floatplane page. This updates once your TV is signed in.`,
      };
    default:
      return {
        title: `${name} is signed in`,
        message: `Long-press a video to play it on ${name}.`,
      };
  }
}

function PromptActions({
  view,
  prompt,
}: Readonly<{ view: ShownView; prompt: Prompt }>): ReactElement {
  if (view.kind === 'done') {
    return <SheetRow testID="tv-sign-in-done" label="Done" onPress={prompt.dismiss} />;
  }
  const signInLabel = view.kind === 'ask' ? 'Sign in' : 'Open the sign-in page again';
  return (
    <>
      <SheetRow
        testID="tv-sign-in-start"
        label={prompt.checking ? 'Checking the TV…' : signInLabel}
        onPress={prompt.checking ? undefined : prompt.signIn}
      />
      <SheetRow
        testID="tv-sign-in-dismiss"
        label={view.kind === 'ask' ? 'Not now' : 'Cancel'}
        onPress={prompt.dismiss}
      />
    </>
  );
}

function PromptContent({
  view,
  prompt,
}: Readonly<{ view: ShownView; prompt: Prompt }>): ReactElement {
  const textColor = useThemeColor({}, 'text');
  const mutedColor = useThemeColor({}, 'icon');
  const { title, message } = promptCopy(view);
  return (
    <>
      <View style={styles.header}>
        <Text testID="tv-sign-in-title" style={[styles.title, { color: textColor }]}>
          {title}
        </Text>
        <Text testID="tv-sign-in-message" style={[styles.message, { color: mutedColor }]}>
          {message}
        </Text>
        {prompt.failed ? (
          <Text testID="tv-sign-in-error" style={[styles.message, { color: mutedColor }]}>
            {`Couldn't get a sign-in code from ${view.tv.name}. Try again.`}
          </Text>
        ) : null}
        {prompt.codeChanged ? (
          <Text testID="tv-sign-in-code-changed" style={[styles.message, { color: textColor }]}>
            {`${view.tv.name} has a new code. Check that the TV shows it, then try again.`}
          </Text>
        ) : null}
      </View>
      <PromptActions view={view} prompt={prompt} />
      {view.kind === 'waiting' ? (
        <ApprovalWatcher tv={view.tv} onApproved={prompt.approved} />
      ) : null}
    </>
  );
}

/**
 * Offers to sign in a signed-out Sinkplane TV on the same Wi-Fi network: the user approves the
 * code the TV shows on Floatplane's device sign-in page, and the TV signs itself in.
 */
export function TvSignInPrompt(): ReactElement {
  const prompt = useTvSignInPrompt();
  const { view } = prompt;
  return (
    <DownloadSheetFrame
      visible={view.kind !== 'none'}
      onClose={prompt.dismiss}
      testID="tv-sign-in-sheet"
      closeLabel="Not now"
    >
      {view.kind === 'none' ? null : <PromptContent view={view} prompt={prompt} />}
    </DownloadSheetFrame>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 20,
    paddingBottom: 8,
    gap: 6,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
  },
  message: {
    fontSize: 14,
    lineHeight: 19,
  },
});
