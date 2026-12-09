// 科研笔记：界面逻辑
const $ = (s) => document.querySelector(s);

const state = {
  notes: [],
  topics: [], // [{ name, color }]
  notesDir: '',
  filter: { type: 'all', value: null }, // all | topic
  query: '',
  selectedId: null,
  dirty: false,
  saveTimer: null,
};

const el = {
  app: $('#app'),
  navAll: $('#nav-all'),
  countAll: $('#count-all'),
  topicList: $('#topic-list'),
  search: $('#search'),
  listTitle: $('#list-title'),
  listCount: $('#list-count'),
  noteList: $('#note-list'),
  sheet: $('#sheet'),
  empty: $('#empty-state'),
  date: $('#note-date'),
  topics: $('#note-topics'),
  doc: $('#doc'),
  status: $('#status'),
  fmtBar: $('#fmt-bar'),
  fmtBlock: $('#fmt-block'),
  btnPin: $('#btn-pin'),
  btnExport: $('#btn-export'),
  btnDelete: $('#btn-delete'),
  picker: $('#topic-picker'),
  pickerInput: $('#picker-input'),
  pickerList: $('#picker-list'),
  menu: $('#topic-menu'),
};

const TOPIC_COLORS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'gray'];
const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

document.execCommand('defaultParagraphSeparator', false, 'p');

// ---------- 数据 ----------
async function reload() {
  const data = await window.api.loadState();
  const prevSelected = selected();
  state.notes = data.notes;
  state.topics = data.topics;
  state.notesDir = data.notesDir;
  if (state.filter.type === 'topic' && !state.topics.some((t) => t.name === state.filter.value)) {
    state.filter = { type: 'all', value: null };
  }
  const cur = selected();
  if (!cur) {
    const first = visibleNotes()[0];
    state.selectedId = first ? first.id : null;
    renderEditor();
  } else if (!state.dirty && !editorFocused() && (!prevSelected || prevSelected.content !== cur.content)) {
    // 文件在别处被改过（Finder、别的编辑器、iCloud），编辑区跟着刷新；正在输入时不打断
    renderEditor();
  } else {
    renderMeta();
  }
  renderSidebar();
  renderList();
}

function selected() {
  return state.notes.find((n) => n.id === state.selectedId) || null;
}

function topicColor(name) {
  const t = state.topics.find((x) => x.name === name);
  return `var(--t-${t ? t.color : 'gray'})`;
}

function visibleNotes() {
  let list = state.notes;
  if (state.filter.type === 'topic') list = list.filter((n) => n.topics.includes(state.filter.value));
  const q = state.query.trim().toLowerCase();
  if (q) {
    list = list.filter((n) =>
      n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q) || n.topics.some((t) => t.toLowerCase().includes(q))
    );
  }
  // 置顶的在最前，其余按创建时间从新到旧
  return [...list].sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : a.created < b.created ? 1 : -1));
}

