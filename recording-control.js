// recording-control.js - 跨页录制控制面板逻辑

// 全局变量
var targetWindowId = 0;      // 锁定的窗口ID
var initialTabId = 0;        // 初始TabID（打开控制面板时的活动Tab）
var targetTabId = 0;         // 当前活动TabID
var recordingTabId = 0;      // 正在录制的TabID（独立于活动Tab）
var recordingTabInfo = null; // 正在录制的Tab信息缓存（url/title）
var isGloballyRecording = false;  // 全局录制状态
var isMigrating = false;     // 是否正在迁移（防重复）
var statusUpdateTimer = null;  // 状态更新定时器
var indexedDBStorage = null;  // IndexedDB 存储实例

// 从 URL 参数获取 windowId 和 initialTabId
function getUrlParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    windowId: parseInt(params.get('windowId')) || 0,
    initialTabId: parseInt(params.get('initialTabId')) || 0
  };
}

// 初始化
document.addEventListener('DOMContentLoaded', async () => {
  console.log('[Control Panel] 页面已加载');

  // 获取 URL 参数
  const params = getUrlParams();
  targetWindowId = params.windowId;
  initialTabId = params.initialTabId;
  targetTabId = params.initialTabId; // 初始时使用 initialTabId

  console.log('[Control Panel] 目标窗口:', targetWindowId, '初始Tab:', initialTabId);

  if (!targetWindowId) {
    alert('错误：缺少窗口ID参数');
    return;
  }

  // 初始化 IndexedDB 存储
  try {
    indexedDBStorage = new IndexedDBStorage();
    await indexedDBStorage.open();
    console.log('[Control Panel] IndexedDB 初始化成功');
  } catch (error) {
    console.error('[Control Panel] IndexedDB 初始化失败:', error);
    alert('IndexedDB 初始化失败: ' + error.message);
  }

  // 设置按钮事件监听
  setupButtonListeners();

  // 设置 Tab 跟踪
  setupTabTracking();

  // 开始状态更新轮询
  startStatusUpdate();

  // 更新页面列表
  updatePagesList();

  // 启动页面列表定时更新（每5秒更新一次）
  setInterval(updatePagesList, 5000);

  // 检查窗口中是否有可录制的网页
  checkAvailableWebPages();
});

// 设置按钮事件监听
function setupButtonListeners() {
  const startBtn = document.getElementById('startRecordingBtn');
  const stopBtn = document.getElementById('stopRecordingBtn');
  const replayBtn = document.getElementById('replayBtn');
  const importBtn = document.getElementById('importBtn');
  const importFileInput = document.getElementById('importFileInput');
  const exportBtn = document.getElementById('exportBtn');
  const clearBtn = document.getElementById('clearBtn');

  // 开始跨页录制
  startBtn.addEventListener('click', async () => {
    try {
      await startCrossPageRecording();
    } catch (error) {
      console.error('[Control Panel] 开始录制失败:', error);
      alert('开始录制失败: ' + error.message);
    }
  });

  // 停止并保存
  stopBtn.addEventListener('click', async () => {
    try {
      await stopCrossPageRecording();
    } catch (error) {
      console.error('[Control Panel] 停止录制失败:', error);
      alert('停止录制失败: ' + error.message);
    }
  });

  // 回放录制
  replayBtn.addEventListener('click', () => {
    chrome.tabs.create({
      url: chrome.runtime.getURL(`replay-crosspage.html?windowId=${targetWindowId}`)
    });
  });

  // 导入录制数据并回放
  importBtn.addEventListener('click', () => {
    if (isGloballyRecording) {
      alert('请先停止当前录制，再导入数据');
      return;
    }

    importFileInput.value = '';
    importFileInput.click();
  });

  importFileInput.addEventListener('change', async () => {
    const file = importFileInput.files && importFileInput.files[0];
    if (!file) return;

    try {
      await importRecordingFile(file);
    } catch (error) {
      console.error('[Control Panel] 导入数据失败:', error);
      alert('导入数据失败: ' + error.message);
    }
  });

  // 导出当前窗口录制数据
  exportBtn.addEventListener('click', async () => {
    try {
      await exportCurrentWindowRecording();
    } catch (error) {
      console.error('[Control Panel] 导出数据失败:', error);
      alert('导出数据失败: ' + error.message);
    }
  });

  // 清空缓存
  clearBtn.addEventListener('click', async () => {
    if (confirm('确定要清空所有录制数据吗？此操作不可恢复。')) {
      try {
        // 通过 background.js 清空（使用同一个 IndexedDB 连接）
        await chrome.runtime.sendMessage({ type: 'CLEAR_SNAPSHOTS_BY_WINDOW', windowId: targetWindowId });
        updatePagesList();
        updateButtons();
        alert('已清空录制数据');
      } catch (error) {
        console.error('[Control Panel] 清空数据失败:', error);
        alert('清空数据失败: ' + error.message);
      }
    }
  });
}

