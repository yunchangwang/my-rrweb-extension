// indexeddb-storage.js - IndexedDB 存储模块
// 用于跨页录制功能，支持大数据存储

const DB_NAME = 'RRWebRecorder';
const DB_VERSION = 2;
const STORE_SNAPSHOTS = 'snapshots';  // 存储各页面事件
const STORE_META = 'meta';           // 存储元数据

/**
 * IndexedDB 存储类
 * 提供跨页录制数据的存储、查询、删除功能
 */
class IndexedDBStorage {
  constructor() {
    this.db = null;
  }

  /**
   * 打开数据库
   */
  async open() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onerror = () => {
        console.error('[IndexedDB] 打开失败:', request.error);
        reject(request.error);
      };

      request.onsuccess = () => {
        this.db = request.result;
        console.log('[IndexedDB] 打开成功');
        resolve(this.db);
      };

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        console.log('[IndexedDB] 需要升级，版本:', event.oldVersion, '→', DB_VERSION);

        // 创建 snapshots store（如果不存在）
        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          const snapshotStore = db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
          snapshotStore.createIndex('windowId', 'windowId', { unique: false });
          snapshotStore.createIndex('tabId', 'tabId', { unique: false });
          snapshotStore.createIndex('startTime', 'startTime', { unique: false });
          console.log('[IndexedDB] 创建 snapshots store');
        }

        // 创建 meta store（如果不存在）
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
          console.log('[IndexedDB] 创建 meta store');
        }
      };
    });
  }

  /**
   * 确保数据库已打开
   */
  async ensureOpen() {
    if (!this.db) {
      await this.open();
    }
  }

  /**
   * 保存页面事件到 IndexedDB
   * @param {number} windowId - 窗口ID
   * @param {number} tabId - 标签页ID
   * @param {string} url - 页面URL
   * @param {string} title - 页面标题
   * @param {Array} events - rrweb 事件数组
   * @param {number} startTime - 开始时间戳
   * @param {number} endTime - 结束时间戳
   */
  async savePageEvents(windowId, tabId, url, title, events, startTime, endTime) {
    await this.ensureOpen();

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORE_SNAPSHOTS], 'readwrite');
      const store = transaction.objectStore(STORE_SNAPSHOTS);

      // 生成唯一ID：page_<tabId>_<startTime>
      const snapshotId = `page_${tabId}_${startTime}`;

      const snapshot = {
        id: snapshotId,
        windowId: windowId,
        tabId: tabId,
        url: url,
        title: title,
        startTime: startTime,
        endTime: endTime || Date.now(),
        events: events,
        eventCount: events.length
      };

      const request = store.put(snapshot);

      request.onsuccess = () => {
        console.log('[IndexedDB] 保存页面事件成功:', snapshotId, '事件数:', events.length);
        resolve(snapshotId);
      };

      request.onerror = () => {
        console.error('[IndexedDB] 保存页面事件失败:', request.error);
        reject(request.error);
      };
    });
  }

  /**
   * 追加事件到现有快照
   * @param {string} snapshotId - 快照ID
   * @param {Array} newEvents - 新的事件数组
   */
  async appendEvents(snapshotId, newEvents) {
    await this.ensureOpen();

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORE_SNAPSHOTS], 'readwrite');
      const store = transaction.objectStore(STORE_SNAPSHOTS);
      const request = store.get(snapshotId);

      request.onsuccess = () => {
        const snapshot = request.result;
        if (!snapshot) {
          console.warn('[IndexedDB] 未找到快照，跳过追加事件:', snapshotId);
          resolve(null);
          return;
        }

        // 合并事件（去重）
        const existingTimestamps = new Set(snapshot.events.map(e => e.timestamp));
        const uniqueNewEvents = newEvents.filter(e => !existingTimestamps.has(e.timestamp));

        if (uniqueNewEvents.length === 0) {
          resolve(snapshot.id);
          return;
        }

        snapshot.events.push(...uniqueNewEvents);
        snapshot.eventCount = snapshot.events.length;
        snapshot.endTime = Date.now();

        const updateRequest = store.put(snapshot);

        updateRequest.onsuccess = () => {
          console.log('[IndexedDB] 追加事件成功:', snapshot.id, '新增:', uniqueNewEvents.length);
          resolve(snapshot.id);
        };

        updateRequest.onerror = () => {
          console.error('[IndexedDB] 追加事件失败:', updateRequest.error);
          reject(updateRequest.error);
        };
      };

      request.onerror = () => {
        console.error('[IndexedDB] 查询快照失败:', request.error);
        reject(request.error);
      };
    });
  }

  /**
   * 获取窗口的所有快照
   * @param {number} windowId - 窗口ID
   * @returns {Promise<Array>} 快照数组，按开始时间排序
   */
  async getSnapshotsByWindow(windowId) {
    await this.ensureOpen();

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORE_SNAPSHOTS], 'readonly');
      const store = transaction.objectStore(STORE_SNAPSHOTS);
      const index = store.index('windowId');
      const request = index.getAll(IDBKeyRange.only(windowId));

      request.onsuccess = () => {
        const snapshots = request.result.sort((a, b) => a.startTime - b.startTime);
        console.log('[IndexedDB] 获取窗口快照成功:', windowId, '数量:', snapshots.length);
        resolve(snapshots);
      };

      request.onerror = () => {
        console.error('[IndexedDB] 获取窗口快照失败:', request.error);
        reject(request.error);
      };
    });
  }

  /**
   * 获取单个快照
   * @param {string} snapshotId - 快照ID
   */
  async getSnapshot(snapshotId) {
    await this.ensureOpen();

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORE_SNAPSHOTS], 'readonly');
      const store = transaction.objectStore(STORE_SNAPSHOTS);
      const request = store.get(snapshotId);

      request.onsuccess = () => {
        console.log('[IndexedDB] 获取快照成功:', snapshotId);
        resolve(request.result);
      };

      request.onerror = () => {
        console.error('[IndexedDB] 获取快照失败:', request.error);
        reject(request.error);
      };
    });
  }

  /**
   * 删除快照
   * @param {string} snapshotId - 快照ID
   */
  async deleteSnapshot(snapshotId) {
    await this.ensureOpen();

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORE_SNAPSHOTS], 'readwrite');
      const store = transaction.objectStore(STORE_SNAPSHOTS);
      const request = store.delete(snapshotId);

      request.onsuccess = () => {
        console.log('[IndexedDB] 删除快照成功:', snapshotId);
        resolve();
      };

      request.onerror = () => {
        console.error('[IndexedDB] 删除快照失败:', request.error);
        reject(request.error);
      };
    });
  }

  /**
   * 清空窗口的所有快照
   * @param {number} windowId - 窗口ID
   */
  async clearSnapshotsByWindow(windowId) {
    await this.ensureOpen();

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORE_SNAPSHOTS], 'readwrite');
      const store = transaction.objectStore(STORE_SNAPSHOTS);
      const index = store.index('windowId');
      const request = index.openCursor(IDBKeyRange.only(windowId));

      let deletedCount = 0;

      request.onsuccess = (event) => {
        const cursor = event.target.result;
        if (cursor) {
          cursor.delete();
          deletedCount++;
          cursor.continue();
        } else {
          console.log('[IndexedDB] 清空窗口快照成功:', windowId, '删除:', deletedCount);
          resolve(deletedCount);
        }
      };

      request.onerror = () => {
        console.error('[IndexedDB] 清空窗口快照失败:', request.error);
        reject(request.error);
      };
    });
  }

  /**
   * 保存元数据
   * @param {string} key - 键
   * @param {any} value - 值
   */
  async saveMeta(key, value) {
    await this.ensureOpen();

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORE_META], 'readwrite');
      const store = transaction.objectStore(STORE_META);
      const request = store.put({ key, value });

      request.onsuccess = () => {
        console.log('[IndexedDB] 保存元数据成功:', key);
        resolve();
      };

      request.onerror = () => {
        console.error('[IndexedDB] 保存元数据失败:', request.error);
        reject(request.error);
      };
    });
  }

  /**
   * 获取元数据
   * @param {string} key - 键
   */
  async getMeta(key) {
    await this.ensureOpen();

    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction([STORE_META], 'readonly');
      const store = transaction.objectStore(STORE_META);
      const request = store.get(key);

      request.onsuccess = () => {
        const result = request.result ? request.result.value : null;
        console.log('[IndexedDB] 获取元数据成功:', key, result);
        resolve(result);
      };

      request.onerror = () => {
        console.error('[IndexedDB] 获取元数据失败:', request.error);
        reject(request.error);
      };
    });
  }

  /**
   * 关闭数据库
   */
  close() {
    if (this.db) {
      this.db.close();
      this.db = null;
      console.log('[IndexedDB] 数据库已关闭');
    }
  }
}

// 导出为全局对象（在 background.js 中使用）
if (typeof module !== 'undefined' && module.exports) {
  module.exports = IndexedDBStorage;
}