// ---------- 日期 ----------
function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
function daysAgo(iso) {
  return Math.round((startOfDay(new Date()) - startOfDay(new Date(iso))) / 86400000);
}
function hhmm(d) {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function dateBucket(iso) {
  const n = daysAgo(iso);
  if (n <= 0) return '今天';
  if (n === 1) return '昨天';
  if (n < 7) return '过去 7 天';
  if (n < 30) return '过去 30 天';
  const d = new Date(iso);
  return `${d.getFullYear()}年${d.getMonth() + 1}月`;
}
function shortTime(iso) {
  const d = new Date(iso);
  const n = daysAgo(iso);
  if (n <= 0) return hhmm(d);
  if (n === 1) return '昨天';
  if (n < 7) return WEEKDAYS[d.getDay()];
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}
function fullDate(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${WEEKDAYS[d.getDay()]} ${hhmm(d)}`;
}

// 列表第二行显示的摘要：标题之后的第一行文字
function snippet(content) {
  const lines = String(content || '')
    .split('\n')
    .map((l) =>
      l
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '［图片］')
        .replace(/<[^>]+>/g, '')
        .replace(/^[#>\-*+\s`]+/, '')
        .replace(/^\[[ xX]\]\s*/, '')
        .replace(/[*_~=`]+/g, '')
        .trim()
    )
    .filter(Boolean);
  return lines[1] || '没有其他文字';
}

// ---------- 左栏 ----------
function renderSidebar() {
  el.countAll.textContent = state.notes.length;
  el.navAll.classList.toggle('active', state.filter.type === 'all');
  el.topicList.innerHTML = '';
  if (state.topics.length === 0) {
    el.topicList.innerHTML = '<div class="topic-empty">还没有主题。点右上角 + 新建，比如「单细胞」「文献阅读」「组会」。</div>';
    return;
  }
  for (const t of state.topics) {
    const row = document.createElement('div');
    row.className = 'topic-row';
    row.classList.toggle('active', state.filter.type === 'topic' && state.filter.value === t.name);
    row.innerHTML = `<span class="topic-dot"></span><span class="topic-name"></span><span class="topic-count"></span>`;
    row.querySelector('.topic-dot').style.setProperty('--c', `var(--t-${t.color})`);
    row.querySelector('.topic-name').textContent = t.name;
    row.querySelector('.topic-count').textContent = state.notes.filter((n) => n.topics.includes(t.name)).length;
    row.title = '右键可改名、换颜色、删除；把笔记拖到这里即可加上这个主题';
    row.addEventListener('click', () => setFilter('topic', t.name));
    row.addEventListener('contextmenu', (e) => { e.preventDefault(); openTopicMenu(t.name, e.clientX, e.clientY); });
    // 把笔记从列表拖到主题上 = 给它加上这个主题
    row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('drop-target'); });
    row.addEventListener('dragleave', () => row.classList.remove('drop-target'));
    row.addEventListener('drop', (e) => {
      e.preventDefault();
      row.classList.remove('drop-target');
      const id = e.dataTransfer.getData('text/x-note-id');
      if (id) addTopicToNote(id, t.name);
    });
    el.topicList.appendChild(row);
  }
}

async function setFilter(type, value = null) {
  await flushSave();
  state.filter = { type, value };
  renderSidebar();
  renderList();
  const list = visibleNotes();
  if (!list.some((n) => n.id === state.selectedId)) await selectNote(list[0] ? list[0].id : null);
}

// ---------- 中栏 ----------
function renderList() {
  const list = visibleNotes();
  el.listTitle.textContent = state.filter.type === 'topic' ? state.filter.value : '全部笔记';
  el.listCount.textContent = `${list.length} 条`;
  el.noteList.innerHTML = '';
  if (list.length === 0) {
    el.noteList.innerHTML = `<div class="list-empty">${state.query ? '没有找到匹配的笔记' : '这里还没有笔记<br>按 ⌘N 新建一条'}</div>`;
    return;
  }
  let lastGroup = null;
  for (const n of list) {
    const group = n.pinned ? '置顶' : dateBucket(n.created);
    if (group !== lastGroup) {
      const g = document.createElement('div');
      g.className = 'group-label';
      g.textContent = group;
      el.noteList.appendChild(g);
      lastGroup = group;
    }
    const row = document.createElement('div');
    row.className = 'note-row';
    row.classList.toggle('active', n.id === state.selectedId);
    row.draggable = true;
    row.innerHTML = `<div class="note-title"></div><div class="note-sub"><span class="note-time"></span><span class="note-snip"></span></div>`;
    row.querySelector('.note-title').textContent = n.title;
    if (n.pinned) row.querySelector('.note-title').insertAdjacentHTML('afterbegin', '<svg class="pin" viewBox="0 0 18 18" width="12" height="12"><path d="M7 2.8h4l-.6 4.4 2.6 2.4v1.1H5v-1.1l2.6-2.4z" fill="currentColor"/><path d="M9 10.7V15.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>');
    row.querySelector('.note-time').textContent = shortTime(n.created);
    row.querySelector('.note-snip').textContent = snippet(n.content);
    if (n.topics.length) {
      const chips = document.createElement('div');
      chips.className = 'note-chips';
      for (const t of n.topics) {
        const c = document.createElement('span');
        c.className = 'mini-chip';
        c.innerHTML = '<span class="topic-dot"></span><span></span>';
        c.firstChild.style.setProperty('--c', topicColor(t));
        c.lastChild.textContent = t;
        chips.appendChild(c);
      }
      row.appendChild(chips);
    }
    row.addEventListener('click', () => selectNote(n.id));
    row.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/x-note-id', n.id);
      e.dataTransfer.effectAllowed = 'copy';
    });
    el.noteList.appendChild(row);
  }
}

// ---------- 右栏 ----------
async function selectNote(id) {
  if (id === state.selectedId) return;
  await leaveCurrent();
  state.selectedId = id;
  renderList();
  renderEditor();
}

// 离开当前笔记：先保存；什么都没写的新笔记直接丢掉
async function leaveCurrent() {
  await flushSave();
  const cur = selected();
  if (cur && !cur.content.trim()) {
    const gone = await window.api.discardIfEmpty(cur.id);
    if (gone) {
      state.notes = state.notes.filter((n) => n.id !== cur.id);
      renderSidebar();
    }
  }
}

function renderEditor() {
  const n = selected();
  const has = !!n;
  el.sheet.classList.toggle('hidden', !has);
  el.empty.classList.toggle('hidden', has);
  el.fmtBar.classList.toggle('disabled', !has);
  [el.btnPin, el.btnExport, el.btnDelete].forEach((b) => (b.disabled = !has));
  el.status.textContent = '';
  if (!has) return;
  selectImage(null);
  el.doc.innerHTML = '';
  el.doc.appendChild(renderContent(n.content));
  ensureBlock();
  renderMeta();
  $('#editor-scroll').scrollTop = 0;
}

// Markdown → 可编辑的 DOM。图片在文件里是 attachments/ 相对路径，显示时换成绝对路径
function renderContent(md) {
  const tpl = document.createElement('template');
  tpl.innerHTML = window.api.renderMarkdown(md);
  for (const img of [...tpl.content.children].filter((n) => n.tagName === 'IMG')) {
    const p = document.createElement('p');
    img.before(p);
    p.appendChild(img);
  }
  for (const img of tpl.content.querySelectorAll('img')) {
    const src = img.getAttribute('src') || '';
    if (src && !/^[a-z]+:/i.test(src)) {
      img.setAttribute('data-src', src);
      img.setAttribute('src', fileUrl(src));
    }
  }
  return tpl.content;
}

function fileUrl(rel) {
  return 'file://' + encodeURI(state.notesDir + '/' + decodeURI(rel)).replace(/#/g, '%23');
}

// 日期、主题、置顶按钮
function renderMeta() {
  const n = selected();
  if (!n) return;
  el.date.textContent = fullDate(n.created);
  el.date.title = `创建于 ${fullDate(n.created)}\n最后修改 ${fullDate(n.updated)}`;
  el.btnPin.classList.toggle('on', n.pinned);
  el.btnPin.title = n.pinned ? '取消置顶' : '置顶';
  el.topics.innerHTML = '';
  for (const t of n.topics) {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.style.setProperty('--c', topicColor(t));
    chip.innerHTML = '<span class="topic-dot"></span><span></span><button class="x" title="去掉这个主题">×</button>';
    chip.children[1].textContent = t;
    chip.querySelector('.x').addEventListener('click', () => setNoteTopics(n.id, n.topics.filter((x) => x !== t)));
    el.topics.appendChild(chip);
  }
  const add = document.createElement('button');
  add.className = 'add-chip';
  add.id = 'btn-add-chip';
  add.textContent = '+ 主题';
  add.addEventListener('click', () => openPicker(add));
  el.topics.appendChild(add);
}

// 编辑区至少要有一个 <p>：否则第一行字会落成裸文本，之后再转列表、清单时结构会乱
function ensureBlock() {
  const blank = !el.doc.firstElementChild || (el.doc.childNodes.length === 1 && el.doc.firstChild.nodeName === 'BR');
  if (blank && !el.doc.textContent.trim()) {
    el.doc.innerHTML = '<p><br></p>';
    if (editorFocused()) {
      const r = document.createRange();
      r.setStart(el.doc.firstChild, 0);
      r.collapse(true);
      getSelection().removeAllRanges();
      getSelection().addRange(r);
    }
  }
  el.doc.classList.toggle('blank', !el.doc.textContent.trim() && !el.doc.querySelector('img, li'));
}

function editorFocused() {
  return el.doc.contains(document.activeElement) || document.activeElement === el.doc;
}

// ---------- 保存 ----------
function markDirty() {
  state.dirty = true;
  el.status.textContent = '正在编辑…';
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(flushSave, 500);
}

async function flushSave() {
  clearTimeout(state.saveTimer);
  if (!state.dirty) return;
  state.dirty = false;
  const n = selected();
  if (!n) return;
  const md = window.api.htmlToMarkdown(el.doc.innerHTML);
  if (md === n.content.trim()) { el.status.textContent = ''; return; }
  await persist(n.id, { content: md });
}

async function persist(id, changes) {
  const saved = await window.api.saveNote({ id, ...changes });
  const i = state.notes.findIndex((x) => x.id === id);
  if (i >= 0) state.notes[i] = saved;
  else state.notes.unshift(saved);
  if (id === state.selectedId) el.status.textContent = `已保存 ${hhmm(new Date(saved.updated))}`;
  renderList();
  return saved;
}

async function newNote() {
  await leaveCurrent();
  state.query = '';
  el.search.value = '';
  const topics = state.filter.type === 'topic' ? [state.filter.value] : [];
  const saved = await window.api.saveNote({ content: '', topics });
  state.notes.unshift(saved);
  state.selectedId = saved.id;
  renderSidebar();
  renderList();
  renderEditor();
  el.doc.focus();
}

async function deleteCurrent() {
  const n = selected();
  if (!n) return;
  clearTimeout(state.saveTimer);
  state.dirty = false;
  const list = visibleNotes();
  const idx = list.findIndex((x) => x.id === n.id);
  await window.api.deleteNote(n.id);
  state.notes = state.notes.filter((x) => x.id !== n.id);
  const rest = list.filter((x) => x.id !== n.id);
  const next = rest[Math.min(idx, rest.length - 1)];
  state.selectedId = next ? next.id : null;
  renderSidebar();
  renderList();
  renderEditor();
  el.status.textContent = '已移到废纸篓';
}

async function togglePin() {
  const n = selected();
  if (!n) return;
  await flushSave();
  await persist(n.id, { pinned: !n.pinned });
  renderMeta();
}

async function exportNotes(ids) {
  await flushSave();
  if (ids.length === 0) return;
  const res = await window.api.exportDocx(ids);
  if (res.ok) el.status.textContent = `已导出 ${res.count} 条笔记`;
  else if (!res.canceled) el.status.textContent = `导出失败：${res.error}`;
}

// ---------- 主题：给笔记加 / 去 ----------
async function setNoteTopics(id, topics) {
  if (id === state.selectedId) await flushSave();
  await persist(id, { topics });
  renderSidebar();
  if (id === state.selectedId) renderMeta();
}

async function addTopicToNote(id, name) {
  const n = state.notes.find((x) => x.id === id);
  if (!n || n.topics.includes(name)) return;
  await setNoteTopics(id, [...n.topics, name]);
}

function openPicker(anchor) {
  const r = anchor.getBoundingClientRect();
  el.picker.style.left = `${Math.min(r.left, window.innerWidth - 250)}px`;
  el.picker.style.top = `${r.bottom + 6}px`;
  el.picker.classList.remove('hidden');
  el.pickerInput.value = '';
  renderPicker();
  el.pickerInput.focus();
}

function closePicker() {
  el.picker.classList.add('hidden');
}

function renderPicker() {
  const n = selected();
  if (!n) return closePicker();
  const q = el.pickerInput.value.trim();
  const ql = q.toLowerCase();
  el.pickerList.innerHTML = '';
  const matches = state.topics.filter((t) => !ql || t.name.toLowerCase().includes(ql));
  for (const t of matches) {
    const item = document.createElement('div');
    item.className = 'picker-item';
    item.innerHTML = '<span class="topic-dot"></span><span></span>';
    item.firstChild.style.setProperty('--c', `var(--t-${t.color})`);
    item.children[1].textContent = t.name;
    if (n.topics.includes(t.name)) item.insertAdjacentHTML('beforeend', '<span class="check">✓</span>');
    item.addEventListener('mousedown', (e) => e.preventDefault());
    item.addEventListener('click', () => togglePickerTopic(t.name));
    el.pickerList.appendChild(item);
  }
  if (q && !state.topics.some((t) => t.name.toLowerCase() === ql)) {
    const create = document.createElement('div');
    create.className = 'picker-item create';
    create.textContent = `新建主题「${q}」`;
    create.addEventListener('mousedown', (e) => e.preventDefault());
    create.addEventListener('click', () => createTopicFromPicker(q));
    el.pickerList.appendChild(create);
  }
  if (!el.pickerList.children.length) {
    el.pickerList.innerHTML = '<div class="picker-hint">输入名字，按回车新建主题</div>';
  }
}

async function togglePickerTopic(name) {
  const n = selected();
  if (!n) return;
  const topics = n.topics.includes(name) ? n.topics.filter((t) => t !== name) : [...n.topics, name];
  await setNoteTopics(n.id, topics);
  renderPicker();
}

async function createTopicFromPicker(name) {
  const res = await window.api.addTopic(name);
  if (!res.ok) { el.status.textContent = res.error; return; }
  state.topics = res.topics;
  el.pickerInput.value = '';
  await togglePickerTopic(name.trim());
}

el.pickerInput.addEventListener('input', renderPicker);
el.pickerInput.addEventListener('keydown', async (e) => {
  if (e.key === 'Escape') { closePicker(); el.doc.focus(); return; }
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const q = el.pickerInput.value.trim();
  if (!q) return closePicker();
  const hit = state.topics.find((t) => t.name.toLowerCase() === q.toLowerCase());
  if (hit) {
    await togglePickerTopic(hit.name);
    el.pickerInput.value = '';
    renderPicker();
  } else {
    await createTopicFromPicker(q);
  }
});

// ---------- 主题：新建、改名、换色、删除 ----------
function ask({ title, value = '', withColor = false, color = null, validate }) {
  const modal = $('#ask-modal');
  const input = $('#ask-input');
  const colors = $('#ask-colors');
  const err = $('#ask-error');
  $('#ask-title').textContent = title;
  input.value = value;
  err.textContent = '';
  let chosen = color || TOPIC_COLORS[state.topics.length % TOPIC_COLORS.length];
  colors.classList.toggle('hidden', !withColor);
  const drawColors = () => {
    colors.innerHTML = '';
    for (const c of TOPIC_COLORS) {
      const s = document.createElement('span');
      s.className = 'swatch' + (c === chosen ? ' on' : '');
      s.style.setProperty('--c', `var(--t-${c})`);
      s.addEventListener('click', () => { chosen = c; drawColors(); });
      colors.appendChild(s);
    }
  };
  drawColors();
  modal.classList.remove('hidden');
  input.focus();
  input.select();
  return new Promise((resolve) => {
    const done = (result) => {
      modal.classList.add('hidden');
      $('#ask-ok').onclick = $('#ask-cancel').onclick = input.onkeydown = modal.onclick = null;
      resolve(result);
    };
    const ok = async () => {
      const v = input.value.trim();
      if (!v) { err.textContent = '名字不能为空'; return; }
      const msg = validate ? await validate(v, chosen) : '';
      if (msg) { err.textContent = msg; return; }
      done({ value: v, color: chosen });
    };
    $('#ask-ok').onclick = ok;
    $('#ask-cancel').onclick = () => done(null);
    modal.onclick = (e) => { if (e.target === modal) done(null); };
    input.onkeydown = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); ok(); }
      if (e.key === 'Escape') done(null);
    };
  });
}

async function newTopic() {
  await ask({
    title: '新建主题',
    withColor: true,
    validate: async (name, color) => {
      const res = await window.api.addTopic(name, color);
      if (!res.ok) return res.error;
      state.topics = res.topics;
      return '';
    },
  });
  renderSidebar();
}

let menuTopic = null;
function openTopicMenu(name, x, y) {
  menuTopic = name;
  const t = state.topics.find((x) => x.name === name);
  const colors = $('#menu-colors');
  colors.innerHTML = '';
  for (const c of TOPIC_COLORS) {
    const s = document.createElement('span');
    s.className = 'swatch' + (t && t.color === c ? ' on' : '');
    s.style.setProperty('--c', `var(--t-${c})`);
    s.addEventListener('click', async () => {
      state.topics = await window.api.setTopicColor(name, c);
      closeMenu();
      renderSidebar();
      renderList();
      renderMeta();
    });
    colors.appendChild(s);
  }
  el.menu.style.left = `${Math.min(x, window.innerWidth - 190)}px`;
  el.menu.style.top = `${Math.min(y, window.innerHeight - 120)}px`;
  el.menu.classList.remove('hidden');
}
function closeMenu() {
  el.menu.classList.add('hidden');
}

$('#menu-rename').addEventListener('click', async () => {
  const from = menuTopic;
  closeMenu();
  await flushSave();
  const res = await ask({
    title: `主题「${from}」改名为`,
    value: from,
    validate: async (to) => {
      if (to === from) return '';
      const r = await window.api.renameTopic(from, to);
      return r.ok ? '' : r.error;
    },
  });
  if (!res || res.value === from) return;
  if (state.filter.type === 'topic' && state.filter.value === from) state.filter.value = res.value;
  await reload();
  renderEditor();
});

$('#menu-delete').addEventListener('click', async () => {
  const name = menuTopic;
  closeMenu();
  const count = state.notes.filter((n) => n.topics.includes(name)).length;
  const msg = count
    ? `删除主题「${name}」？\n\n${count} 条笔记会去掉这个主题，笔记本身不会被删除。`
    : `删除主题「${name}」？`;
  if (!confirm(msg)) return;
  await flushSave();
  state.topics = await window.api.deleteTopic(name);
  await reload();
  renderMeta();
});

// ---------- 编辑：格式 ----------
function docRange() {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const r = sel.getRangeAt(0);
  return el.doc.contains(r.commonAncestorContainer) ? r : null;
}

function closestInDoc(selector) {
  const r = docRange();
  if (!r) return null;
  let node = r.startContainer;
  if (node.nodeType === 3) node = node.parentNode;
  const hit = node.closest ? node.closest(selector) : null;
  return hit && el.doc.contains(hit) ? hit : null;
}

function exec(cmd, value) {
  if (!editorFocused()) el.doc.focus();
  document.execCommand('styleWithCSS', false, false);
  document.execCommand(cmd, false, value);
}

// ---------- 列表与清单 ----------
// Chromium 自带的 insertUnorderedList 会把列表塞进 <p> 里（<p><ul>…</ul></p>），
// 光标也会跳到行首，所以列表、清单的转换自己做：直接搬动节点，光标原样放回。

function saveSelection() {
  const r = docRange();
  return r ? { sc: r.startContainer, so: r.startOffset, ec: r.endContainer, eo: r.endOffset } : null;
}
function restoreSelection(saved) {
  if (!saved || !saved.sc.isConnected || !saved.ec.isConnected) return;
  const r = document.createRange();
  try {
    r.setStart(saved.sc, saved.so);
    r.setEnd(saved.ec, saved.eo);
  } catch { return; }
  getSelection().removeAllRanges();
  getSelection().addRange(r);
}

// 选区碰到的顶层段落（编辑区的直接子元素）
function selectedBlocks() {
  const r = docRange();
  if (!r) return [];
  const blocks = [...el.doc.children].filter((b) => r.intersectsNode(b));
  if (!blocks.length) {
    let n = r.startContainer;
    while (n && n.parentNode !== el.doc) n = n.parentNode;
    if (n && n.nodeType === 1) blocks.push(n);
  }
  return blocks;
}

function listKind(block) {
  if (block.tagName === 'OL') return 'ol';
  if (block.tagName === 'UL') return block.querySelector(':scope > li.todo') ? 'todo' : 'ul';
  return null;
}

function retag(node, tag) {
  if (node.tagName === tag.toUpperCase()) return node;
  const n = document.createElement(tag);
  while (node.firstChild) n.appendChild(node.firstChild);
  node.replaceWith(n);
  return n;
}

function styleLi(li, kind) {
  if (kind === 'todo') {
    li.classList.add('todo');
    if (!li.hasAttribute('data-done')) li.setAttribute('data-done', 'false');
  } else {
    li.classList.remove('todo');
    li.removeAttribute('data-done');
    if (!li.className) li.removeAttribute('class');
  }
}

// kind: 'ul' | 'ol' | 'todo'；同类型再按一次 = 变回普通段落
function toggleList(kind) {
  const blocks = selectedBlocks();
  if (!blocks.length) return;
  const saved = saveSelection();
  const remove = blocks.every((b) => listKind(b) === kind);
  const tag = kind === 'ol' ? 'ol' : 'ul';
  let current = null; // 正在往里收段落的列表
  for (const b of blocks) {
    if (b.tagName === 'UL' || b.tagName === 'OL') {
      current = null;
      if (remove) {
        // 列表 → 段落；嵌套的子列表原样留在后面
        const frag = document.createDocumentFragment();
        for (const li of [...b.children]) {
          const p = document.createElement('p');
          const sub = [];
          while (li.firstChild) {
            const c = li.firstChild;
            if (c.nodeName === 'UL' || c.nodeName === 'OL') { sub.push(c); li.removeChild(c); }
            else if (c.nodeName === 'P') { while (c.firstChild) p.appendChild(c.firstChild); li.removeChild(c); }
            else p.appendChild(c);
          }
          if (!p.firstChild) p.appendChild(document.createElement('br'));
          frag.appendChild(p);
          sub.forEach((x) => frag.appendChild(x));
        }
        b.replaceWith(frag);
      } else {
        const list = retag(b, tag);
        [...list.children].forEach((li) => styleLi(li, kind));
        current = list;
      }
      continue;
    }
    if (remove || !/^(P|DIV|H[1-6])$/.test(b.tagName)) { current = null; continue; }
    // 段落 → 列表项；和前面同类型的列表接起来
    if (!current) {
      const prev = b.previousElementSibling;
      if (prev && listKind(prev) === kind) current = prev;
      else {
        current = document.createElement(tag);
        b.before(current);
      }
    }
    const li = document.createElement('li');
    while (b.firstChild) li.appendChild(b.firstChild);
    if (!li.firstChild) li.appendChild(document.createElement('br'));
    styleLi(li, kind);
    current.appendChild(li);
    b.remove();
  }
  // 后面紧挨着同类型列表的话也并进来
  if (current && current.nextElementSibling && listKind(current.nextElementSibling) === kind) {
    const next = current.nextElementSibling;
    while (next.firstChild) current.appendChild(next.firstChild);
    next.remove();
  }
  restoreSelection(saved);
}

function toggleCheckAtCaret() {
  const li = closestInDoc('li.todo');
  if (!li) return false;
  li.setAttribute('data-done', li.getAttribute('data-done') === 'true' ? 'false' : 'true');
  return true;
}

function blockToggle(tag) {
  const inside = closestInDoc(tag);
  exec('formatBlock', inside ? '<p>' : `<${tag}>`);
}

// ---------- 文字颜色与高亮颜色 ----------
// 文字颜色存成 <span data-color="red">…</span>，高亮存成 ==…==（黄色）或 <mark data-color="green">…</mark>。
// 用颜色名而不是色值，深色模式下由样式表换成合适的颜色。
const FONT_COLORS = [['red', '红'], ['orange', '橙'], ['green', '绿'], ['blue', '蓝'], ['purple', '紫'], ['gray', '灰']];
const HL_COLORS = [['yellow', '黄'], ['green', '绿'], ['blue', '蓝'], ['pink', '粉'], ['purple', '紫']];
const lastColor = {
  span: localStorage.getItem('lastFontColor') || 'red',
  mark: localStorage.getItem('lastHlColor') || 'yellow',
};
const COLOR_SEL = { span: 'span[data-color]', mark: 'mark' };

function closestAncestor(node, selector) {
  const p = node.nodeType === 1 ? node : node.parentNode;
  const hit = p && p.closest ? p.closest(selector) : null;
  return hit && hit !== el.doc && el.doc.contains(hit) ? hit : null;
}

// 选区里的文字节点，以及每个节点被选中的起止位置
function textJobs(r) {
  const walker = document.createTreeWalker(el.doc, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (r.intersectsNode(n) && n.nodeValue.length ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const jobs = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const start = node === r.startContainer ? r.startOffset : 0;
    const end = node === r.endContainer ? r.endOffset : node.nodeValue.length;
    if (start < end && node.nodeValue.slice(start, end).trim()) jobs.push({ node, start, end });
  }
  return jobs;
}

// 把 node 从外层带颜色的元素 anc 里"单独拎出来"：anc 只留下 node 这一段，前后的内容各自放进 anc 的副本
function isolate(node, anc) {
  const before = document.createRange();
  before.setStart(anc, 0);
  before.setEndBefore(node);
  if (!before.collapsed) {
    const frag = before.extractContents();
    if (frag.textContent || frag.querySelector('img')) {
      const c = anc.cloneNode(false);
      c.appendChild(frag);
      anc.before(c);
    }
  }
  const after = document.createRange();
  after.setStartAfter(node);
  after.setEnd(anc, anc.childNodes.length);
  if (!after.collapsed) {
    const frag = after.extractContents();
    if (frag.textContent || frag.querySelector('img')) {
      const c = anc.cloneNode(false);
      c.appendChild(frag);
      anc.after(c);
    }
  }
}

function setColorAttr(node, tag, color) {
  if (tag === 'mark' && color === 'yellow') node.removeAttribute('data-color');
  else node.setAttribute('data-color', color);
}

// 合并相邻的同色元素、去掉空的和重复嵌套的，免得 Markdown 里留下一串零碎标签
function cleanupColors() {
  for (const tag of ['span', 'mark']) {
    for (const n of [...el.doc.querySelectorAll(COLOR_SEL[tag])]) {
      if (!n.isConnected) continue;
      if (!n.textContent && !n.querySelector('img')) { n.remove(); continue; }
      const outer = n.parentNode && closestAncestor(n.parentNode, COLOR_SEL[tag]);
      if (outer && outer.getAttribute('data-color') === n.getAttribute('data-color')) { n.replaceWith(...n.childNodes); continue; }
      for (;;) {
        const next = n.nextSibling;
        if (!next || next.nodeName !== n.nodeName || next.getAttribute('data-color') !== n.getAttribute('data-color')) break;
        while (next.firstChild) n.appendChild(next.firstChild);
        next.remove();
      }
    }
  }
  el.doc.normalize();
}

/**
 * 给选区上色。tag：'span' 文字颜色 / 'mark' 高亮；color 为 null 表示去掉颜色。
 * 不用 execCommand('foreColor')：它会写出 <font color="#…">，存进 Markdown 不好看，深色模式下也没法换色。
 */
function applyColor(tag, color) {
  const r = docRange();
  if (!r) return false;
  if (r.collapsed) {
    // 光标停在已有颜色的文字里：整段改色或去色
    const anc = closestAncestor(r.startContainer, COLOR_SEL[tag]);
    if (!anc) { el.status.textContent = '先选中要上色的文字'; return false; }
    if (color) setColorAttr(anc, tag, color);
    else anc.replaceWith(...anc.childNodes);
    cleanupColors();
    return true;
  }
  const touched = [];
  for (const { node, start, end } of textJobs(r)) {
    let t = node;
    if (start > 0) t = t.splitText(start);
    if (end - start < t.nodeValue.length) t.splitText(end - start);
    const anc = closestAncestor(t, COLOR_SEL[tag]);
    if (anc) {
      isolate(t, anc);
      if (color) { setColorAttr(anc, tag, color); touched.push(anc); }
      else { anc.replaceWith(...anc.childNodes); touched.push(t); }
    } else if (color) {
      const w = document.createElement(tag);
      setColorAttr(w, tag, color);
      t.before(w);
      w.appendChild(t);
      touched.push(w);
    } else touched.push(t);
  }
  cleanupColors();
  // 上完色保持选中，方便接着换别的颜色
  const alive = touched.map((n) => (n.isConnected ? n : null)).filter(Boolean);
  if (alive.length) {
    const nr = document.createRange();
    nr.setStartBefore(alive[0]);
    nr.setEndAfter(alive[alive.length - 1]);
    getSelection().removeAllRanges();
    getSelection().addRange(nr);
  }
  return true;
}

// ⌘⇧M：选中的文字已经全部高亮 → 取消；否则用上次的高亮颜色
function toggleHighlight() {
  const r = docRange();
  if (!r) return false;
  const jobs = r.collapsed ? [] : textJobs(r);
  const allMarked = r.collapsed ? !!closestAncestor(r.startContainer, 'mark') : jobs.length && jobs.every((j) => closestAncestor(j.node, 'mark'));
  return applyColor('mark', allMarked ? null : lastColor.mark);
}

// 工具条上的颜色面板
let colorPopTag = null;
function openColorPop(tag, anchor) {
  const pop = $('#color-pop');
  if (!pop.classList.contains('hidden') && colorPopTag === tag) { closeColorPop(); return; }
  colorPopTag = tag;
  const list = tag === 'span' ? FONT_COLORS : HL_COLORS;
  $('#color-pop-title').textContent = tag === 'span' ? '文字颜色' : '高亮颜色';
  const row = $('#color-pop-row');
  row.innerHTML = '';
  for (const [c, name] of list) {
    const b = document.createElement('div');
    b.className = `color-opt ${tag === 'span' ? 'fc' : 'hl'}-${c}` + (c === lastColor[tag] ? ' last' : '');
    b.title = name;
    b.textContent = tag === 'span' ? 'A' : '';
    b.addEventListener('click', () => pickColor(tag, c));
    row.appendChild(b);
  }
  $('#color-pop-clear').textContent = tag === 'span' ? '默认颜色' : '去掉高亮';
  const rect = anchor.getBoundingClientRect();
  pop.style.left = `${Math.min(rect.left, window.innerWidth - 240)}px`;
  pop.style.top = `${rect.bottom + 6}px`;
  pop.classList.remove('hidden');
}
function closeColorPop() {
  $('#color-pop').classList.add('hidden');
}
function pickColor(tag, color) {
  if (color) {
    lastColor[tag] = color;
    localStorage.setItem(tag === 'span' ? 'lastFontColor' : 'lastHlColor', color);
    paintColorButtons();
  }
  if (applyColor(tag, color)) { markDirty(); refreshFormatState(); }
  closeColorPop();
}
function paintColorButtons() {
  $('#fc-bar').className = `fc-bar fcbg-${lastColor.span}`;
  $('#hl-sample').className = `hl-sample hl-${lastColor.mark}`;
}

function runFormat(cmd) {
  if (!selected()) return;
  if (!editorFocused() && !docRange()) {
    el.doc.focus();
  }
  switch (cmd) {
    case 'bold':
    case 'italic':
    case 'strikeThrough':
      exec(cmd);
      break;
    case 'h1':
    case 'h2':
    case 'h3':
    case 'p':
      exec('formatBlock', `<${cmd}>`);
      break;
    case 'highlight':
      if (!toggleHighlight()) return;
      break;
    case 'font-color':
      openColorPop('span', $('#btn-font-color'));
      return;
    case 'hl-color':
      openColorPop('mark', $('#btn-hl-color'));
      return;
    case 'checklist':
      toggleList('todo');
      break;
    case 'toggle-check':
      if (!toggleCheckAtCaret()) return;
      break;
    case 'ul':
    case 'ol':
      toggleList(cmd);
      break;
    case 'quote':
      blockToggle('blockquote');
      break;
    case 'code':
      blockToggle('pre');
      break;
    case 'image':
      $('#file-input').click();
      return;
    default:
      return;
  }
  markDirty();
  refreshFormatState();
}

function refreshFormatState() {
  if (!docRange()) return;
  const q = (c) => { try { return document.queryCommandState(c); } catch { return false; } };
  const li = closestInDoc('li');
  const on = {
    bold: q('bold'),
    italic: q('italic'),
    strikeThrough: q('strikeThrough'),
    'hl-color': !!closestInDoc('mark'),
    'font-color': !!closestInDoc('span[data-color]'),
    checklist: !!(li && li.classList.contains('todo')),
    ul: !!(li && !li.classList.contains('todo') && li.parentElement.tagName === 'UL'),
    ol: !!(li && li.parentElement.tagName === 'OL'),
    quote: !!closestInDoc('blockquote'),
    code: !!closestInDoc('pre'),
  };
  for (const b of el.fmtBar.querySelectorAll('.fmt-btn')) b.classList.toggle('on', !!on[b.dataset.cmd]);
  const h = closestInDoc('h1, h2, h3');
  el.fmtBlock.value = h ? h.tagName.toLowerCase() : 'p';
}

for (const b of el.fmtBar.querySelectorAll('.fmt-btn')) {
  b.addEventListener('mousedown', (e) => e.preventDefault()); // 点按钮时不丢掉正文里的选区
  b.addEventListener('click', () => runFormat(b.dataset.cmd));
}
el.fmtBlock.addEventListener('change', () => runFormat(el.fmtBlock.value));

// ---------- 编辑：输入、清单勾选、图片 ----------
el.doc.addEventListener('beforeinput', ensureBlock);
el.doc.addEventListener('input', (e) => {
  ensureBlock();
  // 在已勾选的清单项末尾回车，新的一项不应该继承「已完成」
  if (e.inputType === 'insertParagraph') {
    const li = closestInDoc('li.todo');
    if (li && !li.textContent.trim()) li.setAttribute('data-done', 'false');
  }
  markDirty();
});

// 代码块里回车是换行；在最后一行空行上再按回车，就跳出代码块（和列表空项回车退出一样）
el.doc.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
  const pre = closestInDoc('pre');
  const r = docRange();
  if (!pre || !r || !r.collapsed) return;
  const before = document.createRange();
  before.setStart(pre, 0);
  before.setEnd(r.startContainer, r.startOffset);
  const after = document.createRange();
  after.setStart(r.startContainer, r.startOffset);
  after.setEnd(pre, pre.childNodes.length);
  const beforeHtml = before.cloneContents();
  const tmp = document.createElement('div');
  tmp.appendChild(beforeHtml);
  tmp.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
  const textBefore = tmp.textContent;
  const atEnd = !after.toString().replace(/\n/g, '').length;
  if (!atEnd || !(textBefore === '' || textBefore.endsWith('\n'))) return;
  e.preventDefault();
  // 去掉末尾多余的空行
  for (;;) {
    const last = pre.lastChild;
    if (!last) break;
    if (last.nodeName === 'BR' || (last.nodeType === 3 && !last.nodeValue.replace(/\n/g, ''))) last.remove();
    else if (last.nodeType === 3 && last.nodeValue.endsWith('\n')) { last.nodeValue = last.nodeValue.replace(/\n+$/, ''); break; }
    else break;
  }
  const p = document.createElement('p');
  p.appendChild(document.createElement('br'));
  pre.after(p);
  if (!pre.textContent.trim()) pre.remove();
  const nr = document.createRange();
  nr.setStart(p, 0);
  nr.collapse(true);
  getSelection().removeAllRanges();
  getSelection().addRange(nr);
  markDirty();
});

el.doc.addEventListener('mousedown', (e) => {
  const li = e.target.closest && e.target.closest('li.todo');
  if (!li || e.target.closest('li') !== li) return;
  const rect = li.getBoundingClientRect();
  if (e.clientX - rect.left > 24) return; // 只有点到左边的圆圈才算勾选
  e.preventDefault();
  li.setAttribute('data-done', li.getAttribute('data-done') === 'true' ? 'false' : 'true');
  markDirty();
});

el.doc.addEventListener('keyup', refreshFormatState);
el.doc.addEventListener('mouseup', refreshFormatState);

// 链接交给系统浏览器打开（按住 ⌘ 点）
el.doc.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (a && (e.metaKey || e.ctrlKey)) { e.preventDefault(); window.api.openExternal(a.getAttribute('href')); }
});

const IMAGE_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp' };

async function insertImages(files) {
  const imgs = [...files].filter((f) => IMAGE_EXT[f.type]);
  if (!imgs.length) return false;
  el.doc.focus();
  for (const f of imgs) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const rel = await window.api.saveAttachment(bytes, IMAGE_EXT[f.type]);
    exec('insertHTML', `<p><img src="${fileUrl(rel)}" data-src="${rel}" alt=""></p><p><br></p>`);
  }
  markDirty();
  return true;
}

// ---------- 粘贴：Markdown（比如 AI 的回复）自动排好版 ----------

// 粘贴的纯文本像不像 Markdown：有标题、列表、加粗、代码、表格、引用、链接之一就算
function looksLikeMarkdown(text) {
  const t = String(text || '');
  return [
    /^#{1,6}\s+\S/m, // # 标题
    /^\s*[-*+]\s+\S/m, // - 列表
    /^\s*\d+[.)]\s+\S/m, // 1. 编号
    /^\s*```/m, // 代码块
    /\*\*[^*\n]+\*\*/, // **加粗**
    /^\s*>\s?\S/m, // > 引用
    /^\s*\|.*\|\s*$/m, // | 表格 |
    /\[[^\]\n]+\]\([^)\s]+\)/, // [链接](地址)
    /(^|[^`])`[^`\n]+`/, // `行内代码`
  ].some((re) => re.test(t));
}

// 渲染结果里块与块之间的换行空白去掉，否则粘进去会多出空段落
function stripBlockWhitespace(node) {
  for (const c of [...node.childNodes]) {
    if (c.nodeType === 3) {
      if (!c.nodeValue.trim() && /^(DIV|UL|OL|TABLE|THEAD|TBODY|TR|BLOCKQUOTE)$/.test(node.nodeName) && !(c.previousSibling && c.previousSibling.nodeType === 3)) {
        // 只去掉块元素之间的换行空白
        const prev = c.previousSibling;
        const next = c.nextSibling;
        if ((!prev || prev.nodeType === 1) && (!next || next.nodeType === 1)) c.remove();
      }
    } else if (c.nodeType === 1 && c.nodeName !== 'PRE') stripBlockWhitespace(c);
  }
}

// 光标所在的顶层段落（编辑区的直接子元素）
function topBlockAtCaret() {
  const r = docRange();
  if (!r) return null;
  let n = r.startContainer;
  while (n && n.parentNode !== el.doc) n = n.parentNode;
  return n && n.nodeType === 1 ? n : null;
}

function placeCaret(node, atEnd) {
  const r = document.createRange();
  r.selectNodeContents(node);
  r.collapse(!atEnd);
  getSelection().removeAllRanges();
  getSelection().addRange(r);
}

/**
 * 把 Markdown 排好版插到光标处。
 * 多段内容要先给它腾出一个空段落再插：直接插在一段文字中间时，Chromium 会把最后一块
 * （比如引用）和后半句粘成一段，还带上一堆内联样式。只有一段文字时就当行内内容插进去。
 */
function insertMarkdown(md) {
  const holder = document.createElement('div');
  holder.appendChild(renderContent(md));
  stripBlockWhitespace(holder);
  const blocks = [...holder.children];
  if (!blocks.length) return false;
  if (blocks.length === 1 && blocks[0].tagName === 'P') {
    exec('insertHTML', blocks[0].innerHTML);
    // 粘贴内容以代码、粗体等结尾时，把光标挪到它后面，免得接着打的字也变成代码或粗体
    const r = docRange();
    const inline = closestInDoc('code, strong, em, b, i, s, del, a, mark');
    if (r && inline) {
      const rest = document.createRange();
      rest.setStart(r.endContainer, r.endOffset);
      rest.setEnd(inline, inline.childNodes.length);
      if (!rest.toString()) {
        const nr = document.createRange();
        // Chromium 会把紧挨在代码、粗体后面的光标"吸"回元素里面，
        // 所以在后面垫一个看不见的零宽字符，光标放在它后面（存盘时会去掉）
        const zw = document.createTextNode('\u200b');
        inline.after(zw);
        nr.setStart(zw, 1);
        nr.collapse(true);
        getSelection().removeAllRanges();
        getSelection().addRange(nr);
      }
    }
    return true;
  }
  const block = topBlockAtCaret();
  if (block && /^(P|H[1-6]|DIV)$/.test(block.tagName) && block.textContent.trim()) {
    const r = docRange();
    const before = document.createRange();
    before.setStart(block, 0);
    before.setEnd(r.startContainer, r.startOffset);
    const after = document.createRange();
    after.setStart(r.endContainer, r.endOffset);
    after.setEnd(block, block.childNodes.length);
    const atStart = !before.toString().trim();
    const atEnd = !after.toString().trim();
    exec('insertParagraph');
    if (atStart) {
      // 在段首回车，上面多出一个空段，光标挪进去
      if (block.previousElementSibling) placeCaret(block.previousElementSibling, false);
    } else if (!atEnd) {
      // 在段中：先拆成两段，再在前半段后面回车，得到夹在中间的空段
      const first = topBlockAtCaret().previousElementSibling;
      if (first) {
        placeCaret(first, true);
        exec('insertParagraph');
      }
    }
  }
  exec('insertHTML', holder.innerHTML);
  // Chromium 有时会给粘进来的文字套上带内联样式的 <span>，去掉
  for (const sp of [...el.doc.querySelectorAll('span[style]')]) {
    if (!sp.hasAttribute('data-color')) sp.replaceWith(...sp.childNodes);
  }
  ensureBlock();
  return true;
}

function cleanClipboardHtml(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  tpl.content.querySelectorAll('style, script, meta, link, title, button, svg').forEach((n) => n.remove());
  return tpl.innerHTML;
}

// 粘贴：图片存进 attachments/；Markdown 文字和网页上复制的格式化内容排好版后插入；其他按纯文本
el.doc.addEventListener('paste', async (e) => {
  const files = e.clipboardData.files;
  if (files && [...files].some((f) => IMAGE_EXT[f.type])) {
    e.preventDefault();
    await insertImages(files);
    return;
  }
  const text = e.clipboardData.getData('text/plain');
  const html = e.clipboardData.getData('text/html');
  e.preventDefault();
  if (selImg) selectImage(null);
  // 代码块里只贴纯文本
  if (closestInDoc('pre')) {
    if (text) document.execCommand('insertText', false, text);
    return;
  }
  // AI 应用的「复制」按钮给的是 Markdown 原文：直接排版
  if (text && looksLikeMarkdown(text) && insertMarkdown(text)) {
    markDirty();
    el.status.textContent = '已按 Markdown 排版粘贴（⌥⇧⌘V 粘贴为纯文本）';
    return;
  }
  // 从网页上选中复制的格式化内容：先转成 Markdown，去掉网页自带的字体、颜色等样式，再排版
  if (html && /<(h[1-6]|ul|ol|table|pre|blockquote|strong|b|em|code)\b/i.test(html)) {
    const md = window.api.htmlToMarkdown(cleanClipboardHtml(html));
    if (md.trim() && insertMarkdown(md)) {
      markDirty();
      el.status.textContent = '已保留格式粘贴（⌥⇧⌘V 粘贴为纯文本）';
      return;
    }
  }
  if (text) {
    document.execCommand('insertText', false, text);
    return;
  }
  // 截图工具有时只放图片数据、不带文件
  const rel = await window.api.saveClipboardImage();
  if (rel) {
    exec('insertHTML', `<p><img src="${fileUrl(rel)}" data-src="${rel}" alt=""></p><p><br></p>`);
    markDirty();
  }
});

el.doc.addEventListener('dragover', (e) => {
  if ([...e.dataTransfer.types].includes('Files')) e.preventDefault();
});
el.doc.addEventListener('drop', async (e) => {
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  const pos = document.caretRangeFromPoint(e.clientX, e.clientY);
  if (pos) {
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(pos);
  }
  await insertImages(e.dataTransfer.files);
});

$('#file-input').addEventListener('change', async (e) => {
  await insertImages(e.target.files);
  e.target.value = '';
});

// ---------- 图片：点选后调大小、对齐、删除 ----------
let selImg = null;
const imgBar = $('#img-bar');
const imgHandle = $('#img-handle');

function selectImage(img) {
  if (selImg && selImg !== img) selImg.classList.remove('selected');
  selImg = img;
  if (img) {
    img.classList.add('selected');
    getSelection().removeAllRanges();
  }
  placeImageTools();
}

// 当前宽度：正文宽度的百分之几（没设置时按实际显示宽度算）
function imageWidthPct(img) {
  const w = img.getAttribute('width');
  if (w && /%$/.test(w)) return parseInt(w, 10);
  const box = img.parentElement.getBoundingClientRect().width || 1;
  return Math.round((img.getBoundingClientRect().width / box) * 100);
}

function placeImageTools() {
  if (!selImg || !selImg.isConnected) {
    selImg = null;
    imgBar.classList.add('hidden');
    imgHandle.classList.add('hidden');
    return;
  }
  const r = selImg.getBoundingClientRect();
  const pane = $('#editor-scroll').getBoundingClientRect();
  const visible = r.bottom > pane.top + 10 && r.top < pane.bottom - 10;
  imgBar.classList.toggle('hidden', !visible);
  imgHandle.classList.toggle('hidden', !visible || r.bottom > pane.bottom);
  if (!visible) return;
  const bw = imgBar.offsetWidth;
  const left = Math.max(pane.left + 8, Math.min(r.left + r.width / 2 - bw / 2, pane.right - bw - 8));
  const top = Math.max(pane.top + 8, r.top - imgBar.offsetHeight - 10);
  imgBar.style.left = `${left}px`;
  imgBar.style.top = `${top}px`;
  imgHandle.style.left = `${r.right - 9}px`;
  imgHandle.style.top = `${r.bottom - 9}px`;
  // 按钮状态
  const w = selImg.getAttribute('width');
  for (const b of imgBar.querySelectorAll('[data-w]')) {
    b.classList.toggle('on', b.dataset.w === '0' ? !w : w === `${b.dataset.w}%`);
  }
  const cropable = /^attachments\//.test(selImg.getAttribute('data-src') || '');
  $('#img-crop').disabled = !cropable;
  $('#img-crop').title = cropable ? '裁剪' : '网上的图片不能裁剪，先存到本地再粘贴进来';
  $('#img-restore').classList.toggle('hidden', !selImg.hasAttribute('data-orig'));
  const align = selImg.getAttribute('data-align') || 'left';
  for (const b of imgBar.querySelectorAll('[data-align]')) b.classList.toggle('on', b.dataset.align === align);
  $('#img-size').textContent = `${imageWidthPct(selImg)}%`;
}

function setImageWidth(pct) {
  if (!selImg) return;
  if (pct > 0) selImg.setAttribute('width', `${Math.max(5, Math.min(100, pct))}%`);
  else selImg.removeAttribute('width');
  markDirty();
  requestAnimationFrame(placeImageTools);
}

function setImageAlign(align) {
  if (!selImg) return;
  if (align === 'left') selImg.removeAttribute('data-align');
  else selImg.setAttribute('data-align', align);
  markDirty();
  requestAnimationFrame(placeImageTools);
}

function deleteSelectedImage() {
  if (!selImg) return;
  const p = selImg.parentElement;
  selImg.remove();
  if (p && p !== el.doc && !p.textContent.trim() && !p.querySelector('img')) p.remove();
  selectImage(null);
  ensureBlock();
  markDirty();
}

imgBar.addEventListener('mousedown', (e) => e.preventDefault());
for (const b of imgBar.querySelectorAll('[data-w]')) b.addEventListener('click', () => setImageWidth(Number(b.dataset.w)));
for (const b of imgBar.querySelectorAll('[data-align]')) b.addEventListener('click', () => setImageAlign(b.dataset.align));
$('#img-del').addEventListener('click', deleteSelectedImage);
$('#img-crop').addEventListener('click', () => selImg && openCrop(selImg));
$('#img-restore').addEventListener('click', restoreOriginal);

// ---------- 裁剪 ----------
// 显示时把原图按比例缩进窗口，框的位置用显示坐标记；完成时换算回原图像素，交给主进程裁剪并另存新文件。
// 原图文件不删，图片上记着 data-orig，「还原」就能换回原图。
const crop = { img: null, natW: 0, natH: 0, scale: 1, dispW: 0, dispH: 0, ratio: null, rect: null };
const cropModal = $('#crop-modal');
const cropBox = $('#crop-box');

function openCrop(img) {
  const rel = img.getAttribute('data-src');
  if (!rel) return;
  const pic = $('#crop-img');
  pic.onload = () => {
    crop.img = img;
    crop.natW = pic.naturalWidth;
    crop.natH = pic.naturalHeight;
    const maxW = window.innerWidth * 0.82;
    const maxH = window.innerHeight - 190;
    crop.scale = Math.min(maxW / crop.natW, maxH / crop.natH, 3);
    crop.dispW = Math.round(crop.natW * crop.scale);
    crop.dispH = Math.round(crop.natH * crop.scale);
    const stage = $('#crop-stage');
    stage.style.width = `${crop.dispW}px`;
    stage.style.height = `${crop.dispH}px`;
    setCropRatio('free');
    cropModal.classList.remove('hidden');
  };
  pic.src = fileUrl(rel);
}

function closeCrop() {
  cropModal.classList.add('hidden');
  crop.img = null;
}

function drawCropBox() {
  const r = crop.rect;
  cropBox.style.left = `${r.x}px`;
  cropBox.style.top = `${r.y}px`;
  cropBox.style.width = `${r.w}px`;
  cropBox.style.height = `${r.h}px`;
  $('#crop-size').textContent = `${Math.round(r.w / crop.scale)} × ${Math.round(r.h / crop.scale)} 像素`;
}

// 比例：自由，或在整张图里取最大的、居中的该比例范围
function setCropRatio(key) {
  for (const b of $('#crop-ratios').children) b.classList.toggle('on', b.dataset.r === key);
  const W = crop.dispW;
  const H = crop.dispH;
  crop.ratio = key === 'free' ? null : key === 'orig' ? crop.natW / crop.natH : Number(key);
  if (!crop.ratio) { crop.rect = { x: 0, y: 0, w: W, h: H }; drawCropBox(); return; }
  let w = W;
  let h = W / crop.ratio;
  if (h > H) { h = H; w = H * crop.ratio; }
  crop.rect = { x: (W - w) / 2, y: (H - h) / 2, w, h };
  drawCropBox();
}

function dragCropRect(d, dx, dy, r0) {
  const W = crop.dispW;
  const H = crop.dispH;
  const MIN = 24;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  if (d === 'move') return { ...r0, x: clamp(r0.x + dx, 0, W - r0.w), y: clamp(r0.y + dy, 0, H - r0.h) };
  let left = r0.x;
  let top = r0.y;
  let right = r0.x + r0.w;
  let bottom = r0.y + r0.h;
  if (d.includes('w')) left = clamp(left + dx, 0, right - MIN);
  if (d.includes('e')) right = clamp(right + dx, left + MIN, W);
  if (d.includes('n')) top = clamp(top + dy, 0, bottom - MIN);
  if (d.includes('s')) bottom = clamp(bottom + dy, top + MIN, H);
  if (crop.ratio) {
    // 固定比例：拖上下边时按高度算宽度（左右居中），其余按宽度算高度；对边不动
    let w = right - left;
    let h = bottom - top;
    if (d === 'n' || d === 's') w = h * crop.ratio;
    else h = w / crop.ratio;
    if (d === 'n' || d === 's') { const cx = r0.x + r0.w / 2; left = cx - w / 2; right = cx + w / 2; }
    else if (d.includes('w')) left = right - w;
    else right = left + w;
    if (d === 'e' || d === 'w') { const cy = r0.y + r0.h / 2; top = cy - h / 2; bottom = cy + h / 2; }
    else if (d.includes('n')) top = bottom - h;
    else bottom = top + h;
    if (left < -0.5 || top < -0.5 || right > W + 0.5 || bottom > H + 0.5 || w < MIN || h < MIN) return r0; // 超出图片就不动
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

cropBox.addEventListener('mousedown', (e) => {
  e.preventDefault();
  const d = e.target.dataset.d || 'move';
  const sx = e.clientX;
  const sy = e.clientY;
  const r0 = { ...crop.rect };
  const move = (ev) => { crop.rect = dragCropRect(d, ev.clientX - sx, ev.clientY - sy, r0); drawCropBox(); };
  const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); };
  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup', up);
});

for (const b of $('#crop-ratios').children) b.addEventListener('click', () => setCropRatio(b.dataset.r));
$('#crop-reset').addEventListener('click', () => setCropRatio('free'));
$('#crop-cancel').addEventListener('click', closeCrop);

async function finishCrop() {
  const img = crop.img;
  if (!img) return closeCrop();
  const r = crop.rect;
  const s = crop.scale;
  const rect = { x: r.x / s, y: r.y / s, width: r.w / s, height: r.h / s };
  // 框没动过（整张图）就什么都不做
  if (rect.x < 1 && rect.y < 1 && rect.width > crop.natW - 1 && rect.height > crop.natH - 1) return closeCrop();
  const rel = img.getAttribute('data-src');
  const res = await window.api.cropImage(rel, rect);
  closeCrop();
  if (!res.ok) { el.status.textContent = `裁剪失败：${res.error}`; return; }
  if (!img.hasAttribute('data-orig')) img.setAttribute('data-orig', rel);
  img.setAttribute('data-src', res.rel);
  img.setAttribute('src', fileUrl(res.rel));
  markDirty();
  el.status.textContent = `已裁剪为 ${res.width} × ${res.height} 像素`;
  img.onload = () => { img.onload = null; selectImage(img); };
}
$('#crop-ok').addEventListener('click', finishCrop);

function restoreOriginal() {
  if (!selImg || !selImg.hasAttribute('data-orig')) return;
  const orig = selImg.getAttribute('data-orig');
  selImg.removeAttribute('data-orig');
  selImg.setAttribute('data-src', orig);
  selImg.setAttribute('src', fileUrl(orig));
  markDirty();
  el.status.textContent = '已恢复原图';
  const img = selImg;
  img.onload = () => { img.onload = null; placeImageTools(); };
}

document.addEventListener('keydown', (e) => {
  if (cropModal.classList.contains('hidden')) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeCrop(); }
  if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finishCrop(); }
}, true);