// 导出当前窗口录制数据
async function exportCurrentWindowRecording() {
  if (isGloballyRecording) {
    alert('请先停止当前录制，再导出数据');
    return;
  }

  const response = await chrome.runtime.sendMessage({
    type: 'GET_SNAPSHOTS_BY_WINDOW',
    windowId: targetWindowId
  });

  const snapshots = response && response.success ? response.snapshots : [];
  const exportableSnapshots = snapshots.filter(snapshot => {
    return Array.isArray(snapshot.events) && snapshot.events.length > 0;
  });

  if (exportableSnapshots.length === 0) {
    alert('没有可导出的录制数据');
    return;
  }

  const dataStr = JSON.stringify({
    version: 1,
    type: 'crossPage',
    exportedAt: Date.now(),
    windowId: targetWindowId,
    pageCount: exportableSnapshots.length,
    snapshots: exportableSnapshots.map(snapshot => ({
      url: snapshot.url,
      title: snapshot.title,
      startTime: snapshot.startTime,
      endTime: snapshot.endTime,
      events: snapshot.events,
      eventCount: snapshot.eventCount || snapshot.events.length
    }))
  }, null, 2);

  const blob = new Blob([dataStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `crosspage-recording-${targetWindowId}-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

// 导入录制文件
async function importRecordingFile(file) {
  if (!indexedDBStorage) {
    indexedDBStorage = new IndexedDBStorage();
    await indexedDBStorage.open();
  }

  const text = await file.text();
  let data = null;

  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error('JSON 格式不正确');
  }

  const normalizedSnapshots = normalizeImportedRecording(data, file.name);

  if (normalizedSnapshots.length === 0) {
    throw new Error('没有找到可导入的 rrweb 事件');
  }

  const importWindowId = Date.now();
  const importedAt = Date.now();

  for (let index = 0; index < normalizedSnapshots.length; index++) {
    const snapshot = normalizedSnapshots[index];
    const events = snapshot.events;
    const fallbackStartTime = importedAt + index;
    const startTime = Number(snapshot.startTime) || events[0]?.timestamp || fallbackStartTime;
    const endTime = Number(snapshot.endTime) || events[events.length - 1]?.timestamp || startTime;

    await indexedDBStorage.savePageEvents(
      importWindowId,
      0,
      snapshot.url || 'imported://recording',
      snapshot.title || `导入录制 ${index + 1}`,
      events,
      startTime + index,
      endTime
    );
  }

  await updatePagesList();
  updateButtons();

  chrome.tabs.create({
    url: chrome.runtime.getURL(`replay-crosspage.html?windowId=${importWindowId}`)
  });
}

// 将新旧导出格式统一转为 snapshot 数组
function normalizeImportedRecording(data, fileName) {
  if (Array.isArray(data)) {
    return [createSnapshotFromEvents(data, {
      title: fileName || '导入的单页录制',
      url: 'imported://single-page'
    })];
  }

  if (!data || typeof data !== 'object') {
    throw new Error('不支持的导入数据格式');
  }

  if (data.type === 'singlePage' && data.snapshot) {
    return [normalizeSnapshot(data.snapshot, '导入的单页录制')];
  }

  if (data.type === 'crossPage' && Array.isArray(data.snapshots)) {
    return data.snapshots.map((snapshot, index) => normalizeSnapshot(snapshot, `导入页面 ${index + 1}`));
  }

  if (Array.isArray(data.snapshots)) {
    return data.snapshots.map((snapshot, index) => normalizeSnapshot(snapshot, `导入页面 ${index + 1}`));
  }

  if (Array.isArray(data.events)) {
    return [createSnapshotFromEvents(data.events, {
      title: data.title || fileName || '导入的录制数据',
      url: data.url || 'imported://merged-recording',
      startTime: data.startTime || data.timestamp,
      endTime: data.endTime
    })];
  }

  throw new Error('不支持的导入数据格式');
}

function normalizeSnapshot(snapshot, fallbackTitle) {
  if (!snapshot || typeof snapshot !== 'object') {
    throw new Error('快照数据格式不正确');
  }

  return createSnapshotFromEvents(snapshot.events, {
    title: snapshot.title || fallbackTitle,
    url: snapshot.url || 'imported://recording',
    startTime: snapshot.startTime,
    endTime: snapshot.endTime
  });
}

function createSnapshotFromEvents(events, meta) {
  if (!Array.isArray(events) || events.length === 0) {
    throw new Error('录制事件为空');
  }

  const validEvents = events.filter(event => {
    return event &&
      typeof event === 'object' &&
      typeof event.type === 'number' &&
      typeof event.timestamp === 'number' &&
      event.data;
  });

  if (validEvents.length === 0) {
    throw new Error('没有找到有效的 rrweb 事件');
  }

  const hasFullSnapshot = validEvents.some(event => event.type === 2);
  if (!hasFullSnapshot) {
    throw new Error('录制数据缺少 FullSnapshot 事件，无法回放');
  }

  return {
    title: meta.title,
    url: meta.url,
    startTime: meta.startTime || validEvents[0].timestamp,
    endTime: meta.endTime || validEvents[validEvents.length - 1].timestamp,
    events: validEvents,
    eventCount: validEvents.length
  };
}

// 开始跨页录制
async function startCrossPageRecording() {
  if (isGloballyRecording) {
    alert('已经在录制中');
    return;
  }

  let tab = null;
  let tabSource = '';

  // 获取当前窗口的所有标签页
  try {
    const allTabs = await chrome.tabs.query({ windowId: targetWindowId });
    console.log('[Control Panel] 窗口中的所有Tab:', allTabs.map(t => ({ id: t.id, url: t.url })));

    // 过滤出所有网页Tab（排除控制面板自己）
    const webTabs = allTabs.filter(t => t.url?.startsWith('http') && !t.url.includes('recording-control.html'));

    // 首先尝试使用 initialTabId（打开控制面板时的活动Tab）
    if (initialTabId > 0) {
      const initialTab = webTabs.find(t => t.id === initialTabId);
      if (initialTab) {
        tab = initialTab;
        tabSource = '初始标签页（打开控制面板时的活动Tab）';
        console.log('[Control Panel] 使用初始Tab:', tab.id, tab.url);
      }
    }

    // 如果 initialTabId 不可用，使用当前窗口中非控制面板的活动Tab
    if (!tab) {
      const activeTab = allTabs.find(t => t.active && !t.url.includes('recording-control.html'));
      if (activeTab && activeTab.url?.startsWith('http')) {
        tab = activeTab;
        tabSource = '当前活动标签页（排除控制面板）';
        console.log('[Control Panel] 使用活动Tab:', tab.id, tab.url);
      }
    }

    // 如果还是没有，使用任意一个网页Tab
    if (!tab && webTabs.length > 0) {
      tab = webTabs[0];
      tabSource = '窗口中的第一个网页标签页';
      console.log('[Control Panel] 使用第一个网页Tab:', tab.id, tab.url);
    }

  } catch (error) {
    console.warn('[Control Panel] 查询Tab失败:', error);
  }

  if (!tab) {
    const message = `无法在当前窗口找到可录制的网页。

请按照以下步骤操作：
1. 在当前窗口打开任意网页（如：https://www.baidu.com）
2. 确保网页地址以 http:// 或 https:// 开头
3. 然后再次点击"开始跨页录制"

注意：chrome://、chrome-extension://、about: 等页面无法录制。`;

    alert(message);
    return;
  }

  console.log('[Control Panel] 准备开始录制, Tab来源:', tabSource, 'Tab ID:', tab.id, 'URL:', tab.url);

  targetTabId = tab.id;
  recordingTabId = tab.id;
  recordingTabInfo = { url: tab.url, title: tab.title };

  // 确保脚本已注入
  await ensureRecordingScript(tab.id);

  // 发送开始录制消息
  await chrome.tabs.sendMessage(tab.id, {
    type: 'START_RECORDING',
    windowId: targetWindowId,
    recordingMode: 'crossPage'
  });

  isGloballyRecording = true;
  console.log('[Control Panel] 开始跨页录制成功, 录制Tab:', recordingTabId);

  updateButtons();
  updateStatusDisplay();
}

// 停止跨页录制
async function stopCrossPageRecording() {
  if (!isGloballyRecording) {
    return;
  }

  console.log('[Control Panel] 准备停止录制, 录制Tab ID:', recordingTabId);

  // 尝试向正在录制的标签页发送停止消息
  let stopSuccess = false;

  if (recordingTabId > 0) {
    try {
      // 首先尝试发送 PING 消息检查 content script 是否存在
      await chrome.tabs.sendMessage(recordingTabId, { action: 'PING' });

      // 发送停止录制消息
      const response = await chrome.tabs.sendMessage(recordingTabId, {
        type: 'STOP_RECORDING_AND_SAVE'
      });

      if (response && response.success) {
        console.log('[Control Panel] 停止跨页录制成功, 事件数:', response.eventCount);
        stopSuccess = true;
      }
    } catch (error) {
      console.warn('[Control Panel] 停止录制消息发送失败:', error);

      // 如果发送失败，尝试注入脚本后再发送
      try {
        console.log('[Control Panel] 尝试注入脚本到 Tab:', recordingTabId);
        await chrome.scripting.executeScript({
          target: { tabId: recordingTabId },
          files: ['lib/rrweb.min.js', 'contentScript.js']
        });

        // 等待脚本加载
        await new Promise(resolve => setTimeout(resolve, 500));

        // 再次尝试发送停止消息
        const response = await chrome.tabs.sendMessage(recordingTabId, {
          type: 'STOP_RECORDING_AND_SAVE'
        });

        if (response && response.success) {
          console.log('[Control Panel] 脚本注入后停止录制成功, 事件数:', response.eventCount);
          stopSuccess = true;
        }
      } catch (injectError) {
        console.error('[Control Panel] 脚本注入和停止录制都失败:', injectError);

        // 最后尝试：查找窗口中任意一个http标签页
        try {
          const allTabs = await chrome.tabs.query({ windowId: targetWindowId });
          const httpTab = allTabs.find(t => t.url?.startsWith('http') && t.id !== recordingTabId);

          if (httpTab) {
            console.log('[Control Panel] 尝试在其他标签页停止录制:', httpTab.id);
            await chrome.scripting.executeScript({
              target: { tabId: httpTab.id },
              files: ['lib/rrweb.min.js', 'contentScript.js']
            });

            await new Promise(resolve => setTimeout(resolve, 500));

            const response = await chrome.tabs.sendMessage(httpTab.id, {
              type: 'STOP_RECORDING_AND_SAVE'
            });

            if (response && response.success) {
              console.log('[Control Panel] 在其他标签页停止录制成功');
              stopSuccess = true;
            }
          }
        } catch (finalError) {
          console.error('[Control Panel] 所有尝试都失败:', finalError);
        }
      }
    }
  }

  isGloballyRecording = false;
  recordingTabId = 0;
  recordingTabInfo = null;
  updateButtons();
  updateStatusDisplay();
  updatePagesList();

  if (stopSuccess) {
    alert('录制已停止并保存');
  } else {
    alert('录制已停止，但可能无法完全保存数据。请检查控制台日志。');
  }
}

// 设置 Tab 跟踪
function setupTabTracking() {
  // 监听 Tab 切换
  const tabActivatedListener = async (activeInfo) => {
    if (activeInfo.windowId === targetWindowId) {
      console.log('[Control Panel] Tab 切换:', activeInfo.tabId);
      await handleTabSwitch(activeInfo.tabId);
    }
  };

  // 监听 Tab 更新（页面跳转）
  const tabUpdatedListener = async (tabId, changeInfo, tab) => {
    if (tab.windowId === targetWindowId &&
        tab.active &&
        changeInfo.status === 'complete') {
      console.log('[Control Panel] Tab 更新完成:', tabId, tab.url);
      await handleTabUpdate(tab);
    }
  };

  chrome.tabs.onActivated.addListener(tabActivatedListener);
  chrome.tabs.onUpdated.addListener(tabUpdatedListener);

  console.log('[Control Panel] Tab 跟踪已设置');
}

// 处理 Tab 切换
async function handleTabSwitch(newTabId) {
  console.log('[Control Panel] ========== Tab 切换事件 ==========');
  console.log('[Control Panel] 新 Tab ID:', newTabId);
  console.log('[Control Panel] 当前 targetTabId:', targetTabId);
  console.log('[Control Panel] 是否正在录制:', isGloballyRecording);
  console.log('[Control Panel] 是否正在迁移:', isMigrating);

  if (isMigrating) {
    console.log('[Control Panel] 正在迁移中，忽略 Tab 切换');
    return;
  }

  // 更新 targetTabId（当前活动Tab）
  targetTabId = newTabId;

  // 获取新 Tab 信息，判断是否为网页
  const newTab = await chrome.tabs.get(newTabId);
  const isWebPage = newTab.url?.startsWith('http');

  // 非网页Tab（如控制面板自身），不触发迁移，保持录制状态
  if (!isWebPage) {
    console.log('[Control Panel] 切换到非网页Tab，跳过迁移，录制Tab:', recordingTabId);
    return;
  }

  // 网页Tab切换时，如果正在录制且切换到了不同的Tab，触发迁移
  const oldRecordingTabId = recordingTabId;
  if (isGloballyRecording && oldRecordingTabId > 0 && oldRecordingTabId !== newTabId) {
    isMigrating = true;
    console.log('[Control Panel] 开始迁移录制: Tab', oldRecordingTabId, '→ Tab', newTabId);

    try {
      // 先确保旧 Tab 的脚本已注入，然后停止录制
      try {
        await chrome.tabs.sendMessage(oldRecordingTabId, { action: 'PING' });
        console.log('[Control Panel] 旧 Tab 脚本存在');
      } catch (error) {
        console.log('[Control Panel] 旧 Tab 脚本未注入，尝试注入:', oldRecordingTabId);
        try {
          await chrome.scripting.executeScript({
            target: { tabId: oldRecordingTabId },
            files: ['lib/rrweb.min.js', 'contentScript.js']
          });
          await new Promise(resolve => setTimeout(resolve, 500));
        } catch (injectError) {
          console.warn('[Control Panel] 无法注入旧 Tab 脚本:', injectError);
        }
      }

      // 停止旧 Tab 录制并保存
      try {
        await chrome.tabs.sendMessage(oldRecordingTabId, {
          type: 'STOP_RECORDING_AND_SAVE'
        });
        console.log('[Control Panel] 已停止旧 Tab 录制:', oldRecordingTabId);
      } catch (error) {
        console.warn('[Control Panel] 停止旧 Tab 失败:', error);
      }

      // 确保脚本已注入到新 Tab
      console.log('[Control Panel] 确保脚本已注入到新 Tab:', newTabId);
      await ensureRecordingScript(newTabId);

      // 等待一小段时间确保脚本完全加载
      await new Promise(resolve => setTimeout(resolve, 500));

      // 在新 Tab 开始录制
      console.log('[Control Panel] 在新 Tab 开始录制');
      await chrome.tabs.sendMessage(newTabId, {
        type: 'START_RECORDING',
        windowId: targetWindowId,
        recordingMode: 'crossPage'
      });

      // 更新录制Tab信息
      recordingTabId = newTabId;
      recordingTabInfo = { url: newTab.url, title: newTab.title };
      console.log('[Control Panel] 已在新 Tab 开始录制:', newTabId);

      // 更新页面列表
      updatePagesList();

    } catch (error) {
      console.error('[Control Panel] 迁移录制失败:', error);
    } finally {
      isMigrating = false;
      console.log('[Control Panel] 迁移完成，重置标志');
    }
  } else {
    console.log('[Control Panel] 跳过迁移（未录制或同一Tab）');
  }

  console.log('[Control Panel] ========== Tab 切换处理完成 ==========');
}

// 处理 Tab 更新（页面跳转后重新注入和开始录制）
async function handleTabUpdate(tab) {
  console.log('[Control Panel] ========== Tab 更新事件 ==========');
  console.log('[Control Panel] Tab ID:', tab.id, 'URL:', tab.url);
  console.log('[Control Panel] 是否活动Tab:', tab.active);
  console.log('[Control Panel] 是否正在录制:', isGloballyRecording);

  if (!isGloballyRecording) {
    console.log('[Control Panel] 未在录制中，跳过Tab更新');
    return;
  }

  if (!tab.url?.startsWith('http')) {
    console.log('[Control Panel] Tab 更新后不是网页，跳过');
    return;
  }

  // 只处理活动Tab的更新
  if (!tab.active) {
    console.log('[Control Panel] 非活动Tab，跳过');
    return;
  }

  console.log('[Control Panel] 处理页面跳转:', tab.id, tab.url);

  try {
    // 页面跳转后重新注入和开始录制
    await ensureRecordingScript(tab.id);

    // 等待一小段时间确保脚本完全加载
    await new Promise(resolve => setTimeout(resolve, 500));

    await chrome.tabs.sendMessage(tab.id, {
      type: 'START_RECORDING',
      windowId: targetWindowId,
      recordingMode: 'crossPage'
    });

    console.log('[Control Panel] 页面跳转后已重新开始录制');

    // 更新录制Tab信息和页面列表
    targetTabId = tab.id;
    recordingTabId = tab.id;
    recordingTabInfo = { url: tab.url, title: tab.title };
    updatePagesList();

  } catch (error) {
    console.error('[Control Panel] 页面跳转后恢复录制失败:', error);
  }

  console.log('[Control Panel] ========== Tab 更新处理完成 ==========');
}

// 确保录制脚本已注入
async function ensureRecordingScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { action: 'PING' });
    console.log('[Control Panel] 脚本已存在:', tabId);
  } catch (error) {
    console.log('[Control Panel] 注入脚本到 Tab:', tabId);
    await chrome.scripting.executeScript({
      target: { tabId: tabId },
      files: ['lib/rrweb.min.js', 'contentScript.js']
    });
  }
}

