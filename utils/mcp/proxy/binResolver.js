const fs = require('fs');
const path = require('path');
const os = require('os');

const isWindows = os.platform() === 'win32';

function findNpx() {
  const npxName = isWindows ? 'npx.cmd' : 'npx';
  const pathEnv = (process.env.PATH || process.env.Path || '');
  for (const dir of pathEnv.split(isWindows ? ';' : ':')) {
    const p = path.join(dir.trim(), npxName);
    if (fs.existsSync(p)) return p;
  }
  return npxName;
}

function findUvx() {
  const uvxName = isWindows ? 'uvx.exe' : 'uvx';
  const pathEnv = (process.env.PATH || process.env.Path || '');
  for (const dir of pathEnv.split(isWindows ? ';' : ':')) {
    const p = path.join(dir.trim(), uvxName);
    if (fs.existsSync(p)) return p;
  }
  return uvxName;
}

module.exports = {
  isWindows,
  findNpx,
  findUvx,
  NPX: findNpx(),
  UVX: findUvx()
};