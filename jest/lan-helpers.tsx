/** Renders UI under a react-query client and a scanning `LanTvsProvider` (alias `@test/lan-helpers`). */
import type { ReactElement } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { act, render } from '@testing-library/react-native';

import { LanTvsProvider } from '@/components/tv/LanTvs';
import { mockLan, type FakeTvOptions } from '@test/mocks/lan';
import { createQueryWrapper } from '@test/query-wrapper';

export async function renderWithLanTvs(
  ui: ReactElement,
  active = true,
): Promise<{
  client: QueryClient;
  rerender: (next: ReactElement, nextActive?: boolean) => Promise<void>;
}> {
  const { client, wrapper: Wrapper } = createQueryWrapper();
  const tree = (node: ReactElement, scanning: boolean) => (
    <Wrapper>
      <LanTvsProvider active={scanning}>{node}</LanTvsProvider>
    </Wrapper>
  );
  const view = await render(tree(ui, active));
  return {
    client,
    rerender: async (next, nextActive = active) => {
      await view.rerender(tree(next, nextActive));
    },
  };
}

/** Changes a TV on the fake network the way the world would: inside `act`, since scans see it. */
export async function updateTv(id: string, changes: FakeTvOptions): Promise<void> {
  await act(() => {
    mockLan.update(id, changes);
  });
}

/** Delivers the answers a `holdReplies` TV kept back, inside `act`. */
export async function releaseTv(id: string): Promise<void> {
  await act(async () => {
    mockLan.release(id);
    await Promise.resolve();
    await Promise.resolve();
  });
}

/** Lets in-flight TV exchanges and the query updates they cause land, inside `act`. */
export async function settleTvRequests(): Promise<void> {
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
}
