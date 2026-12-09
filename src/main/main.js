const { app, BrowserWindow, ipcMain, dialog, shell, Menu, nativeTheme, clipboard, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
// 开发用：RN_USER_DATA 指定单独的数据目录，测试时不和正在运行的正式版抢同一份本地设置
if (process.env.RN_USER_DATA) app.setPath('userData', process.env.RN_USER_DATA);
const settings = require('./settings');
const { NoteStore } = require('./store');
const { notesToDocx } = require('./docx-export');

let mainWindow = null;
let store = null;
let watcher = null;
let currentSettings = settings.load();
let ignoreWatchUntil = 0; // 自己写文件引起的目录变化不必再通知界面刷新

const RENDERER = path.join(__dirname, '..', 'renderer');

// ---------- 窗口 ----------
function createMainWindow() {
  mainWindow = new BrowserWindow({
    // 自动截图测试时窗口在后台打开，不抢键盘，免得把正在打的字输进测试窗口
    ...(process.env.RN_SCREENSHOT ? { show: false } : {}),
    width: Number((process.env.RN_WINDOW_SIZE || '').split('x')[0]) || 1120,
    height: Number((process.env.RN_WINDOW_SIZE || '').split('x')[1]) || 740,
    minWidth: 760,
    minHeight: 480,
    title: '科研笔记',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 18 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1e1e' : '#f6f5f2',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadFile(path.join(RENDERER, 'index.html'));
  mainWindow.on('closed', () => (mainWindow = null));
  mainWindow.on('focus', () => send('notes-changed'));
  // 全屏时红绿灯按钮会隐藏，告诉页面收起为它们留的空白
  mainWindow.on('enter-full-screen', () => send('fullscreen', true));
  mainWindow.on('leave-full-screen', () => send('fullscreen', false));
  mainWindow.webContents.on('did-finish-load', () => send('fullscreen', mainWindow.isFullScreen()));
  // 正文里的链接交给系统浏览器，不在应用里跳走
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e) => e.preventDefault());
}

function showMainWindow() {
  if (!mainWindow) createMainWindow();
  if (process.env.RN_SCREENSHOT) { mainWindow.showInactive(); return; }
  mainWindow.show();
  mainWindow.focus();
}

function send(channel, ...args) {
  if (mainWindow) mainWindow.webContents.send(channel, ...args);
}

// 外部改了文件夹里的笔记（Finder、别的编辑器、iCloud 同步）时自动刷新
function watchNotesDir() {
  if (watcher) watcher.close();
  let timer = null;
  try {
    watcher = fs.watch(store.dir, () => {
      if (Date.now() < ignoreWatchUntil) return;
      clearTimeout(timer);
      timer = setTimeout(() => send('notes-changed'), 300);
    });
  } catch (err) {
    console.error('无法监听目录', err);
  }
}

function quietWrite(fn) {
  ignoreWatchUntil = Date.now() + 800;
  return fn();
}

// ---------- 首次运行的说明笔记 ----------
function ensureWelcomeNote() {
  if (store.list().length > 0) return;
  store.addTopic('使用说明', 'blue');
  store.save({
    topics: ['使用说明'],
    content: [
      '欢迎使用科研笔记',
      '',
      '这是一个只放科研笔记的小本子，用法和 Mac 自带的备忘录差不多。',
      '',
      '## 基本用法',
      '',
      '- 按 **⌘N** 新建一条笔记。**第一行就是标题**，直接开始写即可，不用单独填标题。',
      '- 每条笔记会自动记下创建时间，显示在正文上方；左边列表按「今天、昨天、过去 7 天、按月」分组。',
      '- 正文上方的「+ 主题」给笔记加主题。一条笔记可以同时属于好几个主题，比如「单细胞」和「组会」。',
      '- 左栏点某个主题，只看这个主题下的笔记；右键主题可以改名、换颜色、删除。',
      '- 笔记会自动保存，不需要按保存键。',
      '',
      '## 写法',
      '',
      '- [x] 工具条上有标题、粗体、列表、清单、引用、代码、高亮',
      '- [ ] 清单前面的小圆圈可以直接点着勾选',
      '- [ ] 截图或实验照片可以直接粘贴（⌘V）或拖进来',
      '',
      '> 所有笔记都是普通的 Markdown 文件，放在「文稿/科研笔记」文件夹里，文件名以日期开头。换电脑或换软件时，直接拷走这个文件夹即可。',
    ].join('\n'),
  });
}

// ---------- IPC ----------
function registerIpc() {
  ipcMain.handle('state:load', () => ({
    notes: store.list(),
    topics: store.listTopics(),
    notesDir: store.dir,
  }));
  ipcMain.handle('notes:save', (_e, note) => quietWrite(() => store.save(note)));
  ipcMain.handle('notes:delete', (_e, id) => quietWrite(() => store.remove(id)));
  ipcMain.handle('notes:reveal', (_e, id) => store.reveal(id));
  ipcMain.handle('notes:discardIfEmpty', (_e, id) => quietWrite(() => store.discardIfEmpty(id)));

  ipcMain.handle('topics:add', (_e, { name, color }) => quietWrite(() => store.addTopic(name, color)));
  ipcMain.handle('topics:color', (_e, { name, color }) => quietWrite(() => store.setTopicColor(name, color)));
  ipcMain.handle('topics:rename', (_e, { from, to }) => quietWrite(() => store.renameTopic(from, to)));
  ipcMain.handle('topics:delete', (_e, name) => quietWrite(() => store.deleteTopic(name)));

  // 粘贴或拖入的图片：存进 attachments/，返回相对路径
  ipcMain.handle('attach:save', (_e, { bytes, ext }) => quietWrite(() => store.saveAttachment(Buffer.from(bytes), ext)));
  // 裁剪图片：rect 是原图像素坐标。另存成新文件，原图留着，可以还原
  ipcMain.handle('attach:crop', (_e, { rel, rect }) => {
    try {
      const file = path.resolve(store.dir, decodeURI(String(rel || '')));
      if (!file.startsWith(path.resolve(store.dir) + path.sep) || !fs.existsSync(file)) return { ok: false, error: '找不到这张图片的文件' };
      const img = nativeImage.createFromPath(file);
      if (img.isEmpty()) return { ok: false, error: '这种图片格式暂时不能裁剪（支持 PNG、JPG）' };
      const { width, height } = img.getSize();
      const x = Math.max(0, Math.min(width - 1, Math.round(rect.x)));
      const y = Math.max(0, Math.min(height - 1, Math.round(rect.y)));
      const w = Math.max(1, Math.min(width - x, Math.round(rect.width)));
      const h = Math.max(1, Math.min(height - y, Math.round(rect.height)));
      const cropped = img.crop({ x, y, width: w, height: h });
      const jpg = /\.jpe?g$/i.test(file);
      const newRel = quietWrite(() => store.saveAttachment(jpg ? cropped.toJPEG(92) : cropped.toPNG(), jpg ? 'jpg' : 'png'));
      return { ok: true, rel: newRel, width: w, height: h };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
  ipcMain.handle('attach:clipboardImage', () => {
    const img = clipboard.readImage();
    if (img.isEmpty()) return null;
    return quietWrite(() => store.saveAttachment(img.toPNG(), 'png'));
  });

  ipcMain.handle('export:docx', async (_e, ids) => {
    const all = store.list();
    const notes = ids.map((id) => all.find((n) => n.id === id)).filter(Boolean);
    if (notes.length === 0) return { ok: false, error: '没有可导出的笔记' };
    const today = new Date().toISOString().slice(0, 10);
    const defaultName = notes.length === 1 ? `${safeFileName(notes[0].title)}.docx` : `科研笔记 ${today}.docx`;
    const res = await dialog.showSaveDialog(mainWindow, {
      title: '导出为 Word 文档',
      defaultPath: path.join(app.getPath('downloads'), defaultName),
      filters: [{ name: 'Word 文档', extensions: ['docx'] }],
    });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };
    try {
      fs.writeFileSync(res.filePath, await notesToDocx(notes, { baseDir: store.dir }));
      shell.showItemInFolder(res.filePath);
      return { ok: true, count: notes.length };
    } catch (err) {
      console.error('导出失败', err);
      return { ok: false, error: err.message };
    }
  });

  // 专注模式需要让窗口进入 / 退出 Mac 全屏
  ipcMain.handle('window:setFullScreen', (_e, on) => {
    if (mainWindow) mainWindow.setFullScreen(!!on);
  });
  ipcMain.handle('settings:chooseDir', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择笔记保存位置',
      defaultPath: store.dir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    currentSettings = settings.save({ notesDir: res.filePaths[0] });
    store.setDir(currentSettings.notesDir);
    watchNotesDir();
    return store.dir;
  });
  ipcMain.handle('notes:openDir', () => shell.openPath(store.dir));
  ipcMain.handle('clipboard:readText', () => clipboard.readText());
  ipcMain.handle('shell:openExternal', (_e, url) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });
}

function safeFileName(name) {
  return String(name || '未命名').replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || '未命名';
}

// ---------- 菜单 ----------
function buildMenu() {
  const go = (channel, ...args) => () => { showMainWindow(); send(channel, ...args); };
  const template = [
    {
      label: app.name,
      submenu: [
        { role: 'about', label: '关于科研笔记' },
        { type: 'separator' },
        { role: 'hide', label: '隐藏' },
        { role: 'hideOthers', label: '隐藏其他' },
        { role: 'unhide', label: '全部显示' },
        { type: 'separator' },
        { role: 'quit', label: '退出科研笔记' },
      ],
    },
    {
      label: '文件',
      submenu: [
        { label: '新建笔记', accelerator: 'Cmd+N', click: go('new-note') },
        { label: '新建主题…', accelerator: 'Cmd+Shift+N', click: go('new-topic') },
        { type: 'separator' },
        { label: '导出当前笔记为 Word…', accelerator: 'Cmd+Shift+E', click: go('export-current') },
        { label: '导出当前列表为 Word…', click: go('export-list') },
        { type: 'separator' },
        { label: '在 Finder 中显示笔记文件夹', click: () => shell.openPath(store.dir) },
        { label: '更改笔记保存位置…', click: go('choose-dir') },
        { type: 'separator' },
        { role: 'close', label: '关闭窗口' },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '拷贝' },
        { role: 'paste', label: '粘贴' },
        { label: '粘贴为纯文本', accelerator: 'Cmd+Alt+Shift+V', click: go('paste-plain') },
        { role: 'selectAll', label: '全选' },
        { type: 'separator' },
        { label: '搜索', accelerator: 'Cmd+F', click: go('focus-search') },
      ],
    },
    {
      label: '格式',
      submenu: [
        { label: '标题', accelerator: 'Cmd+Shift+T', click: go('format', 'h1') },
        { label: '小标题', accelerator: 'Cmd+Shift+H', click: go('format', 'h2') },
        { label: '正文', accelerator: 'Cmd+Shift+B', click: go('format', 'p') },
        { type: 'separator' },
        { label: '清单', accelerator: 'Cmd+Shift+L', click: go('format', 'checklist') },
        { label: '勾选 / 取消勾选', accelerator: 'Cmd+Shift+U', click: go('format', 'toggle-check') },
        { label: '项目符号列表', accelerator: 'Cmd+Shift+7', click: go('format', 'ul') },
        { label: '编号列表', accelerator: 'Cmd+Shift+8', click: go('format', 'ol') },
        { type: 'separator' },
        { label: '粗体', accelerator: 'Cmd+B', click: go('format', 'bold') },
        { label: '斜体', accelerator: 'Cmd+I', click: go('format', 'italic') },
        { label: '删除线', accelerator: 'Cmd+Shift+X', click: go('format', 'strikeThrough') },
        { label: '高亮', accelerator: 'Cmd+Shift+M', click: go('format', 'highlight') },
      ],
    },
    {
      label: '显示',
      submenu: [
        { label: '显示/隐藏主题栏', accelerator: 'Cmd+Alt+S', click: go('toggle-sidebar') },
        { label: '显示/隐藏笔记列表', accelerator: 'Cmd+Alt+L', click: go('toggle-list') },
        { label: '专注模式', accelerator: 'Cmd+Alt+F', click: go('toggle-focus') },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' },
        { role: 'toggleDevTools', label: '开发者工具' },
      ],
    },
    { label: '窗口', role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- 生命周期 ----------
app.whenReady().then(() => {
  // 开发 / 测试用：RN_NOTES_DIR 临时指定笔记文件夹（不写入设置）
  const dir = process.env.RN_NOTES_DIR || currentSettings.notesDir;
  store = new NoteStore(dir);
  ensureWelcomeNote();
  registerIpc();
  buildMenu();
  createMainWindow();
  watchNotesDir();
  if (process.env.RN_SCREENSHOT) devScreenshot(process.env.RN_SCREENSHOT);
});

// 开发用：等界面渲染好后截图并退出
async function devScreenshot(file) {
  await new Promise((r) => setTimeout(r, Number(process.env.RN_SCREENSHOT_DELAY) || 1800));
  // RN_ZOOM 小于 1 时，页面按更宽的窗口排版（用来在小屏幕上检查大屏效果）
  if (process.env.RN_ZOOM) mainWindow.webContents.setZoomFactor(Number(process.env.RN_ZOOM));
  if (process.env.RN_SCREENSHOT_JS) {
    const out = await mainWindow.webContents.executeJavaScript(process.env.RN_SCREENSHOT_JS).catch((err) => 'JS 出错：' + err.message);
    if (out !== undefined) fs.writeFileSync(file + '.txt', typeof out === 'string' ? out : JSON.stringify(out, null, 2));
    await new Promise((r) => setTimeout(r, 600));
  }
  fs.writeFileSync(file, (await mainWindow.webContents.capturePage()).toPNG());
  app.quit();
}

app.on('activate', () => showMainWindow());
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => watcher && watcher.close());
