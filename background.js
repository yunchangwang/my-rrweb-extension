// background.js - 后台服务
// 处理插件生命周期和消息传递

// 导入 IndexedDB 存储模块
importScripts('indexeddb-storage.js');

var indexedDBStorage = null;

// 初始化 IndexedDB 存储
async function initIndexedDBStorage() {
  if (!indexedDBStorage) {
    indexedDBStorage = new IndexedDBStorage();
    await indexedDBStorage.open();
    console.log('[Background] IndexedDB 存储已初始化');
  }
  return indexedDBStorage;
}

chrome.runtime.onInstalled.addListener(() => {
  console.log('RRWeb Screen Recorder 已安装');
});

// 监听消息
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('[Background] 收到消息:', request.type || request.action);

  switch (request.type || request.action) {
    case 'GET_TAB_ID':
      sendResponse({ tabId: sender.tab.id });
      break;

    case 'GET_LATEST_SNAPSHOT':
      // 获取最新的单页录制快照（windowId=0）
      handleGetLatestSnapshot(request.windowId || 0).then(snapshot => {
        sendResponse({ success: true, snapshot });
      }).catch(error => {
        console.error('[Background] 获取最新快照失败:', error);
        sendResponse({ success: false, error: error.message });
      });
      return true; // 保持消息通道开启

    case 'DELETE_LATEST_SNAPSHOT':
      // 删除最新的单页录制快照（windowId=0）
      handleDeleteLatestSnapshot(request.windowId || 0).then(snapshotId => {
        sendResponse({ success: true, snapshotId });
      }).catch(error => {
        console.error('[Background] 删除最新快照失败:', error);
        sendResponse({ success: false, error: error.message });
      });
      return true;

    case 'SAVE_EVENTS_TO_INDEXEDDB':
      // 保存事件到 IndexedDB（跨页录制）
      handleSaveEvents(request, sender).then(result => {
        sendResponse({ success: true, snapshotId: result });
      }).catch(error => {
        console.error('[Background] 保存事件失败:', error);
        sendResponse({ success: false, error: error.message });
      });
      return true; // 保持消息通道开启以支持异步响应

    case 'GET_SNAPSHOTS_BY_WINDOW':
      // 获取窗口的所有快照
      handleGetSnapshots(request.windowId).then(snapshots => {
        sendResponse({ success: true, snapshots });
      }).catch(error => {
        console.error('[Background] 获取快照失败:', error);
        sendResponse({ success: false, error: error.message });
      });
      return true;

    case 'CLEAR_SNAPSHOTS_BY_WINDOW':
      // 清空窗口的所有快照
      handleClearSnapshots(request.windowId).then(count => {
        sendResponse({ success: true, count });
      }).catch(error => {
        console.error('[Background] 清空快照失败:', error);
        sendResponse({ success: false, error: error.message });
      });
      return true;

    case 'GET_WINDOW_RECORDING_STATUS':
      // 获取窗口的录制状态
      handleGetWindowStatus(request.windowId).then(status => {
        sendResponse({ success: true, status });
      }).catch(error => {
        console.error('[Background] 获取窗口状态失败:', error);
        sendResponse({ success: false, error: error.message });
      });
      return true;

    default:
      break;
  }

  return true;
});

// 处理保存事件到 IndexedDB
async function handleSaveEvents(request, sender) {
  const storage = await initIndexedDBStorage();

  // 从 sender.tab.id 获取正确的 Tab ID
  const tabId = sender.tab?.id || 0;
  const { windowId, url, title, events, isAppend, startTime, snapshotId } = request;

  console.log('[Background] 收到保存事件请求, Tab ID:', tabId, 'URL:', url);

  if (isAppend) {
    // 追加事件到现有快照
    if (!snapshotId) {
      throw new Error('追加事件缺少 snapshotId');
    }
    const appendedSnapshotId = await storage.appendEvents(snapshotId, events);
    console.log('[Background] 追加事件成功:', appendedSnapshotId, 'Tab ID:', tabId);
    return appendedSnapshotId;
  } else {
    // 保存新快照
    const snapshotId = await storage.savePageEvents(
      windowId,
      tabId,
      url,
      title,
      events,
      startTime || Date.now(),
      Date.now()
    );
    console.log('[Background] 保存事件成功:', snapshotId, 'Tab ID:', tabId, '事件数:', events.length);
    return snapshotId;
  }
}

// 处理获取窗口快照
async function handleGetSnapshots(windowId) {
  const storage = await initIndexedDBStorage();
  const snapshots = await storage.getSnapshotsByWindow(windowId);
  console.log('[Background] 获取窗口快照成功:', windowId, '数量:', snapshots.length);
  return snapshots;
}

// 处理清空窗口快照
async function handleClearSnapshots(windowId) {
  const storage = await initIndexedDBStorage();
  const count = await storage.clearSnapshotsByWindow(windowId);
  console.log('[Background] 清空窗口快照成功:', windowId, '删除:', count);
  return count;
}

// 处理获取窗口状态
async function handleGetWindowStatus(windowId) {
  const storage = await initIndexedDBStorage();
  const snapshots = await storage.getSnapshotsByWindow(windowId);

  return {
    snapshotCount: snapshots.length,
    totalEvents: snapshots.reduce((sum, s) => sum + s.eventCount, 0),
    lastRecordingTime: snapshots.length > 0
      ? Math.max(...snapshots.map(s => s.endTime))
      : null
  };
}

// 处理获取最新快照
async function handleGetLatestSnapshot(windowId) {
  const storage = await initIndexedDBStorage();
  const snapshots = await storage.getSnapshotsByWindow(windowId);
  // 按 startTime 降序，取最新一条
  snapshots.sort((a, b) => b.startTime - a.startTime);
  return snapshots.length > 0 ? snapshots[0] : null;
}

// 处理删除最新快照
async function handleDeleteLatestSnapshot(windowId) {
  const storage = await initIndexedDBStorage();
  const snapshots = await storage.getSnapshotsByWindow(windowId);
  snapshots.sort((a, b) => b.startTime - a.startTime);
  if (snapshots.length > 0) {
    await storage.deleteSnapshot(snapshots[0].id);
    console.log('[Background] 已删除最新快照:', snapshots[0].id);
    return snapshots[0].id;
  }
  return null;
}

// 监听标签页更新
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete') {
    // 可以在这里注入脚本或执行其他操作
  }
});
