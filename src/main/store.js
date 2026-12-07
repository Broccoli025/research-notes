// 笔记存储：每条笔记一个带 YAML frontmatter 的 .md 文件，主题和颜色存在 topics.json，
// 粘贴进来的图片存在 attachments/ 子文件夹。全部是普通文件，换别的工具也能打开。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const matter = require('gray-matter');
const { shell } = require('electron');

// 主题可选的颜色（和界面里的色板一一对应）
const TOPIC_COLORS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'gray'];

class NoteStore {
  constructor(dir) {
    this.setDir(dir);
  }

  setDir(dir) {
    this.dir = dir;
    this.attachDir = path.join(dir, 'attachments');
    fs.mkdirSync(dir, { recursive: true });
  }

  // ---------- 笔记 ----------
  listFiles() {
    return fs
      .readdirSync(this.dir, { withFileTypes: true })
      .filter((d) => d.isFile() && d.name.toLowerCase().endsWith('.md') && !d.name.startsWith('.'))
      .map((d) => path.join(this.dir, d.name));
  }

  readFile(file) {
    const parsed = matter(fs.readFileSync(file, 'utf8'));
    const fm = parsed.data || {};
    const stat = fs.statSync(file);
    const created = validDate(fm.created) || stat.birthtime;
    const updated = validDate(fm.updated) || stat.mtime;
    const content = parsed.content.replace(/^\n+/, '');
    return {
      id: String(fm.id || path.basename(file, '.md')),
      title: deriveTitle(content) || String(fm.title || '') || '新笔记',
      topics: normalizeTopics(fm.topics),
      pinned: fm.pinned === true,
      created: created.toISOString(),
      updated: updated.toISOString(),
      content,
      file,
    };
  }

  list() {
    const notes = [];
    for (const file of this.listFiles()) {
      try {
        notes.push(this.readFile(file));
      } catch (err) {
        console.error('无法读取笔记', file, err.message);
      }
    }
    // 按创建时间从新到旧
    notes.sort((a, b) => (a.created < b.created ? 1 : -1));
    return notes;
  }

  findFileById(id) {
    for (const file of this.listFiles()) {
      try {
        const { data } = matter(fs.readFileSync(file, 'utf8'));
        if (String(data.id) === String(id)) return file;
      } catch {
        /* 跳过损坏文件 */
      }
    }
    return null;
  }

  save(input) {
    const now = new Date().toISOString();
    const existingFile = input.id ? this.findFileById(input.id) : null;
    const existing = existingFile ? this.readFile(existingFile) : null;
    const content = String(input.content !== undefined ? input.content : existing ? existing.content : '').replace(/\r\n/g, '\n');

    const note = {
      id: existing ? existing.id : input.id || newId(),
      title: deriveTitle(content) || '新笔记',
      topics: input.topics !== undefined ? normalizeTopics(input.topics) : existing ? existing.topics : [],
      pinned: input.pinned !== undefined ? input.pinned === true : existing ? existing.pinned : false,
      created: existing ? existing.created : now, // 创建时间只在第一次保存时写入，之后不变
      updated: now,
      content,
    };

    const targetFile = this.uniquePath(note, existingFile);
    const body = matter.stringify('\n' + note.content.replace(/\n*$/, '\n'), {
      id: note.id,
      title: note.title,
      topics: note.topics,
      ...(note.pinned ? { pinned: true } : {}),
      created: note.created,
      updated: note.updated,
    });
    if (existingFile && existingFile !== targetFile) fs.renameSync(existingFile, targetFile);
    fs.writeFileSync(targetFile, body, 'utf8');
    this.ensureTopics(note.topics);
    return { ...note, file: targetFile };
  }

  // 文件名 = 创建日期 + 标题 + 短 id，在 Finder 里按名字排就是按日期排
  uniquePath(note, currentFile) {
    const day = localDay(note.created);
    const slug = slugify(note.title) || '新笔记';
    const target = path.join(this.dir, `${day} ${slug}-${note.id.slice(0, 6)}.md`);
    if (currentFile && path.resolve(currentFile) === path.resolve(target)) return currentFile;
    return target;
  }

  async remove(id) {
    const file = this.findFileById(id);
    if (!file) return false;
    await shell.trashItem(file); // 进废纸篓，可恢复
    return true;
  }

  // 和备忘录一样：新建后什么都没写就离开的笔记直接丢掉，不进废纸篓
  discardIfEmpty(id) {
    const file = this.findFileById(id);
    if (!file) return false;
    if (this.readFile(file).content.trim()) return false;
    fs.unlinkSync(file);
    return true;
  }

  reveal(id) {
    const file = this.findFileById(id);
    if (file) shell.showItemInFolder(file);
  }

  // ---------- 主题 ----------
  topicsFile() {
    return path.join(this.dir, 'topics.json');
  }