// 拖右下角的把手自由缩放（居中的图片两边一起变，所以拖动距离按两倍算）
imgHandle.addEventListener('mousedown', (e) => {
  if (!selImg) return;
  e.preventDefault();
  const img = selImg;
  const startX = e.clientX;
  const startW = img.getBoundingClientRect().width;
  const box = img.parentElement.getBoundingClientRect().width || 1;
  const factor = img.getAttribute('data-align') === 'center' ? 2 : img.getAttribute('data-align') === 'right' ? -1 : 1;
  const move = (ev) => {
    const w = Math.max(40, Math.min(box, startW + (ev.clientX - startX) * factor));
    img.setAttribute('width', `${Math.round((w / box) * 100)}%`);
    placeImageTools();
  };
  const up = () => {
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', up);
    markDirty();
  };
  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup', up);
});

el.doc.addEventListener('mousedown', (e) => {
  if (e.target.tagName === 'IMG') {
    e.preventDefault();
    selectImage(e.target);
  } else if (selImg) selectImage(null);
}, true);

// 选中图片时：删除键删图，方向键或打字就取消选中
document.addEventListener('keydown', (e) => {
  if (!selImg || !cropModal.classList.contains('hidden')) return;
  if (e.target.closest && e.target.closest('input, textarea, select')) return; // 在搜索框等地方打字不影响图片
  if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); deleteSelectedImage(); return; }
  if (e.key === 'Escape') { selectImage(null); return; }
  if (!e.metaKey && !e.ctrlKey) {
    // 把光标放到图片后面再继续输入
    const img = selImg;
    selectImage(null);
    const r = document.createRange();
    r.setStartAfter(img);
    r.collapse(true);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  }
}, true);

