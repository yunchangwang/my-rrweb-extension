// replay-loader.js - 数据加载器（从 IndexedDB 加载最新快照）
console.log('=== replay-loader.js 开始执行 ===');

const DB_NAME = 'RRWebRecorder';
const DB_VERSION = 2;
const STORE_NAME = 'snapshots';

// 打开数据库
function openDB() {
  return new Promise((resolve, reject) => {
    console.log('正在打开 IndexedDB...');
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => {
      console.error('IndexedDB 打开失败:', request.error);
      reject(request.error);
    };
    request.onsuccess = () => {
      console.log('IndexedDB 打开成功');
      resolve(request.result);
    };
    request.onupgradeneeded = (event) => {
      console.log('IndexedDB 需要升级');
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('windowId', 'windowId', { unique: false });
        store.createIndex('tabId', 'tabId', { unique: false });
        store.createIndex('startTime', 'startTime', { unique: false });
      }
    };
  });
}

// 从 IndexedDB 获取最新的单页录制快照
async function getLatestSnapshot() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const index = store.index('windowId');
    const request = index.getAll(IDBKeyRange.only(0));

    request.onsuccess = () => {
      const snapshots = request.result;
      if (snapshots.length === 0) {
        resolve(null);
        return;
      }
      // 按 startTime 降序，取最新一条
      snapshots.sort((a, b) => b.startTime - a.startTime);
      resolve(snapshots[0]);
    };
    request.onerror = () => {
      reject(request.error);
    };
  });
}

// 主逻辑
async function main() {
  try {
    const sizeInfo = document.getElementById('sizeInfo');
    const debugInfo = document.getElementById('debugInfo');

    console.log('从 IndexedDB 加载最新快照...');

    const snapshot = await getLatestSnapshot();

    if (!snapshot) {
      throw new Error('没有找到录制数据');
    }

    // 显示数据大小
    const dataSize = new Blob([JSON.stringify(snapshot.events)]).size;
    const sizeMB = (dataSize / (1024 * 1024)).toFixed(2);

    if (sizeInfo) {
      sizeInfo.textContent = `数据大小: ${sizeMB} MB`;
    }
    if (debugInfo) {
      debugInfo.textContent = '事件数: ' + snapshot.events.length;
    }

    console.log('快照已加载，事件数:', snapshot.events.length, '大小:', sizeMB, 'MB');

    // 等待确保数据已保存
    await new Promise(resolve => setTimeout(resolve, 300));

    // 跳转到回放页面，传递 snapshotId
    console.log('跳转到 replay.html, snapshotId:', snapshot.id);
    window.location.href = 'replay.html?snapshotId=' + encodeURIComponent(snapshot.id);

  } catch (error) {
    console.error('加载失败:', error);
    const sizeInfo = document.getElementById('sizeInfo');
    if (sizeInfo) {
      sizeInfo.innerHTML = '<span class="error">错误: ' + error.message + '</span>';
    }
  }
}

// 启动
main();
