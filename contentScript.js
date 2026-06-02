// contentScript.js - 注入网页，负责录屏
(function() {
  let stopFn = null;
  let events = [];
  let isRecording = false;

  // 跨页录制相关变量
  let isCrossPageRecording = false;
  let recordingWindowId = 0;
  let eventSyncTimer = null;
  let eventBuffer = [];
  let pageStartTime = 0;
  let hasCreatedSnapshot = false; // 是否已创建初始快照
  let currentSnapshotId = null; // 当前页面快照ID
  let isSyncingEvents = false; // 防止创建快照和追加事件并发导致覆盖

  // 监听来自 popup 的消息
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    const action = request.type || request.action;

    console.log('[Content Script] 收到消息:', action);

    switch (action) {
      case 'PING':
        sendResponse({ pong: true });
        break;

      case 'START_RECORDING':
        if (request.recordingMode === 'crossPage' || request.continueSession) {
          // 跨页录制模式
          startCrossPageRecording(request.windowId);
          sendResponse({ success: true });
        } else {
          // 单页录制模式（原有逻辑）
          startRecording();
          sendResponse({ success: true });
        }
        break;

      case 'STOP_RECORDING':
        stopRecording().then(() => {
          sendResponse({ success: true, eventCount: events.length });
        }).catch(error => {
          console.error('[Content Script] 停止录制失败:', error);
          sendResponse({ success: false, eventCount: events.length, error: error.message });
        });
        break;

      case 'STOP_RECORDING_AND_SAVE':
        stopRecordingAndSaveToIndexedDB().then(() => {
          sendResponse({ success: true, eventCount: events.length });
        }).catch(error => {
          console.error('[Content Script] 停止并保存失败:', error);
          sendResponse({ success: false, eventCount: events.length, error: error.message });
        });
        break;

      case 'GET_RECORDING_STATUS':
        sendResponse({ isRecording, eventCount: events.length });
        break;

      case 'CLEAR_RECORDING':
        clearRecording();
        sendResponse({ success: true });
        break;

      case 'SAVE_RECORDING':
        saveRecording(request.data);
        sendResponse({ success: true });
        break;

      default:
        break;
    }
    return true;
  });

  // 开始录制（单页模式）
  function startRecording() {
    if (isRecording) return;

    if (typeof rrweb === 'undefined') {
      console.error('rrweb 未加载');
      return;
    }

    events = [];

    console.log('=== 开始单页录制 ===');
    console.log('页面尺寸:', {
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      clientWidth: document.documentElement.clientWidth,
      clientHeight: document.documentElement.clientHeight,
      bodyScrollWidth: document.body.scrollWidth,
      bodyScrollHeight: document.body.scrollHeight
    });

    stopFn = rrweb.record({
      emit(event) {
        events.push(event);

        // 输出前几个事件用于调试
        if (events.length <= 5) {
          console.log(`事件 ${events.length}:`, {
            type: event.type,
            timestamp: event.timestamp,
            data: event.data
          });
        }
      },
      recordCanvas: true,
      recordCrossOriginIframes: true,
      collectFonts: true,
      // 使用默认配置
      recordAfter: 'load',
      packFn: false,
    });

    isRecording = true;
  }

  // 开始跨页录制
  function startCrossPageRecording(windowId) {
    if (isRecording) {
      console.warn('[Content Script] 已经在录制中');
      return;
    }

    if (typeof rrweb === 'undefined') {
      console.error('rrweb 未加载');
      return;
    }

    isCrossPageRecording = true;
    recordingWindowId = windowId;
    pageStartTime = Date.now();
    events = [];
    eventBuffer = [];
    hasCreatedSnapshot = false; // 重置快照标志
    currentSnapshotId = null;
    isSyncingEvents = false;

    console.log('=== 开始跨页录制 ===');
    console.log('窗口ID:', windowId);
    console.log('页面URL:', window.location.href);
    console.log('页面尺寸:', {
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      clientWidth: document.documentElement.clientWidth,
      clientHeight: document.documentElement.clientHeight
    });

    stopFn = rrweb.record({
      emit(event) {
        events.push(event);
        eventBuffer.push(event);

        // 每100个事件或2秒同步一次，减少页面卸载时的数据丢失窗口
        if (eventBuffer.length >= 100) {
          syncEventsToIndexedDB();
        }
      },
      recordCanvas: true,
      recordCrossOriginIframes: true,
      collectFonts: true,
      recordAfter: 'load',
      packFn: false,
    });

    isRecording = true;

    // 定时同步（每2秒）
    eventSyncTimer = setInterval(() => {
      if (eventBuffer.length > 0) {
        syncEventsToIndexedDB();
      }
    }, 2000);

    // 页面卸载保护
    window.addEventListener('beforeunload', handlePageUnload);
    window.addEventListener('pagehide', handlePageUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  // 同步事件到 IndexedDB（通过 background.js 中转）
  function syncEventsToIndexedDB(force = false) {
    if (eventBuffer.length === 0) return;
    if (isSyncingEvents) return;

    const eventsToSync = eventBuffer.slice();
    eventBuffer = [];
    isSyncingEvents = true;

    console.log('[Content Script] 同步事件到 IndexedDB:', eventsToSync.length, '已创建快照:', hasCreatedSnapshot, 'snapshotId:', currentSnapshotId);

    // 通过 background.js 中转访问 IndexedDB
    // 注意：Tab ID 会在 background.js 中通过 sender.tab.id 自动获取
    chrome.runtime.sendMessage({
      type: 'SAVE_EVENTS_TO_INDEXEDDB',
      windowId: recordingWindowId,
      url: window.location.href,
      title: document.title,
      events: eventsToSync,
      isAppend: hasCreatedSnapshot,  // 第一次创建新快照，后续追加
      snapshotId: currentSnapshotId,
      startTime: pageStartTime
    }).then(response => {
      if (response && response.success) {
        hasCreatedSnapshot = true; // 标记已创建快照
        currentSnapshotId = response.snapshotId || currentSnapshotId;
        console.log('[Content Script] 事件同步成功, snapshotId:', response.snapshotId);
      } else {
        console.error('[Content Script] 事件同步失败:', response?.error);
        eventBuffer = eventsToSync.concat(eventBuffer);
      }
    }).catch(error => {
      console.error('[Content Script] 事件同步异常:', error);
      eventBuffer = eventsToSync.concat(eventBuffer);
    }).finally(() => {
      isSyncingEvents = false;
      if (eventBuffer.length > 0) {
        syncEventsToIndexedDB(force);
      }
    });
  }

  function flushEventsToIndexedDB() {
    if (isSyncingEvents) {
      return new Promise(resolve => setTimeout(resolve, 100)).then(() => flushEventsToIndexedDB());
    }
    if (eventBuffer.length === 0) return Promise.resolve();

    const eventsToSync = eventBuffer.slice();
    eventBuffer = [];
    isSyncingEvents = true;

    console.log('[Content Script] flush 事件到 IndexedDB:', eventsToSync.length, '已创建快照:', hasCreatedSnapshot, 'snapshotId:', currentSnapshotId);

    return chrome.runtime.sendMessage({
      type: 'SAVE_EVENTS_TO_INDEXEDDB',
      windowId: recordingWindowId,
      url: window.location.href,
      title: document.title,
      events: eventsToSync,
      isAppend: hasCreatedSnapshot,
      snapshotId: currentSnapshotId,
      startTime: pageStartTime
    }).then(response => {
      if (response && response.success) {
        hasCreatedSnapshot = true;
        currentSnapshotId = response.snapshotId || currentSnapshotId;
        console.log('[Content Script] flush 成功, snapshotId:', currentSnapshotId);
      } else {
        eventBuffer = eventsToSync.concat(eventBuffer);
        throw new Error(response?.error || 'flush 失败');
      }
    }).catch(error => {
      eventBuffer = eventsToSync.concat(eventBuffer);
      console.error('[Content Script] flush 异常:', error);
      throw error;
    }).finally(() => {
      isSyncingEvents = false;
    });
  }

  function resetCrossPageState() {
    isRecording = false;
    isCrossPageRecording = false;
    recordingWindowId = 0;
    eventBuffer = [];
    pageStartTime = 0;
    currentSnapshotId = null;
    hasCreatedSnapshot = false;
    isSyncingEvents = false;
  }

  // 页面卸载处理
  function handlePageUnload() {
    if (eventBuffer.length > 0) {
      console.log('[Content Script] 页面即将卸载，快速同步事件');
      syncEventsToIndexedDB(true);
    }
  }

  function handleVisibilityChange() {
    if (document.visibilityState === 'hidden' && eventBuffer.length > 0) {
      console.log('[Content Script] 页面隐藏，快速同步事件');
      syncEventsToIndexedDB(true);
    }
  }

  // 停止录制并保存到 IndexedDB（返回 Promise，保存完成后 resolve）
  function stopRecordingAndSaveToIndexedDB() {
    // 即使 isCrossPageRecording 为 false，也尝试保存数据
    // 因为在页面切换时，旧页面可能已经丢失了状态
    if (!isRecording) {
      console.warn('[Content Script] 没有在录制，跳过保存');
      return Promise.resolve();
    }

    console.log('[Content Script] 停止并保存录制, 跨页模式:', isCrossPageRecording);

    // 保存当前录制信息（重置前）
    const saveWindowId = recordingWindowId;
    const savePageStartTime = pageStartTime;

    // 停止录制
    if (stopFn) {
      stopFn();
      stopFn = null;
    }

    // 清除定时器
    if (eventSyncTimer) {
      clearInterval(eventSyncTimer);
      eventSyncTimer = null;
    }

    // 移除页面卸载监听
    window.removeEventListener('beforeunload', handlePageUnload);
    window.removeEventListener('pagehide', handlePageUnload);
    document.removeEventListener('visibilitychange', handleVisibilityChange);

    console.log('[Content Script] 停止时 flush 未同步事件, windowId:', saveWindowId, '待同步事件数:', eventBuffer.length);

    // 停止时只补发未同步 buffer，避免全量覆盖或重复保存
    return flushEventsToIndexedDB().then(() => {
      console.log('[Content Script] 停止 flush 完成, snapshotId:', currentSnapshotId);
    }).catch(error => {
      console.error('[Content Script] 停止 flush 异常:', error);
    }).finally(() => {
      resetCrossPageState();
    });
  }

  // 停止录制（单页模式，保存到 IndexedDB，返回 Promise）
  function stopRecording() {
    if (!isRecording || !stopFn) return Promise.resolve();

    stopFn();
    stopFn = null;
    isRecording = false;

    console.log(`录制完成，共 ${events.length} 个事件`);

    // 通过 background.js 保存到 IndexedDB 并等待完成
    return chrome.runtime.sendMessage({
      type: 'SAVE_EVENTS_TO_INDEXEDDB',
      windowId: 0,
      url: window.location.href,
      title: document.title,
      events: events,
      isAppend: false,
      startTime: Date.now()
    }).then(response => {
      if (response && response.success) {
        console.log('[Content Script] 单页录制已保存到 IndexedDB, snapshotId:', response.snapshotId);
      } else {
        console.error('[Content Script] 保存失败:', response?.error);
      }
    }).catch(error => {
      console.error('[Content Script] 保存异常:', error);
    });
  }

  // 清除录制
  function clearRecording() {
    events = [];
  }

  // 保存录制
  function saveRecording(data) {
    const blob = new Blob([JSON.stringify(events)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `recording-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  console.log('RRWeb Content Script 已加载');
})();