$('#editor-scroll').addEventListener('scroll', placeImageTools);
window.addEventListener('resize', placeImageTools);
el.doc.addEventListener('input', () => selImg && requestAnimationFrame(placeImageTools));
el.doc.addEventListener('load', (e) => { if (e.target === selImg) placeImageTools(); }, true);

// ---------- 其他事件 ----------
el.navAll.addEventListener('click', () => setFilter('all'));
$('#btn-add-topic').addEventListener('click', newTopic);
$('#btn-new').addEventListener('click', newNote);
$('#btn-empty-new').addEventListener('click', newNote);
el.btnPin.addEventListener('click', togglePin);
el.btnDelete.addEventListener('click', deleteCurrent);
el.btnExport.addEventListener('click', () => state.selectedId && exportNotes([state.selectedId]));
$('#btn-open-dir').addEventListener('click', () => window.api.openNotesDir());
$('#btn-sidebar-hide').addEventListener('click', toggleSidebar);
$('#btn-sidebar-show').addEventListener('click', toggleSidebar);

el.search.addEventListener('input', () => {
  state.query = el.search.value;
  renderList();
});
el.search.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { el.search.value = ''; state.query = ''; renderList(); el.search.blur(); }
  if (e.key === 'Enter') { const first = visibleNotes()[0]; if (first) selectNote(first.id); }
});

