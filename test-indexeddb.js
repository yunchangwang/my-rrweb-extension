// test-indexeddb.js - IndexedDB 测试脚本
const DB_NAME = 'RRWebRecorder';
const STORE_NAME = 'recordings';
const DATA_KEY = 'current';

function log(message, type = 'info') {
  const logDiv = document.getElementById('log');
  const time = new Date().toLocaleTimeString();
  const color = type === 'error' ? 'red' : type === 'success' ? 'green' : 'black';
  logDiv.innerHTML += `<div style="color: ${color}">[${time}] ${message}</div>`;
  logDiv.scrollTop = logDiv.scrollHeight;
}

// 打开数据库
function openDB() {
  return new Promise((resolve, reject) => {
    log('正在打开 IndexedDB...');
    const request = indexedDB.open(DB_NAME, 1);
    request.onerror = () => {
      log('打开失败: ' + request.error, 'error');
      reject(request.error);
    };
    request.onsuccess = () => {
      log('打开成功', 'success');
      resolve(request.result);
    };
    request.onupgradeneeded = (event) => {
      log('数据库需要升级');
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        log('创建 objectStore: ' + STORE_NAME);
        db.createObjectStore(STORE_NAME);
      }
    };
  });
}

// 写入测试数据
async function testWrite() {
  try {
    const db = await openDB();
    const transaction = db.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);

    const testData = {
      events: [{ type: 1, timestamp: Date.now() }],
      url: 'https://test.com',
      timestamp: Date.now()
    };

    log('写入测试数据...');
    const request = store.put(testData, DATA_KEY);

    request.onsuccess = () => {
      log('写入成功', 'success');
    };
    request.onerror = () => {
      log('写入失败: ' + request.error, 'error');
    };
  } catch (error) {
    log('错误: ' + error.message, 'error');
  }
}

// 读取测试数据
async function testRead() {
  try {
    const db = await openDB();
    const transaction = db.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);

    log('读取数据...');
    const request = store.get(DATA_KEY);

    request.onsuccess = () => {
      const data = request.result;
      if (data) {
        log('读取成功: ' + JSON.stringify(data), 'success');
      } else {
        log('读取成功，但数据为 null', 'error');
      }
    };
    request.onerror = () => {
      log('读取失败: ' + request.error, 'error');
    };
  } catch (error) {
    log('错误: ' + error.message, 'error');
  }
}

// 删除测试数据
async function testDelete() {
  try {
    const db = await openDB();
    const transaction = db.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);

    log('删除数据...');
    const request = store.delete(DATA_KEY);

    request.onsuccess = () => {
      log('删除成功', 'success');
    };
    request.onerror = () => {
      log('删除失败: ' + request.error, 'error');
    };
  } catch (error) {
    log('错误: ' + error.message, 'error');
  }
}

// 测试 Chrome Storage
function testChromeStorage() {
  if (typeof chrome === 'undefined' || !chrome.storage) {
    log('Chrome Storage API 不可用', 'error');
    return;
  }

  log('从 Chrome Storage 读取数据...');
  chrome.storage.local.get('lastRecording', (result) => {
    if (result && result.lastRecording) {
      const size = new Blob([JSON.stringify(result.lastRecording)]).size;
      const sizeMB = (size / (1024 * 1024)).toFixed(2);
      log('Chrome Storage 有数据，大小: ' + sizeMB + ' MB', 'success');
      log('事件数量: ' + result.lastRecording.events.length);
    } else {
      log('Chrome Storage 没有数据', 'error');
    }
  });
}

// 页面加载时输出状态
window.addEventListener('load', () => {
  log('页面已加载');
  log('IndexedDB 可用: ' + ('indexedDB' in window));
  log('Chrome Storage 可用: ' + (typeof chrome !== 'undefined' && !!chrome.storage));
});
