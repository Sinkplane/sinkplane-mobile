import type { ReactElement } from 'react';

import { FeedControls } from '@/components/videos/FeedControls';
import type { FeedState } from '@/components/videos/use-feed-state';
import type { Creator } from '@/shared';

/** The list's controls (creator, channel, sort, search), bound to its state. */
export function FeedStateControls({
  creators,
  state,
}: Readonly<{ creators: Creator[]; state: FeedState }>): ReactElement {
  const { selection, search } = state;
  return (
    <FeedControls
      creators={creators}
      selectedCreator={selection.selectedCreator}
      selectedCreatorId={selection.selectedCreatorId}
      channelId={selection.channelId}
      sort={state.sort}
      searchOpen={search.searchOpen}
      searchInput={search.searchInput}
      onSelectCreator={selection.selectCreator}
      onChannelChange={selection.setSelectedChannelId}
      onSortChange={state.setSort}
      onSearchToggle={search.toggleSearch}
      onSearchInputChange={search.setSearchInput}
    />
  );
}