// 列表里用上下方向键切换笔记
el.noteList.tabIndex = 0;
el.noteList.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  const list = visibleNotes();
  const i = list.findIndex((n) => n.id === state.selectedId);
  const next = list[Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
  if (next) selectNote(next.id).then(() => {
    const row = el.noteList.querySelector('.note-row.active');
    if (row) row.scrollIntoView({ block: 'nearest' });
  });
});

$('#color-pop').addEventListener('mousedown', (e) => e.preventDefault()); // 保住正文里的选区
$('#color-pop-clear').addEventListener('click', () => pickColor(colorPopTag, null));
paintColorButtons();

document.addEventListener('mousedown', (e) => {
  if (selImg && !el.doc.contains(e.target) && !imgBar.contains(e.target) && e.target !== imgHandle) selectImage(null);
  if (!$('#color-pop').classList.contains('hidden') && !$('#color-pop').contains(e.target) && !e.target.closest('.color-btn')) closeColorPop();
  if (!el.picker.classList.contains('hidden') && !el.picker.contains(e.target) && e.target.id !== 'btn-add-chip') closePicker();
  if (!el.menu.classList.contains('hidden') && !el.menu.contains(e.target)) closeMenu();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    // 有弹出框时 Esc 只关弹出框；没有弹出框时退出专注模式
    const popupOpen = ['#topic-picker', '#topic-menu', '#color-pop', '#ask-modal', '#crop-modal']
      .some((s) => { const n = $(s); return n && !n.classList.contains('hidden'); });
    closePicker(); closeMenu(); closeColorPop();
    if (!popupOpen && el.app.classList.contains('focus')) exitFocus();
  }
});

