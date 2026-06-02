// replay-crosspage.js - 跨页录制回放逻辑

document.addEventListener('DOMContentLoaded', async () => {
  console.log('[CrossPage Replay] 页面已加载');

  const playerContainer = document.getElementById('player');
  const playPauseBtn = document.getElementById('playPauseBtn');
  const restartBtn = document.getElementById('restartBtn');
  const downloadBtn = document.getElementById('downloadBtn');
  const zoomInBtn = document.getElementById('zoomInBtn');
  const zoomOutBtn = document.getElementById('zoomOutBtn');
  const zoomResetBtn = document.getElementById('zoomResetBtn');
  const zoomLevelSpan = document.getElementById('zoomLevel');
  const autoFitBtn = document.getElementById('autoFitBtn');
  const fixPositionBtn = document.getElementById('fixPositionBtn');
  const recordingInfo = document.getElementById('recordingInfo');
  const urlInfo = document.getElementById('urlInfo');
  const pageCountInfo = document.getElementById('pageCountInfo');
  const eventCountInfo = document.getElementById('eventCountInfo');
  const durationInfo = document.getElementById('durationInfo');
  const chaptersPanel = document.getElementById('chaptersPanel');
  const chaptersToggle = document.getElementById('chaptersToggle');
  const chaptersContent = document.getElementById('chaptersContent');
  const pageIndicator = document.getElementById('pageIndicator');

  let player = null;
  let isPlaying = true;
  let currentZoom = 1;
  let allEvents = [];
  let chapters = [];
  let sourceSnapshots = [];
  let indexedDBStorage = null;
  let currentWindowId = 0;

  // 从 URL 参数获取 windowId
  const urlParams = new URLSearchParams(window.location.search);
  currentWindowId = parseInt(urlParams.get('windowId')) || 0;

  console.log('[CrossPage Replay] 目标窗口ID:', currentWindowId);

  if (!currentWindowId) {
    showError('错误：缺少窗口ID参数');
    return;
  }

  // 初始化 IndexedDB
  try {
    indexedDBStorage = new IndexedDBStorage();
    await indexedDBStorage.open();
    console.log('[CrossPage Replay] IndexedDB 初始化成功');
  } catch (error) {
    console.error('[CrossPage Replay] IndexedDB 初始化失败:', error);
    showError('IndexedDB 初始化失败: ' + error.message);
    return;
  }

  // 加载并合并多页面事件
  try {
    await loadCrossPageRecording();
  } catch (error) {
    console.error('[CrossPage Replay] 加载录制失败:', error);
    showError('加载录制失败: ' + error.message);
  }

  // 设置章节面板折叠
  chaptersToggle.addEventListener('click', () => {
    chaptersPanel.classList.toggle('collapsed');
    chaptersToggle.textContent = chaptersPanel.classList.contains('collapsed') ? '+' : '−';
  });

  // 加载跨页录制数据
  async function loadCrossPageRecording() {
    console.log('[CrossPage Replay] 开始加载多页面数据...');

    // 从 IndexedDB 获取所有页面的事件
    const snapshots = await indexedDBStorage.getSnapshotsByWindow(currentWindowId);

    if (!snapshots || snapshots.length === 0) {
      showError('没有找到录制数据');
      return;
    }

    sourceSnapshots = snapshots;

    console.log('[CrossPage Replay] 获取到快照数量:', snapshots.length);

    // 合并所有页面事件
    allEvents = [];
    chapters = [];
    let totalEventCount = 0;
    let firstTimestamp = null;
    let lastTimestamp = null;

    snapshots.forEach((snapshot, index) => {
      console.log(`[CrossPage Replay] 处理页面 ${index + 1}:`, snapshot.title);

      const pageEvents = Array.isArray(snapshot.events) ? snapshot.events : [];

      // 记录第一个时间戳
      if (firstTimestamp === null && pageEvents.length > 0) {
        firstTimestamp = pageEvents[0].timestamp;
      }

      // 添加该页面的 rrweb 原始事件，不插入自定义事件，避免播放器无法识别
      allEvents.push(...pageEvents);
      totalEventCount += pageEvents.length;

      // 记录最后时间戳
      if (pageEvents.length > 0) {
        lastTimestamp = pageEvents[pageEvents.length - 1].timestamp;
      }

      // 记录章节信息
      chapters.push({
        index: index,
        title: snapshot.title || snapshot.url,
        url: snapshot.url,
        startTime: pageEvents[0]?.timestamp || snapshot.startTime,
        eventCount: pageEvents.length,
        duration: snapshot.endTime - snapshot.startTime
      });
    });

    // 按时间戳排序
    allEvents.sort((a, b) => a.timestamp - b.timestamp);

    console.log('[CrossPage Replay] 合并完成，总事件数:', allEvents.length);

    if (allEvents.length === 0) {
      showError('录制数据中没有可回放的 rrweb 事件');
      return;
    }

    // 计算时长
    const duration = lastTimestamp && firstTimestamp
      ? Math.round((lastTimestamp - firstTimestamp) / 1000)
      : 0;

    // 更新信息显示
    recordingInfo.textContent = `${snapshots.length} 个页面 • ${totalEventCount} 个事件${duration > 0 ? ' • ' + formatDuration(duration) : ''}`;
    pageCountInfo.textContent = snapshots.length;
    eventCountInfo.textContent = totalEventCount;
    durationInfo.textContent = duration > 0 ? formatDuration(duration) : '-';

    // 初始化播放器
    player = new rrwebPlayer({
      target: playerContainer,
      props: {
        events: allEvents,
        autoPlay: true,
        showController: true,
        showDebug: false,
        skipInactive: false,
        maxMemory: 1000,
        mouseTail: {
          duration: 500,
          lineCap: 'round',
          lineWidth: 3,
          strokeStyle: 'rgba(75, 200, 150, 0.5)',
        },
      }
    });

    console.log('[CrossPage Replay] 播放器初始化成功');

    // 显示章节列表
    renderChapterList();

    // 监听播放器事件以更新页面指示器
    setupPlayerListeners();

    // 等待播放器完全渲染后优化尺寸
    setTimeout(() => {
      optimizePlayerSize();
      autoFitToScreen();
      applyZoom();
    }, 1000);

    // 设置按钮事件
    setupButtonListeners();
  }

  // 渲染章节列表
  function renderChapterList() {
    chaptersContent.innerHTML = chapters.map((chapter, index) => `
      <div class="chapter-item" data-index="${index}" data-start-time="${chapter.startTime}">
        <div class="chapter-index">页面 ${chapter.index + 1}</div>
        <div class="chapter-title" title="${chapter.title}">${chapter.title}</div>
        <div class="chapter-url" title="${chapter.url}">${chapter.url}</div>
        <div class="chapter-stats">
          <span>${chapter.eventCount} 事件</span>
          <span>${formatDuration(Math.round(chapter.duration / 1000))}</span>
        </div>
      </div>
    `).join('');

    // 添加点击事件
    chaptersContent.querySelectorAll('.chapter-item').forEach((item, index) => {
      item.addEventListener('click', () => {
        const startTime = parseInt(item.dataset.startTime);
        jumpToChapter(index, startTime);
      });
    });

    console.log('[CrossPage Replay] 章节列表已渲染:', chapters.length);
  }

  // 跳转到指定章节
  function jumpToChapter(index, startTime) {
    if (!player) return;

    // 计算相对时间（从第一个事件开始）
    const firstEventTime = allEvents[0].timestamp;
    const relativeTime = startTime - firstEventTime;

    console.log('[CrossPage Replay] 跳转到章节:', index, '相对时间:', relativeTime);

    // 高亮当前章节
    chaptersContent.querySelectorAll('.chapter-item').forEach((item, i) => {
      item.classList.toggle('active', i === index);
    });

    // 跳转
    player.goto(relativeTime);

    // 确保播放
    if (!isPlaying) {
      player.play();
      isPlaying = true;
      playPauseBtn.textContent = '⏸️ 暂停';
    }
  }

  // 设置播放器事件监听
  function setupPlayerListeners() {
    // 监听时间更新，检测页面切换
    const checkTimeHandler = () => {
      if (!player) return;

      const currentTime = player.getCurrentTime() || 0;
      const firstEventTime = allEvents[0].timestamp;
      const currentTimestamp = currentTime + firstEventTime;

      // 查找当前所在的页面
      let currentPageIndex = 0;
      for (let i = chapters.length - 1; i >= 0; i--) {
        if (currentTimestamp >= chapters[i].startTime) {
          currentPageIndex = i;
          break;
        }
      }

      // 更新页面指示器
      updatePageIndicator(currentPageIndex);

      // 高亮当前章节
      chaptersContent.querySelectorAll('.chapter-item').forEach((item, i) => {
        item.classList.toggle('active', i === currentPageIndex);
      });
    };

    // 每秒检查一次
    setInterval(checkTimeHandler, 1000);
  }

  // 更新页面指示器
  function updatePageIndicator(pageIndex) {
    if (pageIndex < 0 || pageIndex >= chapters.length) return;

    const chapter = chapters[pageIndex];
    document.getElementById('pageIndicator').querySelector('.page-number').textContent = pageIndex + 1;
    document.getElementById('totalPages').textContent = chapters.length;
    document.getElementById('currentPageTitle').textContent = chapter.title;
    pageIndicator.classList.add('show');

    // 3秒后隐藏
    setTimeout(() => {
      pageIndicator.classList.remove('show');
    }, 3000);
  }

  // 设置按钮事件监听
  function setupButtonListeners() {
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
      if (player) {
        player.goto(0);
        player.play();
        isPlaying = true;
        playPauseBtn.textContent = '⏸️ 暂停';
      }
    });

    // 下载导出
    downloadBtn.addEventListener('click', () => {
      const dataStr = JSON.stringify({
        version: 1,
        type: 'crossPage',
        windowId: currentWindowId,
        pageCount: chapters.length,
        exportedAt: Date.now(),
        chapters: chapters,
        snapshots: sourceSnapshots.map(snapshot => ({
          url: snapshot.url,
          title: snapshot.title,
          startTime: snapshot.startTime,
          endTime: snapshot.endTime,
          events: snapshot.events,
          eventCount: snapshot.eventCount || snapshot.events?.length || 0
        }))
      }, null, 2);
      const blob = new Blob([dataStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `crosspage-recording-${currentWindowId}-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    // 缩放控制
    zoomInBtn.addEventListener('click', () => {
      if (currentZoom < 2) {
        currentZoom += 0.1;
        applyZoom();
      }
    });

    zoomOutBtn.addEventListener('click', () => {
      if (currentZoom > 0.5) {
        currentZoom -= 0.1;
        applyZoom();
      }
    });

    zoomResetBtn.addEventListener('click', () => {
      currentZoom = 1;
      applyZoom();
    });

    autoFitBtn.addEventListener('click', () => {
      autoFitToScreen();
    });

    fixPositionBtn.addEventListener('click', () => {
      forceFixPosition();
    });
  }

  // 应用缩放
  function applyZoom() {
    const wrapper = playerContainer.querySelector('div > div');
    if (wrapper) {
      wrapper.style.transform = `scale(${currentZoom})`;
      wrapper.style.transformOrigin = 'top left';
      wrapper.style.transition = 'transform 0.3s ease';
      wrapper.style.display = 'inline-block';
    }
    zoomLevelSpan.textContent = `${Math.round(currentZoom * 100)}%`;
  }

  // 自动适应
  function autoFitToScreen() {
    const wrapper = playerContainer.querySelector('div > div');
    if (!wrapper) return;

    const containerRect = playerContainer.getBoundingClientRect();
    const wrapperRect = wrapper.getBoundingClientRect();

    const scaleX = (containerRect.width - 40) / wrapperRect.width;
    const scaleY = (containerRect.height - 40) / wrapperRect.height;
    const autoZoom = Math.min(scaleX, scaleY, 1);

    if (autoZoom < 1 && autoZoom > 0.1) {
      currentZoom = autoZoom;
      applyZoom();
    }
  }

  // 优化播放器尺寸
  function optimizePlayerSize() {
    const wrapper = playerContainer.querySelector('div > div');
    if (!wrapper) return;

    wrapper.style.width = 'auto';
    wrapper.style.height = 'auto';
    wrapper.style.maxWidth = 'none';
    wrapper.style.maxHeight = 'none';
    wrapper.style.position = 'relative';
    wrapper.style.overflow = 'visible';

    // 修复 iframe 定位
    const iframe = playerContainer.querySelector('iframe');
    if (iframe) {
      iframe.style.position = 'absolute';
      iframe.style.left = '0';
      iframe.style.top = '0';
      iframe.style.transform = 'none';
      iframe.style.transformOrigin = 'top left';
      iframe.style.width = '100%';
      iframe.style.height = '100%';
      iframe.style.minWidth = '800px';
      iframe.style.minHeight = '600px';
      iframe.style.overflow = 'auto';
    }
  }

  // 强制修复定位
  function forceFixPosition() {
    const wrapper = playerContainer.querySelector('div > div');
    if (!wrapper) return;

    const allElements = wrapper.querySelectorAll('*');
    allElements.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.x < -50 || rect.y < -50 || rect.x > 2000 || rect.y > 2000) {
        el.style.position = 'static';
        el.style.left = '0';
        el.style.top = '0';
        el.style.transform = 'none';

        if (el.tagName === 'IFRAME') {
          el.style.position = 'absolute';
          el.style.left = '0';
          el.style.top = '0';
          el.style.width = '100%';
          el.style.height = '100%';
        }
      }
    });
  }

  // 格式化时长
  function formatDuration(seconds) {
    if (seconds < 60) {
      return `${seconds}秒`;
    } else if (seconds < 3600) {
      const minutes = Math.floor(seconds / 60);
      const secs = seconds % 60;
      return `${minutes}分${secs}秒`;
    } else {
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor((seconds % 3600) / 60);
      return `${hours}小时${minutes}分`;
    }
  }

  // 显示错误
  function showError(message) {
    playerContainer.innerHTML = `
      <div style="padding: 60px; text-align: center;">
        <p style="font-size: 18px; color: #f44336;">${message}</p>
      </div>
    `;
  }
});
