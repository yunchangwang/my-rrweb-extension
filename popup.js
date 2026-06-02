// popup.js - 控制面板逻辑
document.addEventListener('DOMContentLoaded', () => {
  // 获取 DOM 元素
  const openCrossPageBtn = document.getElementById('openCrossPageBtn');
  const startBtn = document.getElementById('startBtn');
  const stopBtn = document.getElementById('stopBtn');
  const replayBtn = document.getElementById('replayBtn');
  const clearBtn = document.getElementById('clearBtn');
  const recordingStatus = document.getElementById('recordingStatus');
  const eventCount = document.getElementById('eventCount');

  let hasRecording = false;

  // 初始化：检查是否有录制数据
  chrome.runtime.sendMessage({ type: 'GET_LATEST_SNAPSHOT', windowId: 0 }, (response) => {
    hasRecording = !!(response && response.success && response.snapshot);
    updateButtons();
  });

  // 更新录制状态
  async function updateStatus() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

      if (!tab.url?.startsWith('http')) {
        recordingStatus.textContent = '不支持';
        recordingStatus.className = 'status-badge inactive';
        startBtn.disabled = true;
        stopBtn.disabled = true;
        eventCount.textContent = '0';
        return;
      }

      const response = await chrome.tabs.sendMessage(tab.id, { action: 'GET_RECORDING_STATUS' });

      if (response) {
        if (response.isRecording) {
          recordingStatus.textContent = '录制中';
          recordingStatus.className = 'status-badge active';
          startBtn.disabled = true;
          stopBtn.disabled = false;
        } else {
          recordingStatus.textContent = '未录制';
          recordingStatus.className = 'status-badge inactive';
          startBtn.disabled = false;
          stopBtn.disabled = true;
        }
        eventCount.textContent = response.eventCount;
      }
    } catch (error) {
      // 连接失败，说明 content script 未加载
      recordingStatus.textContent = '未就绪';
      recordingStatus.className = 'status-badge inactive';
      startBtn.disabled = false;
      stopBtn.disabled = true;
      eventCount.textContent = '0';
    }
  }

  // 更新按钮状态
  function updateButtons() {
    replayBtn.disabled = !hasRecording;
    clearBtn.disabled = !hasRecording;
  }

  // 确保 content script 已加载
  async function ensureContentScriptLoaded(tabId) {
    try {
      await chrome.tabs.sendMessage(tabId, { action: 'PING' });
    } catch (error) {
      // Content script 未加载，先注入
      await chrome.scripting.executeScript({
        target: { tabId: tabId },
        files: ['lib/rrweb.min.js', 'contentScript.js']
      });
    }
  }

  // 打开跨页录制面板
  openCrossPageBtn.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab) {
      alert('无法获取当前窗口信息');
      return;
    }

    // 移除了URL限制，因为控制面板会自动查找可录制的网页
    // 即使当前页面不是网页，用户也可以在同一窗口的其他标签页上录制

    // 打开独立控制面板
    chrome.tabs.create({
      url: chrome.runtime.getURL(`recording-control.html?windowId=${tab.windowId}&initialTabId=${tab.id}`)
    });
  });

  // 开始录制
  startBtn.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab.url?.startsWith('http')) {
      alert('只能在网页上录制');
      return;
    }

    try {
      await ensureContentScriptLoaded(tab.id);
      await chrome.tabs.sendMessage(tab.id, { action: 'START_RECORDING' });
      updateStatus();
    } catch (error) {
      console.error('开始录制失败:', error);
      alert('开始录制失败: ' + error.message);
    }
  });

  // 停止录制
  stopBtn.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    try {
      const response = await chrome.tabs.sendMessage(tab.id, { action: 'STOP_RECORDING' });
      if (response && response.eventCount > 0) {
        hasRecording = true;
        updateButtons();
      }
      updateStatus();
    } catch (error) {
      console.error('停止录制失败:', error);
      alert('停止录制失败: ' + error.message);
    }
  });

  // 回放录制
  replayBtn.addEventListener('click', () => {
    chrome.tabs.create({
      url: chrome.runtime.getURL('replay-loader.html')
    });
  });

  // 清除录制数据
  clearBtn.addEventListener('click', () => {
    if (confirm('确定要清除录制数据吗？')) {
      chrome.runtime.sendMessage({ type: 'DELETE_LATEST_SNAPSHOT', windowId: 0 }, (response) => {
        hasRecording = false;
        updateButtons();
      });
    }
  });

  // 定时更新状态
  updateStatus();
  setInterval(updateStatus, 1000);
});
