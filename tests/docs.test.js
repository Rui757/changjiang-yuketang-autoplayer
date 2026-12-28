import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PACKAGE_ROOT } from '../src/config.js';

const read = (name) => fs.readFileSync(path.join(PACKAGE_ROOT, name), 'utf8').replace(/\r\n/g, '\n');

test('config.example.json 与 README 中嵌入的完整配置均和 config.json 一致', () => {
  const config = read('config.json').trim();
  assert.equal(read('config.example.json').trim(), config);
  assert.ok(read('README.md').includes(`\`\`\`json\n${config}\n\`\`\``));
});

test('发布样本配置不包含远程页面身份标识或常见凭据值', () => {
  for (const file of ['config.json', 'config.example.json', 'README.md']) {
    const text = read(file);
    assert.doesNotMatch(text, /studentLog\/\d{4,}/);
    assert.doesNotMatch(text, /gho_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}/);
    assert.doesNotMatch(text, /[?&](sessionid|user_session)=/i);
  }
});

test('pnpm-lock.yaml 的 playwright-core 声明与 package.json 同步', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = read('pnpm-lock.yaml');
  assert.ok(
    lock.includes(`specifier: ${pkg.dependencies['playwright-core']}`),
    'pnpm-lock.yaml 的 specifier 与 package.json 不一致',
  );
  assert.match(lock, /playwright-core:\s+specifier: .+\s+version: \d+\.\d+\.\d+/);
});
