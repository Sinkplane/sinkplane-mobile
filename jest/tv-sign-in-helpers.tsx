/** Shared by the TvSignInPrompt suites (alias `@test/tv-sign-in-helpers`). */
import { screen, waitFor } from '@testing-library/react-native';

export const OLD_SIGN_IN_URL =
  'https://auth.floatplane.com/realms/floatplane/device?user_code=OLDC-ODEX';
export const SIGN_IN_URL =
  'https://auth.floatplane.com/realms/floatplane/device?user_code=MKCB-YRWE';

export const title = (): ReturnType<typeof screen.getByTestId> =>
  screen.getByTestId('tv-sign-in-title');

export async function askFor(name: string): Promise<void> {
  await waitFor(() => {
    expect(title()).toHaveTextContent(`Sign in to ${name}?`);
  });
}
