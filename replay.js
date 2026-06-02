// replay.js - 回放逻辑
document.addEventListener('DOMContentLoaded', async () => {
  console.log('Replay 页面已加载');

  const playerContainer = document.getElementById('player');
  const playPauseBtn = document.getElementById('playPauseBtn');
  const restartBtn = document.getElementById('restartBtn');
  const downloadBtn = document.getElementById('downloadBtn');
  const zoomInBtn = document.getElementById('zoomInBtn');
  const zoomOutBtn = document.getElementById('zoomOutBtn');
  const zoomResetBtn = document.getElementById('zoomResetBtn');
  const zoomLevelSpan = document.getElementById('zoomLevel');
  const urlInfo = document.getElementById('urlInfo');
  const eventCountInfo = document.getElementById('eventCountInfo');
  const timestampInfo = document.getElementById('timestampInfo');

  let player = null;
  let isPlaying = true;
  let currentZoom = 1; // 当前缩放级别
  let events = null;
  let url = '';
  let timestamp = null;

  // IndexedDB 配置
  const DB_NAME = 'RRWebRecorder';
  const DB_VERSION = 2;
  const STORE_NAME = 'snapshots';

  // 从 URL 参数获取 snapshotId
  const urlParams = new URLSearchParams(window.location.search);
  const snapshotId = urlParams.get('snapshotId');

  console.log('准备从 IndexedDB 读取数据, snapshotId:', snapshotId);

  // 打开数据库
  function openDB() {
    return new Promise((resolve, reject) => {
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

  // 从 IndexedDB 读取指定快照
  async function loadFromIndexedDB(id) {
    console.log('正在打开 IndexedDB...');
    const db = await openDB();
    console.log('IndexedDB 已打开，准备读取数据...');

    if (!db.objectStoreNames.contains(STORE_NAME)) {
      console.error('ObjectStore 不存在:', STORE_NAME);
      throw new Error(`ObjectStore ${STORE_NAME} 不存在`);
    }

    return new Promise((resolve, reject) => {
      const transaction = db.transaction([STORE_NAME], 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(id);
      request.onsuccess = () => {
        console.log('IndexedDB 读取成功，数据:', request.result ? '有数据' : '无数据');
        resolve(request.result);
      };
      request.onerror = () => {
        console.error('IndexedDB 读取失败:', request.error);
        reject(request.error);
      };
    });
  }

  try {
    if (!snapshotId) {
      playerContainer.innerHTML = `
        <div style="padding: 60px; text-align: center;">
          <p style="font-size: 18px; color: #999;">缺少快照ID参数</p>
          <p style="color: #999; margin-top: 10px;">请通过正常流程打开回放页面</p>
        </div>
      `;
      return;
    }

    // 从 IndexedDB 获取录制数据
    const data = await loadFromIndexedDB(snapshotId);
    console.log('获取到的数据:', data);

    if (!data) {
      playerContainer.innerHTML = `
        <div style="padding: 60px; text-align: center;">
          <p style="font-size: 18px; color: #999;">没有找到录制数据</p>
          <p style="color: #999; margin-top: 10px;">请先进行录制</p>
          <p style="color: #999; font-size: 12px; margin-top: 10px;">调试: IndexedDB 数据为空, snapshotId: ${snapshotId}</p>
        </div>
      `;
      return;
    }

    events = data.events;
    url = data.url;
    timestamp = data.startTime;

    // 更新信息
    urlInfo.textContent = url || '未知';
    eventCountInfo.textContent = events.length;
    timestampInfo.textContent = new Date(timestamp).toLocaleString('zh-CN');

    // 创建播放器
    player = new rrwebPlayer({
      target: playerContainer,
      props: {
        events: events,
        autoPlay: true,
        showController: true,
        showDebug: true,
        skipInactive: false,
        // 添加默认配置确保正确显示
        maxMemory: 1000, // MB
        mouseTail: {
          duration: 500,
          lineCap: 'round',
          lineWidth: 3,
          strokeStyle: 'rgba(75, 200, 150, 0.5)',
        },
        // 不设置固定宽高，让播放器自适应内容
      }
    });

    // 输出调试信息
    console.log('=== 回放调试信息 ===');
    console.log('事件数量:', events.length);
    console.log('原始 URL:', url);

    // 查找维度事件以确定页面尺寸
    const metaEvents = events.filter(e => e.type === 4); // Meta event
    console.log('Meta 事件数量:', metaEvents.length);
    if (metaEvents.length > 0) {
      console.log('第一个 Meta 事件:', metaEvents[0]);
    }

    // 等待播放器完全渲染后进行处理
    setTimeout(() => {
      optimizePlayerSize();
      autoFitToScreen();
      applyZoom();
      logPlayerDimensions();
    }, 1000);

    // 添加播放器事件监听
    playerContainer.addEventListener('ready', () => {
      console.log('播放器已准备就绪');
      optimizePlayerSize();
      applyZoom();
    });

    // 优化播放器尺寸
    function optimizePlayerSize() {
      const wrapper = playerContainer.querySelector('div > div');
      if (!wrapper) {
        console.error('找不到内容包装器');
        return;
      }

      console.log('开始优化播放器尺寸...');

      // 移除固定尺寸限制
      wrapper.style.width = 'auto';
      wrapper.style.height = 'auto';
      wrapper.style.maxWidth = 'none';
      wrapper.style.maxHeight = 'none';
      wrapper.style.position = 'relative'; // 改为 relative
      wrapper.style.overflow = 'visible';

      console.log('已移除固定尺寸限制');

      // 修复内部 iframe 的定位问题 - 这是关键！
      const iframe = playerContainer.querySelector('iframe');
      if (iframe) {
        console.log('修复 iframe 定位...');
        console.log('iframe 原始位置:', iframe.getBoundingClientRect());

        // 强制重置 iframe 的位置
        iframe.style.position = 'absolute';
        iframe.style.left = '0';
        iframe.style.top = '0';
        iframe.style.transform = 'none';
        iframe.style.transformOrigin = 'top left';

        // 确保 iframe 可见
        iframe.style.width = '100%';
        iframe.style.height = '100%';
        iframe.style.minWidth = '800px';
        iframe.style.minHeight = '600px';
        iframe.style.overflow = 'auto';

        console.log('iframe 定位已修复');
        console.log('iframe 新位置:', iframe.getBoundingClientRect());
      }

      // 检查所有子元素
      const allChildren = wrapper.querySelectorAll('*');
      console.log('检查所有子元素...');
      allChildren.forEach((child, index) => {
        const rect = child.getBoundingClientRect();
        if (rect.x < -100 || rect.y < -100) {
          console.warn('发现异常定位的子元素:', index, child.tagName, rect);
          child.style.position = 'static';
          child.style.left = 'auto';
          child.style.top = 'auto';
        }
      });

      console.log('播放器尺寸优化完成');
    }

    // 定期输出播放器尺寸
    function logPlayerDimensions() {
      const wrapper = playerContainer.querySelector('div > div');
      if (wrapper) {
        console.log('=== 播放器尺寸 ===');
        console.log('播放器容器尺寸:', playerContainer.getBoundingClientRect());
        console.log('内容包装器尺寸:', wrapper.getBoundingClientRect());
        console.log('内容包装器样式:', {
          width: wrapper.style.width,
          height: wrapper.style.height,
          transform: wrapper.style.transform
        });
      }

      // 检查 rrweb player 的内部元素
      const iframe = playerContainer.querySelector('iframe');
      if (iframe) {
        console.log('iframe 尺寸:', iframe.getBoundingClientRect());
        console.log('iframe 样式:', {
          width: iframe.style.width,
          height: iframe.style.height,
          position: iframe.style.position,
          left: iframe.style.left,
          top: iframe.style.top
        });
      }
    }

    // 播放/暂停
    playPauseBtn.addEventListener('click', () => {
      if (isPlaying) {
        player.pause();
        playPauseBtn.textContent = '▶️ 播放';
      } else {
        player.play();
        playPauseBtn.textContent = '⏸️ 暂停';
      }
      isPlaying = !isPlaying;
    });

    // 重新播放
    restartBtn.addEventListener('click', () => {
      console.log('重新播放，player 对象:', player);
      console.log('player 的方法:', Object.getOwnPropertyNames(Object.getPrototypeOf(player)));

      // 尝试不同的 rrweb-player API
      try {
        if (typeof player.goto === 'function') {
          player.goto(0); // rrweb-player 可能使用 goto 而不是 seek
        } else if (typeof player.play === 'function') {
          player.play(0); // 尝试 play(0) 重新开始
        } else if (typeof player.seek === 'function') {
          player.seek(0);
        } else if (typeof player.reset === 'function') {
          player.reset();
        }

        player.play();
        isPlaying = true;
        playPauseBtn.textContent = '⏸️ 暂停';
        console.log('重新播放成功');
      } catch (error) {
        console.error('重新播放失败:', error);
      }
    });

    // 强制修复定位
    document.getElementById('fixPositionBtn').addEventListener('click', () => {
      console.log('手动触发定位修复...');
      forceFixPosition();
      logPlayerDimensions();
    });

    // 强制定位修复函数
    function forceFixPosition() {
      const wrapper = playerContainer.querySelector('div > div');
      if (!wrapper) return;

      console.log('开始强制修复定位...');

      // 修复所有子元素
      const allElements = wrapper.querySelectorAll('*');
      allElements.forEach((el, index) => {
        const rect = el.getBoundingClientRect();

        // 如果元素在屏幕外，强制修复
        if (rect.x < -50 || rect.y < -50 || rect.x > 2000 || rect.y > 2000) {
          console.warn('修复异常元素:', index, el.tagName, el.className, rect);

          el.style.position = 'static';
          el.style.left = '0';
          el.style.top = '0';
          el.style.transform = 'none';

          // 对于 iframe，特殊处理
          if (el.tagName === 'IFRAME') {
            el.style.position = 'absolute';
            el.style.left = '0';
            el.style.top = '0';
            el.style.width = '100%';
            el.style.height = '100%';
          }
        }
      });

      console.log('强制修复完成');
    }

    // 自动适应
    document.getElementById('autoFitBtn').addEventListener('click', () => {
      autoFitToScreen();
    });

    // 放大
    zoomInBtn.addEventListener('click', () => {
      if (currentZoom < 2) {
        currentZoom += 0.1;
        applyZoom();
      }
    });

    // 缩小
    zoomOutBtn.addEventListener('click', () => {
      if (currentZoom > 0.5) {
        currentZoom -= 0.1;
        applyZoom();
      }
    });

    // 重置缩放
    zoomResetBtn.addEventListener('click', () => {
      currentZoom = 1;
      applyZoom();
    });

    // 应用缩放
    function applyZoom() {
      const wrapper = playerContainer.querySelector('div > div');
      if (wrapper) {
        wrapper.style.transform = `scale(${currentZoom})`;
        wrapper.style.transformOrigin = 'top left';
        wrapper.style.transition = 'transform 0.3s ease';
        wrapper.style.display = 'inline-block'; // 确保内容可见

        console.log('应用缩放:', currentZoom);
      }
      zoomLevelSpan.textContent = `${Math.round(currentZoom * 100)}%`;
    }

    // 自动调整缩放以适应屏幕
    function autoFitToScreen() {
      const wrapper = playerContainer.querySelector('div > div');
      if (!wrapper) return;

      // 获取容器和内容的尺寸
      const containerRect = playerContainer.getBoundingClientRect();
      const wrapperRect = wrapper.getBoundingClientRect();

      console.log('容器尺寸:', containerRect.width, 'x', containerRect.height);
      console.log('内容尺寸:', wrapperRect.width, 'x', wrapperRect.height);

      // 计算需要的缩放比例
      const scaleX = (containerRect.width - 40) / wrapperRect.width;
      const scaleY = (containerRect.height - 40) / wrapperRect.height;
      const autoZoom = Math.min(scaleX, scaleY, 1); // 不放大，只缩小

      if (autoZoom < 1 && autoZoom > 0.1) {
        console.log('自动调整缩放:', autoZoom);
        currentZoom = autoZoom;
        applyZoom();
      }
    }

    // 下载视频（导出 JSON）
    downloadBtn.addEventListener('click', () => {
      const dataStr = JSON.stringify({
        version: 1,
        type: 'singlePage',
        exportedAt: Date.now(),
        snapshot: {
          url: url,
          title: data.title,
          startTime: data.startTime,
          endTime: data.endTime,
          events: events,
          eventCount: events.length
        }
      }, null, 2);
      const blob = new Blob([dataStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `recording-${timestamp}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

  } catch (error) {
    console.error('加载回放失败:', error);
    playerContainer.innerHTML = `
      <div style="padding: 60px; text-align: center;">
        <p style="font-size: 18px; color: #f44336;">加载回放失败</p>
        <p style="color: #999; margin-top: 10px;">${error.message}</p>
      </div>
    `;
  }
});
