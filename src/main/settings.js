// 应用设置：目前只有笔记保存位置。保存在 Electron 的 userData 目录下。
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

function defaults() {
  return { notesDir: path.join(app.getPath('documents'), '科研笔记') };
}

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function load() {
  try {
    return { ...defaults(), ...JSON.parse(fs.readFileSync(settingsPath(), 'utf8')) };
  } catch {
    return defaults();
  }
}

function save(partial) {
  const next = { ...load(), ...partial };
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(next, null, 2), 'utf8');
  return next;
}

module.exports = { load, save };