// 开始状态更新轮询
function startStatusUpdate() {
  updateStatusDisplay();
  statusUpdateTimer = setInterval(updateStatusDisplay, 2000);
}

// 停止状态更新轮询
function stopStatusUpdate() {
  if (statusUpdateTimer) {
    clearInterval(statusUpdateTimer);
    statusUpdateTimer = null;
  }
}

// 更新状态显示
async function updateStatusDisplay() {
  try {
    // 更新录制状态指示器
    const statusCard = document.getElementById('statusCard');
    const recordingStatus = document.getElementById('recordingStatus');

    if (isGloballyRecording) {
      statusCard.className = 'status-card recording';
      recordingStatus.innerHTML = '<div class="recording-indicator"><span class="dot"></span>录制中</div>';
    } else {
      statusCard.className = 'status-card stopped';
      recordingStatus.textContent = '未录制';
    }

    updateButtons();

  } catch (error) {
    console.error('[Control Panel] 更新状态失败:', error);
  }
}

// 更新页面列表
async function updatePagesList() {
  try {
    // 通过 background.js 查询（使用同一个 IndexedDB 连接），避免连接间数据不可见问题
    const snapshotResponse = await chrome.runtime.sendMessage({ type: 'GET_SNAPSHOTS_BY_WINDOW', windowId: targetWindowId });
    const snapshots = (snapshotResponse && snapshotResponse.success) ? snapshotResponse.snapshots : [];
    const pagesList = document.getElementById('pagesList');

    console.log('[Control Panel] 更新页面列表, 已保存快照数:', snapshots.length, '录制Tab:', recordingTabId);

    // 合并已保存的快照
    const allPages = [...snapshots];

    // 获取当前正在录制的 Tab 的实时数据
    if (isGloballyRecording && recordingTabId > 0) {
      // 先用缓存的基本信息，确保录制中的Tab始终显示
      let currentTabData = {
        id: recordingTabId,
        url: recordingTabInfo?.url || '',
        title: recordingTabInfo?.title || '',
        eventCount: 0,
        startTime: Date.now() - 60000,
        isRecording: true
      };

      // 尝试获取实时数据（事件数等）
      try {
        const response = await chrome.tabs.sendMessage(recordingTabId, { action: 'GET_RECORDING_STATUS' });
        if (response) {
          currentTabData.eventCount = response.eventCount;
          console.log('[Control Panel] 当前录制Tab事件数:', response.eventCount);
        }
      } catch (error) {
        console.log('[Control Panel] 无法获取录制Tab实时状态，使用缓存信息:', error.message);
      }

      // 尝试获取最新的Tab信息（URL可能已变化）
      try {
        const tab = await chrome.tabs.get(recordingTabId);
        currentTabData.url = tab.url;
        currentTabData.title = tab.title;
        // 更新缓存
        recordingTabInfo = { url: tab.url, title: tab.title };
      } catch (error) {
        console.log('[Control Panel] 无法获取录制Tab信息，使用缓存:', error.message);
      }

      allPages.push(currentTabData);
    }

    if (allPages.length === 0) {
      pagesList.innerHTML = `
        <div class="empty-state">
          <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path>
          </svg>
          <p>还没有录制任何页面</p>
          <p style="font-size: 12px; margin-top: 8px;">点击"开始跨页录制"开始录制</p>
        </div>
      `;
      return;
    }

    pagesList.innerHTML = allPages.map((page, index) => {
      const isCurrentRecording = page.isRecording;
      const statusBadge = isCurrentRecording
        ? '<span style="background: #f5576c; color: white; padding: 2px 8px; border-radius: 10px; font-size: 10px; margin-left: 8px;">录制中</span>'
        : '';

      return `
        <div class="page-item" style="${isCurrentRecording ? 'border-left: 3px solid #f5576c;' : ''}">
          <div class="page-info">
            <div class="page-title">${index + 1}. ${page.title || page.url}${statusBadge}</div>
            <div class="page-url">${page.url}</div>
          </div>
          <div class="page-stats">
            <div>${page.eventCount} 事件</div>
            <div>${new Date(page.startTime).toLocaleTimeString('zh-CN')}</div>
          </div>
        </div>
      `;
    }).join('');

    // 同步更新状态卡片中的页面数和事件数
    document.getElementById('pageCount').textContent = allPages.length;
    const totalEvents = allPages.reduce((sum, p) => sum + p.eventCount, 0);
    document.getElementById('totalEvents').textContent = totalEvents;

    console.log('[Control Panel] 页面列表已更新:', allPages.length, '个页面（包含当前录制）');

  } catch (error) {
    console.error('[Control Panel] 更新页面列表失败:', error);
  }
}

