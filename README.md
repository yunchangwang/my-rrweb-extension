# RRWeb 浏览器录屏插件

使用 [rrweb](https://github.com/rrweb-io/rrweb) 实现的网页操作录屏 Chrome 插件。

## 功能特性

- ✅ **录制网页操作**：记录所有 DOM 变化、鼠标移动、点击、输入等
- ✅ **本地回放**：在浏览器中精确回放录制的操作
- ✅ **数据导出**：支持导出 JSON 格式的录制数据
- ✅ **实时状态**：显示录制状态和事件数量
- ✅ **轻量高效**：基于 rrweb，数据量小，性能优秀

## 安装步骤

### 1. 下载 rrweb 库

```bash
npm run download-rrweb
```

或手动下载：
- 下载 [rrweb.min.js](https://cdn.jsdelivr.net/npm/rrweb@latest/dist/rrweb.min.js) 到 `lib/rrweb.min.js`
- 下载 [rrweb-player.min.js](https://cdn.jsdelivr.net/npm/rrweb-player@latest/dist/index.js) 到 `lib/rrweb-player.min.js`

### 2. 加载到 Chrome

1. 打开 Chrome 浏览器
2. 访问 `chrome://extensions/`
3. 开启"开发者模式"
4. 点击"加载已解压的扩展程序"
5. 选择本项目目录

### 3. 创建图标（可选）

在 `icons/` 目录下添加以下尺寸的图标：
- `icon16.png` - 16x16
- `icon48.png` - 48x48
- `icon128.png` - 128x128

## 使用方法

1. **打开插件**：点击浏览器工具栏中的插件图标
2. **开始录制**：在要录制的页面上点击"开始录制"按钮
3. **进行操作**：在页面上执行需要录制的操作
4. **停止录制**：点击"停止录制"按钮
5. **回放查看**：点击"回放录制"在新标签页查看回放
6. **导出数据**：点击"导出数据"下载 JSON 文件

## 项目结构

```
my-rrweb-extension/
├── manifest.json          # 插件配置文件
├── background.js          # 后台服务
├── contentScript.js       # 注入网页的录屏脚本
├── popup.html             # 控制面板界面
├── popup.js               # 控制面板逻辑
├── popup.css              # 控制面板样式
├── replay.html            # 回放页面
├── replay.js              # 回放逻辑
├── replay.css             # 回放样式
├── lib/                   # 第三方库
│   ├── rrweb.min.js       # rrweb 核心库
│   └── rrweb-player.min.js # 回放器
├── icons/                 # 图标
└── package.json           # 项目配置
```

## 技术栈

- **rrweb**: 网页录屏核心库
- **Chrome Extension Manifest V3**: 浏览器插件 API
- **Vanilla JS**: 原生 JavaScript

## 注意事项

- 录制数据统一存储在本地 IndexedDB 中
- 每次录制会覆盖上一次的数据
- 某些网站可能会限制插件注入
- 敏感信息（密码）不会被记录
- **大数据支持**：使用 IndexedDB 存储回放数据，支持几百 MB 的录制数据，远超 localStorage 的 5-10MB 限制

## 后续优化方向

- [ ] 支持多个录制数据的管理
- [ ] 支持导出为视频格式
- [ ] 添加录制时长限制
- [ ] 支持云端存储
- [ ] 添加编辑和裁剪功能

## License

MIT
