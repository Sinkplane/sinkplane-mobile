import { useCallback, useState, type Dispatch, type SetStateAction } from 'react';
import { Platform } from 'react-native';
import { usePathname } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { isPlayerRoute } from '@/components/player/MiniPlayer';
import { useLanTvs } from '@/components/tv/LanTvs';
import { tvStatusQuery, useTvStatuses } from '@/components/tv/use-tv-statuses';
import { deviceVerificationUrl } from '@/shared';
import { logError } from '@/utils/log';
import type { LanTv } from '@/utils/tv/lan-tvs';
import { TvRequestError } from '@/utils/tv/tv-request';

/** How often the TVs not yet asked about are checked for a sign-in code (it changes every 10 min). */
const PROMPT_REFRESH_MS = 30_000;

/** What the sign-in sheet shows. */
export type TvSignInView =
  | { readonly kind: 'none' }
  | { readonly kind: 'ask'; readonly tv: LanTv; readonly userCode: string }
  | { readonly kind: 'waiting'; readonly tv: LanTv; readonly userCode: string }
  | { readonly kind: 'done'; readonly tv: LanTv };

export interface TvSignInPrompt {
  readonly view: TvSignInView;
  /** Opens Floatplane's device sign-in page with the TV's current code (asked for again first). */
  readonly signIn: () => void;
  /** The TV reported it is signed in (while waiting): the sign-in page closes. */
  readonly approved: () => void;
  /** Not now / Cancel / Done: this TV isn't asked about again until the next launch. */
  readonly dismiss: () => void;
  readonly checking: boolean;
  /** The last sign-in attempt couldn't get a code from the TV. */
  readonly failed: boolean;
  /** The TV answered with a different code than the sheet showed: nothing opened, check it first. */
  readonly codeChanged: boolean;
}

/** The TV being signed in: its code while waiting for the approval, `null` once it is signed in. */
interface SigningIn {
  readonly tv: LanTv;
  readonly userCode: string | null;
}

/** The TV's code right now (it may have changed since the last check); `null` if it is signed in. */
async function freshSignInCode(queryClient: QueryClient, tv: LanTv): Promise<string | null> {
  const status = await queryClient.query({ ...tvStatusQuery(tv, false), staleTime: 0 });
  if (status.signedIn) {
    return null;
  }
  if (status.signIn === null) {
    // Between two codes: the TV is fetching a new one.
    throw new TvRequestError('bad-response');
  }
  return status.signIn.userCode;
}

function openSignInPage(userCode: string): void {
  WebBrowser.openBrowserAsync(deviceVerificationUrl(userCode)).catch((error: unknown) => {
    logError('[TV] Could not open the sign-in page:', error);
  });
}

function closeSignInPage(): void {
  // iOS only: Android's module has no dismissBrowser (the Custom Tab is a task the user leaves).
  if (Platform.OS === 'ios') {
    WebBrowser.dismissBrowser().catch(() => undefined);
  }
}

/** A signed-out TV showing a code, among the TVs not dismissed since launch. */
function useSignedOutTv(
  dismissed: ReadonlySet<string>,
): Extract<TvSignInView, { kind: 'ask' }> | undefined {
  const tvs = useLanTvs().filter((tv) => !dismissed.has(tv.id));
  const found = useTvStatuses(tvs, PROMPT_REFRESH_MS).find(({ status }) => status.signIn !== null);
  const code = found?.status.signIn?.userCode;
  return found === undefined || code === undefined
    ? undefined
    : { kind: 'ask', tv: found.tv, userCode: code };
}

function viewOf(
  signingIn: SigningIn | undefined,
  candidate: TvSignInView | undefined,
  onPlayerPage: boolean,
): TvSignInView {
  if (signingIn !== undefined) {
    const { tv, userCode } = signingIn;
    return userCode === null ? { kind: 'done', tv } : { kind: 'waiting', tv, userCode };
  }
  // Not over a playing video: the question waits for the user to leave the player.
  return candidate === undefined || onPlayerPage ? { kind: 'none' } : candidate;
}

/** A sign-in the user started: the TV, and the code the sheet showed when they agreed. */
interface Attempt {
  readonly tv: LanTv;
  readonly shownCode: string;
}

type SetSigningIn = Dispatch<SetStateAction<SigningIn | undefined>>;

/**
 * The TV's current code arrived. Only the code the user checked against the TV's screen opens the
 * sign-in page: a different one (the TV moved on, or another device answers in its place) is shown
 * for them to check first.
 */
function onFreshCode(attempt: Attempt, userCode: string | null, setSigningIn: SetSigningIn): void {
  if (userCode !== null && userCode !== attempt.shownCode) {
    setSigningIn((previous) => (previous === undefined ? undefined : { tv: attempt.tv, userCode }));
    return;
  }
  setSigningIn({ tv: attempt.tv, userCode });
  if (userCode !== null) {
    openSignInPage(userCode);
  }
}

/** Asks the TV for its code, then opens the sign-in page. */
function useSignInAttempt(setSigningIn: SetSigningIn) {
  const queryClient = useQueryClient();
  const start = useMutation({
    mutationFn: ({ tv }: Attempt) => freshSignInCode(queryClient, tv),
  });
  return {
    begin: (attempt: Attempt): void => {
      // A callback given to mutate() (unlike useMutation's own) is dropped by reset() and on
      // unmount: an answer arriving after Not now, Cancel or sign-out opens nothing.
      start.mutate(attempt, {
        onSuccess: (userCode) => {
          onFreshCode(attempt, userCode, setSigningIn);
        },
      });
    },
    reset: start.reset,
    checking: start.isPending,
    failed: start.isError,
    codeChanged: start.isSuccess && start.data !== null && start.data !== start.variables.shownCode,
  };
}

/** The Wi-Fi sign-in prompt (like YouTube's for a TV): ask, wait for the approval, confirm. */
export function useTvSignInPrompt(): TvSignInPrompt {
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [signingIn, setSigningIn] = useState<SigningIn>();
  const view = viewOf(signingIn, useSignedOutTv(dismissed), isPlayerRoute(usePathname()));
  const attempt = useSignInAttempt(setSigningIn);
  const approved = useCallback(() => {
    setSigningIn((previous) =>
      previous === undefined ? undefined : { ...previous, userCode: null },
    );
    closeSignInPage();
  }, []);
  return {
    view,
    signIn: () => {
      if (view.kind === 'ask' || view.kind === 'waiting') {
        attempt.begin({ tv: view.tv, shownCode: view.userCode });
      }
    },
    approved,
    dismiss: () => {
      if (view.kind !== 'none') {
        setDismissed((previous) => new Set(previous).add(view.tv.id));
      }
      setSigningIn(undefined);
      attempt.reset();
    },
    checking: attempt.checking,
    failed: attempt.failed,
    codeChanged: attempt.codeChanged,
  };
}