function toggleSidebar() {
  if (el.app.classList.contains('focus')) { exitFocus(); if (el.app.classList.contains('no-sidebar')) return; }
  const hidden = !el.app.classList.contains('no-sidebar');
  el.app.classList.toggle('no-sidebar', hidden);
  localStorage.setItem('sidebarHidden', hidden ? '1' : '');
}
if (localStorage.getItem('sidebarHidden')) el.app.classList.add('no-sidebar');

// 收起 / 展开中间的笔记列表（记在本机）
function toggleListPane() {
  if (el.app.classList.contains('focus')) { exitFocus(); if (el.app.classList.contains('no-list')) return; }
  const hidden = !el.app.classList.contains('no-list');
  el.app.classList.toggle('no-list', hidden);
  localStorage.setItem('listHidden', hidden ? '1' : '');
  $('#btn-toggle-list').title = hidden ? '展开笔记列表（⌘⌥L）' : '收起笔记列表（⌘⌥L）';
}
if (localStorage.getItem('listHidden')) {
  el.app.classList.add('no-list');
  $('#btn-toggle-list').title = '展开笔记列表（⌘⌥L）';
}
$('#btn-toggle-list').addEventListener('click', toggleListPane);

// 专注模式：左栏和列表都收起，窗口进入全屏；退出时恢复原样。
// 进入前窗口本来就是全屏的，退出时保持全屏。
let focusOwnsFullscreen = false;
function enterFocus() {
  if (el.app.classList.contains('focus')) return;
  el.app.classList.add('focus');
  $('#btn-focus').title = '退出专注模式（Esc 或 ⌘⌥F）';
  focusOwnsFullscreen = !document.body.classList.contains('fullscreen');
  if (focusOwnsFullscreen) window.api.setFullScreen(true);
  // 光标本来在正文里，就让它留在原处继续写；否则不去动光标（避免跳到笔记开头）
  const sel = window.getSelection();
  if (sel.rangeCount && el.doc.contains(sel.anchorNode)) el.doc.focus({ preventScroll: true });
}
function exitFocus() {
  if (!el.app.classList.contains('focus')) return;
  el.app.classList.remove('focus');
  $('#btn-focus').title = '专注模式：只留正文并全屏（⌘⌥F）';
  if (focusOwnsFullscreen) window.api.setFullScreen(false);
  focusOwnsFullscreen = false;
}
function toggleFocus() {
  if (el.app.classList.contains('focus')) exitFocus(); else enterFocus();
}
$('#btn-focus').addEventListener('click', toggleFocus);

