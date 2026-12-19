import { items as secureStoreItems } from '@test/mocks/expo-secure-store';
import { resetMockVideoPlayerState } from '@test/mocks/expo-video';
import { mockNotifications } from '@test/mocks/expo-notifications';
import { mockTaskManager } from '@test/mocks/expo-task-manager';
import { mockBackgroundTask } from '@test/mocks/expo-background-task';
import { mockFoldPosture } from '@test/mocks/fold-posture';
import { resetTestWindow } from '@test/window-size';
import { mockFileSystem } from '@test/mocks/expo-file-system';
import { mockMediaLibrary } from '@test/mocks/expo-media-library';
import { mockNetwork } from '@test/mocks/expo-network';
import { mockSqlite } from '@test/mocks/expo-sqlite';
import { mockLan } from '@test/mocks/lan';
import { mockWebBrowser } from '@test/mocks/expo-web-browser';
import type * as TcpSocketMock from '@test/mocks/react-native-tcp-socket';

// Downloads: in-memory file system + photo library (see the mocks for the drivable state).
jest.mock('expo-file-system', () => jest.requireActual<object>('@test/mocks/expo-file-system'));
jest.mock('expo-media-library', () => jest.requireActual<object>('@test/mocks/expo-media-library'));
// Network state: drive it with `mockNetwork.set(...)` (unknown until then, like the real module).
jest.mock('expo-network', () => jest.requireActual<object>('@test/mocks/expo-network'));
// Offline library: real SQL on Node's built-in SQLite, in memory (see the mock).
jest.mock('expo-sqlite', () => jest.requireActual<object>('@test/mocks/expo-sqlite'));
// Sinkplane TVs on a fake local network (`mockLan`): Bonjour scans and the TCP requests to them.
jest.mock('react-native-zeroconf', () =>
  jest.requireActual<object>('@test/mocks/react-native-zeroconf'),
);
jest.mock('react-native-tcp-socket', () => {
  const mock = jest.requireActual<typeof TcpSocketMock>('@test/mocks/react-native-tcp-socket');
  // Keys assigned by name: `__esModule` is not camelCase.
  const mockModule: Record<string, unknown> = { ...mock, default: mock.tcpSocket };
  mockModule['__esModule'] = true;
  return mockModule;
});
// In-app browser recorder (`mockWebBrowser`).
jest.mock('expo-web-browser', () => jest.requireActual<object>('@test/mocks/expo-web-browser'));

beforeEach(() => {
  secureStoreItems.clear();
  resetMockVideoPlayerState();
  mockNotifications.reset();
  mockTaskManager.reset();
  mockBackgroundTask.reset();
  mockFoldPosture.reset();
  mockFileSystem.reset();
  mockMediaLibrary.reset();
  mockNetwork.reset();
  mockSqlite.reset();
  mockLan.reset();
  mockWebBrowser.reset();
  resetTestWindow();
});
