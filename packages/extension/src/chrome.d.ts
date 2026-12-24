// Minimal, strict ambient Manifest V3 Chrome Extension API declarations
// (zero external @types/chrome dependency).

declare namespace chrome {
  namespace events {
    interface Event<T extends (...args: never[]) => unknown> {
      addListener(callback: T): void;
      removeListener(callback: T): void;
      hasListener(callback: T): boolean;
    }
  }

  namespace runtime {
    interface LastError {
      message?: string;
    }

    interface Manifest {
      manifest_version: number;
      name: string;
      version: string;
      description?: string;
    }

    interface MessageSender {
      tab?: chrome.tabs.Tab;
      frameId?: number;
      id?: string;
      url?: string;
      origin?: string;
    }

    interface InstalledDetails {
      reason: 'install' | 'update' | 'chrome_update' | 'shared_module_update';
      previousVersion?: string;
    }

    const id: string | undefined;
    const lastError: LastError | undefined;

    function getManifest(): Manifest;
    function getURL(path: string): string;
    function sendMessage<TResponse = unknown>(message: unknown): Promise<TResponse>;

    const onMessage: chrome.events.Event<
      (
        message: unknown,
        sender: MessageSender,
        sendResponse: (response?: unknown) => void,
      ) => boolean | void
    >;
    const onInstalled: chrome.events.Event<(details: InstalledDetails) => void>;
    const onStartup: chrome.events.Event<() => void>;
  }

  namespace tabs {
    interface Tab {
      id?: number;
      windowId: number;
      index: number;
      active: boolean;
      highlighted: boolean;
      pinned: boolean;
      url?: string;
      pendingUrl?: string;
      title?: string;
      status?: 'unloaded' | 'loading' | 'complete';
      lastAccessed?: number;
    }

    interface QueryInfo {
      active?: boolean;
      currentWindow?: boolean;
      lastFocusedWindow?: boolean;
      windowId?: number;
      url?: string | string[];
      status?: 'unloaded' | 'loading' | 'complete';
    }

    interface UpdateProperties {
      active?: boolean;
      highlighted?: boolean;
      pinned?: boolean;
      url?: string;
    }

    interface CreateProperties {
      url?: string;
      active?: boolean;
      windowId?: number;
    }

    interface TabChangeInfo {
      status?: 'unloaded' | 'loading' | 'complete';
      url?: string;
      title?: string;
      pinned?: boolean;
    }

    interface TabRemoveInfo {
      windowId: number;
      isWindowClosing: boolean;
    }

    interface TabActiveInfo {
      tabId: number;
      windowId: number;
    }

    function query(queryInfo: QueryInfo): Promise<Tab[]>;
    function get(tabId: number): Promise<Tab>;
    function update(tabId: number, updateProperties: UpdateProperties): Promise<Tab | undefined>;
    function create(createProperties: CreateProperties): Promise<Tab>;
    function sendMessage<TResponse = unknown>(tabId: number, message: unknown): Promise<TResponse>;

    const onRemoved: chrome.events.Event<
      (tabId: number, removeInfo: TabRemoveInfo) => void
    >;
    const onUpdated: chrome.events.Event<
      (tabId: number, changeInfo: TabChangeInfo, tab: Tab) => void
    >;
    const onActivated: chrome.events.Event<(activeInfo: TabActiveInfo) => void>;
  }

  namespace windows {
    interface Window {
      id?: number;
      focused: boolean;
    }

    interface UpdateInfo {
      focused?: boolean;
      drawAttention?: boolean;
    }

    function update(windowId: number, updateInfo: UpdateInfo): Promise<Window>;
  }

  namespace storage {
    interface StorageChange {
      oldValue?: unknown;
      newValue?: unknown;
    }

    interface StorageArea {
      get(
        keys?: string | string[] | Record<string, unknown> | null,
      ): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
      remove(keys: string | string[]): Promise<void>;
      clear(): Promise<void>;
    }

    const local: StorageArea;
    const session: StorageArea;

    const onChanged: chrome.events.Event<
      (changes: Record<string, StorageChange>, areaName: string) => void
    >;
  }

  namespace alarms {
    interface Alarm {
      name: string;
      scheduledTime: number;
      periodInMinutes?: number;
    }

    interface AlarmCreateInfo {
      when?: number;
      delayInMinutes?: number;
      periodInMinutes?: number;
    }

    function create(name: string, alarmInfo: AlarmCreateInfo): Promise<void>;
    function get(name: string): Promise<Alarm | undefined>;
    function clear(name: string): Promise<boolean>;

    const onAlarm: chrome.events.Event<(alarm: Alarm) => void>;
  }

  namespace action {
    interface BadgeTextDetails {
      text?: string;
      tabId?: number;
    }

    interface BadgeColorDetails {
      color: string | [number, number, number, number];
      tabId?: number;
    }

    interface TitleDetails {
      title: string;
      tabId?: number;
    }

    function setBadgeText(details: BadgeTextDetails): Promise<void>;
    function setBadgeBackgroundColor(details: BadgeColorDetails): Promise<void>;
    const setBadgeTextColor:
      | ((details: BadgeColorDetails) => Promise<void>)
      | undefined;
    function setTitle(details: TitleDetails): Promise<void>;
  }

  namespace sidePanel {
    interface OpenOptions {
      tabId?: number;
      windowId?: number;
    }

    interface PanelBehavior {
      openPanelOnActionClick?: boolean;
    }

    function open(options: OpenOptions): Promise<void>;
    function setPanelBehavior(behavior: PanelBehavior): Promise<void>;
  }

  namespace scripting {
    interface InjectionTarget {
      tabId: number;
      allFrames?: boolean;
      frameIds?: number[];
    }

    interface ScriptInjection {
      target: InjectionTarget;
      files?: string[];
    }

    interface InjectionResult<T = unknown> {
      frameId: number;
      result?: T;
    }

    function executeScript<T = unknown>(
      injection: ScriptInjection,
    ): Promise<InjectionResult<T>[]>;
  }
}