// 更新按钮状态
function updateButtons() {
  const startBtn = document.getElementById('startRecordingBtn');
  const stopBtn = document.getElementById('stopRecordingBtn');
  const replayBtn = document.getElementById('replayBtn');
  const exportBtn = document.getElementById('exportBtn');
  const clearBtn = document.getElementById('clearBtn');

  startBtn.disabled = isGloballyRecording;
  stopBtn.disabled = !isGloballyRecording;
  exportBtn.disabled = isGloballyRecording;

  // 回放和清空按钮需要检查是否有数据
  updateButtonsAsync().catch(console.error);
}

async function updateButtonsAsync() {
  // 通过 background.js 查询（使用同一个 IndexedDB 连接），避免连接间数据不可见问题
  const response = await chrome.runtime.sendMessage({ type: 'GET_SNAPSHOTS_BY_WINDOW', windowId: targetWindowId });
  const hasData = response && response.success && response.snapshots.length > 0;

  document.getElementById('replayBtn').disabled = !hasData;
  document.getElementById('exportBtn').disabled = isGloballyRecording || !hasData;
  document.getElementById('clearBtn').disabled = !hasData;
}

// 检查窗口中是否有可录制的网页
async function checkAvailableWebPages() {
  try {
    const allTabs = await chrome.tabs.query({ windowId: targetWindowId });
    const httpTabs = allTabs.filter(t => t.url?.startsWith('http'));

    console.log('[Control Panel] 窗口状态检查: 总标签页数:', allTabs.length, '可录制标签页数:', httpTabs.length);

    if (httpTabs.length === 0) {
      // 没有可录制的网页，显示提示
      setTimeout(() => {
        const hint = document.createElement('div');
        hint.style.cssText = `
          position: fixed;
          top: 20px;
          left: 50%;
          transform: translateX(-50%);
          background: #ff9800;
          color: white;
          padding: 16px 24px;
          border-radius: 8px;
          box-shadow: 0 4px 12px rgba(0,0,0,0.2);
          z-index: 10000;
          font-size: 14px;
          font-weight: 600;
          max-width: 500px;
          text-align: center;
          animation: slideDown 0.3s ease;
        `;
        hint.innerHTML = `
          <div style="margin-bottom: 8px;">⚠️ 当前窗口没有可录制的网页</div>
          <div style="font-size: 12px; font-weight: normal; opacity: 0.9;">
            请在新标签页打开任意网页（如：https://www.baidu.com），然后点击"开始跨页录制"
          </div>
          <button id="closeHint" style="
            margin-top: 12px;
            background: white;
            color: #ff9800;
            border: none;
            padding: 6px 16px;
            border-radius: 4px;
            font-weight: 600;
            cursor: pointer;
          ">知道了</button>
        `;

        document.body.appendChild(hint);

        // 添加关闭按钮事件
        document.getElementById('closeHint').addEventListener('click', () => {
          hint.remove();
        });

        // 10秒后自动消失
        setTimeout(() => {
          if (hint.parentNode) {
            hint.style.animation = 'slideDown 0.3s ease reverse';
            setTimeout(() => hint.remove(), 300);
          }
        }, 10000);
      }, 500);
    }
  } catch (error) {
    console.error('[Control Panel] 检查可录制网页失败:', error);
  }
}

// 页面卸载时停止跟踪
window.addEventListener('beforeunload', () => {
  stopStatusUpdate();
  console.log('[Control Panel] 页面即将卸载');
});