// 拖栏的右边缘调宽度；双击恢复默认宽度（宽度记在本机）。
// 左栏拖到很窄会自动收起；中间的笔记列表不收起，免得找不到笔记。
const EDITOR_MIN = 560;
function makeResizable({ handle, pane, cssVar, storeKey, min, max, collapseBelow }) {
  const saved = Number(localStorage.getItem(storeKey));
  if (saved >= min && saved <= max) el.app.style.setProperty(cssVar, saved + 'px');
  handle.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const left = pane.getBoundingClientRect().left;
    el.app.classList.add('resizing');
    handle.classList.add('active');
    const onMove = (ev) => {
      const w = ev.clientX - left;
      if (collapseBelow) {
        const hidden = el.app.classList.contains('no-sidebar');
        if (w < collapseBelow) { if (!hidden) toggleSidebar(); return; }
        if (hidden) toggleSidebar();
      }
      // 给编辑区留够放工具条的宽度
      const others = [...el.app.children].reduce((sum, c) => sum + (c === pane || c.classList.contains('editor-pane') ? 0 : c.offsetWidth), 0);
      const room = window.innerWidth - others - EDITOR_MIN;
      el.app.style.setProperty(cssVar, Math.round(Math.max(min, Math.min(max, room, w))) + 'px');
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      el.app.classList.remove('resizing');
      handle.classList.remove('active');
      const cur = parseInt(el.app.style.getPropertyValue(cssVar), 10);
      if (cur) localStorage.setItem(storeKey, String(cur));
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
  handle.addEventListener('dblclick', () => {
    el.app.style.removeProperty(cssVar);
    localStorage.removeItem(storeKey);
  });
}
makeResizable({ handle: $('#side-resizer'), pane: $('.sidebar'), cssVar: '--col-side', storeKey: 'sidebarWidth', min: 160, max: 420, collapseBelow: 110 });
makeResizable({ handle: $('#list-resizer'), pane: $('.list-pane'), cssVar: '--col-list', storeKey: 'listWidth', min: 220, max: 560 });

window.api.onNotesChanged(() => reload());
window.api.onNewNote(newNote);
window.api.onNewTopic(newTopic);
window.api.onFocusSearch(() => { el.search.focus(); el.search.select(); });
window.api.onExportCurrent(() => state.selectedId && exportNotes([state.selectedId]));
window.api.onExportList(() => exportNotes(visibleNotes().map((n) => n.id)));
window.api.onFormat(runFormat);
window.api.onFullscreen((on) => {
  document.body.classList.toggle('fullscreen', !!on);
  // 用绿色按钮或菜单退出了全屏，专注模式也一起退出
  if (!on && focusOwnsFullscreen) { focusOwnsFullscreen = false; exitFocus(); }
});
// ⌥⇧⌘V：不排版，原样贴纯文本
window.api.onPastePlain(async () => {
  if (!selected()) return;
  if (!editorFocused()) el.doc.focus();
  const text = await window.api.readClipboardText();
  if (text) document.execCommand('insertText', false, text);
});
window.api.onToggleSidebar(toggleSidebar);
window.api.onToggleList(toggleListPane);
window.api.onToggleFocus(toggleFocus);
window.api.onChooseDir(async () => {
  await leaveCurrent();
  const dir = await window.api.chooseDir();
  if (!dir) return;
  state.selectedId = null;
  await reload();
  el.status.textContent = `笔记位置：${dir}`;
});

window.addEventListener('blur', () => flushSave());
window.addEventListener('beforeunload', () => { if (state.dirty) flushSave(); });

reload();
