// 预加载脚本：向页面暴露有限的接口，并负责 Markdown 和可编辑文档之间的来回转换。
const { contextBridge, ipcRenderer } = require('electron');
const { marked } = require('marked');
const hljs = require('highlight.js');
const createDOMPurify = require('dompurify');
const TurndownService = require('turndown');

const DOMPurify = createDOMPurify(window);

// ---------- Markdown → HTML ----------
const renderer = new marked.Renderer();
renderer.code = ({ text, lang }) => {
  const language = lang && hljs.getLanguage(lang) ? lang : null;
  const html = language ? hljs.highlight(text, { language }).value : escapeHtml(text);
  return `<pre><code class="hljs${language ? ' language-' + language : ''}">${html}</code></pre>`;
};
// 清单：不用原生复选框，交给界面画成可点的圆圈（和备忘录一样）
renderer.checkbox = () => '';
renderer.listitem = function (item) {
  const body = this.parser.parse(item.tokens, !!item.loose);
  if (item.task) return `<li class="todo" data-done="${item.checked ? 'true' : 'false'}">${body}</li>\n`;
  return `<li>${body}</li>\n`;
};

// ==文字== 高亮（Obsidian 等工具通用的写法）
marked.use({
  extensions: [
    {
      name: 'highlight',
      level: 'inline',
      start: (src) => src.indexOf('=='),
      tokenizer(src) {
        const m = /^==(?!=)([\s\S]+?)==/.exec(src);
        if (m) return { type: 'highlight', raw: m[0], tokens: this.lexer.inlineTokens(m[1]) };
        return undefined;
      },
      renderer(token) {
        return `<mark>${this.parser.parseInline(token.tokens)}</mark>`;
      },
    },
  ],
});
marked.setOptions({ renderer, gfm: true, breaks: true });

