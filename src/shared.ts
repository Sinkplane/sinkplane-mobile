/**
 * Mobile-safe re-exports from @sinkplane/shared.
 *
 * NEVER import from the '@sinkplane/shared' barrel in this app: published versions
 * before 0.2.0 re-export the TV connection server (TCP + Bonjour + cookie manager),
 * which requires native modules this app does not include — the Metro bundle would
 * fail to resolve them. Import from the mobile-safe subpaths below, or add new ones
 * here (auth, storage, theme, content hooks, types and the companion protocol are
 * all safe).
 */
export { Colors } from '@sinkplane/shared/constants/colors';
export { useStorageState } from '@sinkplane/shared/storage/useStorageState';

export { SessionProvider, useSession } from '@sinkplane/shared/auth/auth.context';
export { authenticatedFetch, BROWSER_USER_AGENT } from '@sinkplane/shared/auth/apiClient';
export {
  FloatplaneApiError,
  checkFor2faLogin,
  getCaptchaInfo,
  loginWithPassword,
  logout,
  type LoginResponse,
} from '@sinkplane/shared/auth/passwordLogin';
export { fetchProfile } from '@sinkplane/shared/auth/useGetProfile';

export { ThemeProvider, useTheme, type ThemeMode } from '@sinkplane/shared/theme/theme.context';
export { useColorScheme } from '@sinkplane/shared/theme/useColorScheme';
export { useThemeColor } from '@sinkplane/shared/theme/useThemeColor';

export { AssDass } from '@sinkplane/shared/videos/useGetVideos';
export { useGetRelatedVideos } from '@sinkplane/shared/videos/useGetRelatedVideos';
export { useGetVideoProgress } from '@sinkplane/shared/videos/useGetVideoProgress';
export { useGetVideoPost } from '@sinkplane/shared/videos/useGetVideoPost';
export { useGetVideoDelivery } from '@sinkplane/shared/videos/useGetVideoDelivery';
export { useUpdateVideoProgress } from '@sinkplane/shared/videos/useUpdateVideoProgress';
export { useGetWatchHistoryInfinite } from '@sinkplane/shared/videos/useGetWatchHistory';

// The TV ↔ phone protocol (native-free): this app browses for Sinkplane TV and talks to it.
export {
  COMPANION_PROTOCOL_VERSION,
  COMPANION_SERVICE_PROTOCOL,
  COMPANION_SERVICE_TYPE,
  COMPANION_TXT_ID,
  COMPANION_TXT_VERSION,
  createLineReader,
  decodeCompanionRequest,
  decodeCompanionResponse,
  deviceVerificationUrl,
  encodeCompanionMessage,
  type CompanionErrorCode,
  type CompanionFeature,
  type CompanionRequest,
  type CompanionResponse,
  type TvStatus,
} from '@sinkplane/shared/companion/protocol';

export type { User } from '@sinkplane/shared/types/user.interface';
export type { Subscription } from '@sinkplane/shared/types/subscriptions.interface';
export type { Video } from '@sinkplane/shared/types/video.interface';
export type { VideoPost } from '@sinkplane/shared/types/video-post.interface';
export type { VideoDelivery } from '@sinkplane/shared/types/video-delivery.interface';
export type { ContentHistoryEntry } from '@sinkplane/shared/types/history.interface';
// The creator-list module intentionally collides with video.interface names (Creator, Channel);
// these are the session-side shapes returned by useSession().
export type { Channel, Creator, LiveStream } from '@sinkplane/shared/types/creator-list.interface';
