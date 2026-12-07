import { useCallback, useMemo, useState } from 'react';

import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { AssDass, useSession, type Creator } from '@/shared';

const SEARCH_DEBOUNCE_MS = 300;

interface FeedSearch {
  /** The debounced, trimmed query; undefined when empty. */
  readonly search: string | undefined;
  readonly searchOpen: boolean;
  readonly searchInput: string;
  readonly setSearchInput: (input: string) => void;
  readonly toggleSearch: () => void;
}

interface FeedSelection {
  readonly selectedCreatorId: string | undefined;
  readonly selectedCreator: Creator | undefined;
  readonly channelId: string | undefined;
  readonly creatorIds: string[];
  readonly selectCreator: (creatorId: string | undefined) => void;
  readonly setSelectedChannelId: (channelId: string | undefined) => void;
}

export interface FeedState {
  readonly sort: AssDass;
  readonly setSort: (sort: AssDass) => void;
  readonly search: FeedSearch;
  readonly selection: FeedSelection;
}

/** The search toggle + field state; the query is debounced, trimmed, and undefined when empty. */
function useFeedSearch(): FeedSearch {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const debouncedInput = useDebouncedValue(searchInput, SEARCH_DEBOUNCE_MS);
  const trimmed = debouncedInput.trim();
  const search = trimmed === '' ? undefined : trimmed;

  const toggleSearch = useCallback(() => {
    if (searchOpen) {
      setSearchOpen(false);
      setSearchInput('');
    } else {
      setSearchOpen(true);
    }
  }, [searchOpen]);

  return { search, searchOpen, searchInput, setSearchInput, toggleSearch };
}

function channelOf(
  creator: Creator | undefined,
  channelId: string | undefined,
): string | undefined {
  return creator?.channels.some((channel) => channel.id === channelId) === true
    ? channelId
    : undefined;
}

/**
 * Which creator (or "All Subscriptions") and channel the feed shows. Switching subscription narrows
 * the feed to that creator and makes it the session's active subscription; picking "All
 * Subscriptions" only widens the feed again.
 */
function useFeedSelection(creators: readonly Creator[] | undefined): FeedSelection {
  const { subscriptions, setSubscription, setCreator } = useSession();
  const [selectedCreatorId, setSelectedCreatorId] = useState<string>();
  const [selectedChannelId, setSelectedChannelId] = useState<string>();

  // Fall back to all when the selection no longer belongs to a subscribed creator.
  const selectedCreator = creators?.find((creator) => creator.id === selectedCreatorId);
  const channelId = channelOf(selectedCreator, selectedChannelId);
  const creatorIds = useMemo(
    () => (selectedCreator ? [selectedCreator.id] : (creators ?? []).map((creator) => creator.id)),
    [selectedCreator, creators],
  );

  const selectCreator = useCallback(
    (creatorId: string | undefined) => {
      setSelectedCreatorId(creatorId);
      setSelectedChannelId(undefined);
      const creator = creators?.find((candidate) => candidate.id === creatorId);
      if (creatorId === undefined || creator === undefined) {
        return;
      }
      setCreator(creator);
      const subscription = subscriptions?.find((candidate) => candidate.creator === creator.id);
      if (subscription) {
        setSubscription(subscription);
      }
    },
    [creators, subscriptions, setCreator, setSubscription],
  );

  return {
    selectedCreatorId,
    selectedCreator,
    channelId,
    creatorIds,
    selectCreator,
    setSelectedChannelId,
  };
}

/** The list's controls: sort order, search, and which creator / channel it shows. */
export function useFeedState(creators: readonly Creator[] | undefined): FeedState {
  const [sort, setSort] = useState(AssDass.DESC);
  return { sort, setSort, search: useFeedSearch(), selection: useFeedSelection(creators) };
}