  readTopics() {
    try {
      const arr = JSON.parse(fs.readFileSync(this.topicsFile(), 'utf8'));
      if (Array.isArray(arr)) {
        return arr
          .filter((t) => t && t.name)
          .map((t) => ({ name: String(t.name).trim(), color: TOPIC_COLORS.includes(t.color) ? t.color : 'gray' }));
      }
    } catch {
      /* 文件不存在或损坏时视为空 */
    }
    return [];
  }

  writeTopics(topics) {
    fs.writeFileSync(this.topicsFile(), JSON.stringify(topics, null, 2), 'utf8');
  }

  // 笔记里出现但列表里没有的主题（比如手动改过文件）补进列表，自动分配颜色
  ensureTopics(names) {
    const topics = this.readTopics();
    const known = new Set(topics.map((t) => t.name.toLowerCase()));
    let changed = false;
    for (const name of names) {
      if (known.has(name.toLowerCase())) continue;
      topics.push({ name, color: TOPIC_COLORS[topics.length % TOPIC_COLORS.length] });
      known.add(name.toLowerCase());
      changed = true;
    }
    if (changed) this.writeTopics(topics);
    return topics;
  }

  listTopics() {
    const names = new Set();
    for (const n of this.list()) n.topics.forEach((t) => names.add(t));
    return this.ensureTopics([...names]);
  }

  addTopic(name, color) {
    const clean = String(name || '').trim();
    if (!clean) return { ok: false, error: '主题名不能为空' };
    const topics = this.readTopics();
    if (topics.some((t) => t.name.toLowerCase() === clean.toLowerCase())) return { ok: false, error: '已经有这个主题了' };
    topics.push({ name: clean, color: TOPIC_COLORS.includes(color) ? color : TOPIC_COLORS[topics.length % TOPIC_COLORS.length] });
    this.writeTopics(topics);
    return { ok: true, topics };
  }

  setTopicColor(name, color) {
    const topics = this.readTopics().map((t) => (t.name === name ? { ...t, color } : t));
    this.writeTopics(topics);
    return topics;
  }

  // 改名：主题列表和所有用到它的笔记一起改
  renameTopic(oldName, newName) {
    const clean = String(newName || '').trim();
    if (!clean) return { ok: false, error: '主题名不能为空' };
    const topics = this.readTopics();
    const clash = topics.find((t) => t.name.toLowerCase() === clean.toLowerCase() && t.name !== oldName);
    // 改成已有主题的名字 = 合并两个主题
    const next = clash ? topics.filter((t) => t.name !== oldName) : topics.map((t) => (t.name === oldName ? { ...t, name: clean } : t));
    const target = clash ? clash.name : clean;
    for (const n of this.list()) {
      if (!n.topics.includes(oldName)) continue;
      const replaced = n.topics.map((t) => (t === oldName ? target : t));
      this.rewriteTopics(n, replaced);
    }
    this.writeTopics(next);
    return { ok: true, topics: next, merged: !!clash };
  }

  // 删除主题：笔记本身保留，只去掉这个主题
  deleteTopic(name) {
    for (const n of this.list()) {
      if (n.topics.includes(name)) this.rewriteTopics(n, n.topics.filter((t) => t !== name));
    }
    const next = this.readTopics().filter((t) => t.name !== name);
    this.writeTopics(next);
    return next;
  }

  // 只改主题，不动修改时间
  rewriteTopics(note, topics) {
    const parsed = matter(fs.readFileSync(note.file, 'utf8'));
    parsed.data.topics = normalizeTopics(topics);
    fs.writeFileSync(note.file, matter.stringify(parsed.content, parsed.data), 'utf8');
  }

  // ---------- 图片附件 ----------
  saveAttachment(buffer, ext) {
    fs.mkdirSync(this.attachDir, { recursive: true });
    const name = `${localDay(new Date().toISOString())}-${newId()}.${ext || 'png'}`;
    fs.writeFileSync(path.join(this.attachDir, name), buffer);
    return `attachments/${name}`;
  }
}

// ---------- 工具函数 ----------
function newId() {
  return crypto.randomBytes(6).toString('hex');
}

function validDate(v) {
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

function localDay(iso) {
  const d = new Date(iso);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function normalizeTopics(topics) {
  const arr = Array.isArray(topics) ? topics : String(topics || '').split(/[,，]+/);
  const seen = new Set();
  return arr
    .map((t) => String(t).trim())
    .filter((t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
}

// 和备忘录一样：第一行就是标题
function deriveTitle(content) {
  const line = String(content || '')
    .split('\n')
    .map((l) =>
      l
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // 图片
        .replace(/<[^>]+>/g, '')
        .replace(/^[#>\-*+\s`]+/, '')
        .replace(/^\[[ xX]\]\s*/, '')
        .replace(/[*_~=`]+/g, '')
        .trim()
    )
    .find((l) => l.length > 0);
  return line ? line.slice(0, 80) : '';
}

function slugify(title) {
  return String(title)
    .replace(/[\\/:*?"<>|\n\r\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

module.exports = { NoteStore, TOPIC_COLORS, deriveTitle };