function escapeHtml(s) {
  return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

function renderMarkdown(text) {
  const html = marked.parse(String(text || ''));
  return DOMPurify.sanitize(html, { ADD_TAGS: ['mark'], ADD_ATTR: ['data-done', 'data-src', 'data-color', 'data-align', 'data-orig'] });
}

// ---------- HTML → Markdown ----------
const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
  strongDelimiter: '**',
  emDelimiter: '*',
  hr: '---',
});
// 后加的规则优先级更高：通用规则先加，特例后加
turndown.addRule('bareSpan', { filter: ['span', 'font'], replacement: (content) => content });
turndown.addRule('strike', { filter: ['del', 's', 'strike'], replacement: (c) => (c.trim() ? '~~' + c + '~~' : c) });
// 高亮：黄色写成通用的 ==文字==，其他颜色写成 <mark data-color="…">（Markdown 允许行内 HTML）
turndown.addRule('highlight', {
  filter: 'mark',
  replacement: (c, node) => {
    if (!c.trim()) return c;
    const color = safeColor(node.getAttribute('data-color'));
    return color ? `<mark data-color="${color}">${c}</mark>` : '==' + c + '==';
  },
});
// 文字颜色
turndown.addRule('fontColor', {
  filter: (n) => n.nodeName === 'SPAN' && !!safeColor(n.getAttribute('data-color')),
  replacement: (c, node) => (c.trim() ? `<span data-color="${safeColor(node.getAttribute('data-color'))}">${c}</span>` : c),
});
function safeColor(v) {
  return /^[a-z]+$/.test(v || '') ? v : '';
}
// 图片：界面里用的是绝对路径，存盘时换回 attachments/ 相对路径。
// 调过大小或对齐的写成 <img … width="50%" data-align="center">（Markdown 允许 HTML），没调过的保持 ![](…)
turndown.addRule('image', {
  filter: 'img',
  replacement: (_c, node) => {
    const src = node.getAttribute('data-src') || node.getAttribute('src') || '';
    if (!src) return '';
    const url = encodeURI(decodeURI(src));
    const alt = node.getAttribute('alt') || '';
    const w = (node.getAttribute('width') || '').trim();
    const width = /^\d{1,3}%$/.test(w) ? w : '';
    const align = ['center', 'right'].includes(node.getAttribute('data-align')) ? node.getAttribute('data-align') : '';
    // 裁剪过的图片记着原图，方便还原
    const orig = /^attachments\/[^"<>]+$/.test(node.getAttribute('data-orig') || '') ? node.getAttribute('data-orig') : '';
    if (!width && !align && !orig) return `![${alt}](${url})`;
    return `<img src="${url}" alt="${alt.replace(/"/g, '&quot;')}"${width ? ` width="${width}"` : ''}${align ? ` data-align="${align}"` : ''}${orig ? ` data-orig="${orig}"` : ''}>`;
  },
});
// 代码块：统一自己处理。编辑时回车会在 <pre> 里插 <br>，turndown 默认按 textContent 取文字会把多行粘成一行；
// 工具条「代码块」生成的 <pre> 里也没有 <code>，默认规则不认
turndown.addRule('codeBlock', {
  filter: 'pre',
  replacement: (_c, node) => {
    const code = node.querySelector('code');
    const lang = ((code && code.className.match(/language-([\w+-]+)/)) || [])[1] || '';
    const copy = node.cloneNode(true);
    copy.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
    const text = copy.textContent.replace(/\n+$/, '');
    return '\n\n```' + lang + '\n' + text + '\n```\n\n';
  },
});
// 表格写成 GFM 表格（turndown 默认不认表格，会把格子里的字挤成一行）
turndown.addRule('table', {
  filter: 'table',
  replacement: (_c, node) => {
    const rows = [...node.querySelectorAll('tr')];
    if (!rows.length) return '';
    const cell = (td) => turndown.turndown(td.innerHTML).replace(/\n+/g, ' ').replace(/\|/g, '\\|').trim();
    const matrix = rows.map((tr) => [...tr.children].filter((c) => /^(TD|TH)$/.test(c.nodeName)).map(cell));
    const n = Math.max(1, ...matrix.map((r) => r.length));
    const pad = (r) => { const x = r.slice(); while (x.length < n) x.push(''); return x; };
    const heads = [...rows[0].children].filter((c) => /^(TD|TH)$/.test(c.nodeName));
    const align = pad(heads.map((c) => {
      const a = (c.getAttribute('align') || c.style.textAlign || '').toLowerCase();
      return a === 'center' ? ':---:' : a === 'right' ? '---:' : '---';
    })).map((a) => a || '---');
    const line = (r) => '| ' + pad(r).join(' | ') + ' |';
    return '\n\n' + [line(matrix[0]), '| ' + align.join(' | ') + ' |', ...matrix.slice(1).map(line)].join('\n') + '\n\n';
  },
});
turndown.remove(['style', 'script', 'meta', 'title', 'button']);

// 清单项写成 GFM 任务列表：- [ ] / - [x]
turndown.addRule('todo', {
  filter: (n) => n.nodeName === 'LI' && n.classList.contains('todo'),
  replacement: (content, node) => {
    content = content.replace(/^\n+/, '').replace(/\n+$/, '\n').replace(/\n/gm, '\n    ');
    const box = node.getAttribute('data-done') === 'true' ? '[x] ' : '[ ] ';
    return '- ' + box + content + (node.nextSibling && !/\n$/.test(content) ? '\n' : '');
  },
});

function htmlToMarkdown(html) {
  return turndown
    .turndown(String(html || '').replace(/\u200b/g, '')) // 粘贴时垫的零宽字符不存盘
    // turndown 会把列表符号后补成多个空格，统一收回成一个，避免每次保存都改写文件
    .replace(/^([ \t]*)([-*+]|\d+\.)[ \t]{2,}/gm, '$1$2 ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ---------- 对页面暴露的接口 ----------
function on(channel, handler) {
  ipcRenderer.on(channel, (_event, ...args) => handler(...args));
}

contextBridge.exposeInMainWorld('api', {
  loadState: () => ipcRenderer.invoke('state:load'),
  saveNote: (note) => ipcRenderer.invoke('notes:save', note),
  deleteNote: (id) => ipcRenderer.invoke('notes:delete', id),
  discardIfEmpty: (id) => ipcRenderer.invoke('notes:discardIfEmpty', id),
  revealNote: (id) => ipcRenderer.invoke('notes:reveal', id),
  openNotesDir: () => ipcRenderer.invoke('notes:openDir'),
  chooseDir: () => ipcRenderer.invoke('settings:chooseDir'),

  addTopic: (name, color) => ipcRenderer.invoke('topics:add', { name, color }),
  setTopicColor: (name, color) => ipcRenderer.invoke('topics:color', { name, color }),
  renameTopic: (from, to) => ipcRenderer.invoke('topics:rename', { from, to }),
  deleteTopic: (name) => ipcRenderer.invoke('topics:delete', name),

  saveAttachment: (bytes, ext) => ipcRenderer.invoke('attach:save', { bytes, ext }),
  saveClipboardImage: () => ipcRenderer.invoke('attach:clipboardImage'),
  cropImage: (rel, rect) => ipcRenderer.invoke('attach:crop', { rel, rect }),
  onFullscreen: (handler) => on('fullscreen', handler),

  exportDocx: (ids) => ipcRenderer.invoke('export:docx', ids),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),

  renderMarkdown,
  htmlToMarkdown,

  onNotesChanged: (fn) => on('notes-changed', fn),
  onNewNote: (fn) => on('new-note', fn),
  onNewTopic: (fn) => on('new-topic', fn),
  onFocusSearch: (fn) => on('focus-search', fn),
  onExportCurrent: (fn) => on('export-current', fn),
  onExportList: (fn) => on('export-list', fn),
  onChooseDir: (fn) => on('choose-dir', fn),
  onFormat: (fn) => on('format', fn),
  onPastePlain: (fn) => on('paste-plain', fn),
  readClipboardText: () => ipcRenderer.invoke('clipboard:readText'),
  onToggleSidebar: (fn) => on('toggle-sidebar', fn),
  onToggleList: (fn) => on('toggle-list', fn),
  onToggleFocus: (fn) => on('toggle-focus', fn),
  setFullScreen: (on) => ipcRenderer.invoke('window:setFullScreen', on),
});
