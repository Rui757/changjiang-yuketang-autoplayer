import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  loadConfig,
  validateConfig,
  summarizeConfig,
} from '../src/config.js';
import { ConfigError } from '../src/errors.js';

const { config: base } = loadConfig();

function flattenedLeaves(value, prefix = '', output = []) {
  if (Array.isArray(value)) {
    output.push(prefix);
    return output;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (key.startsWith('_')) continue;
      flattenedLeaves(child, prefix ? `${prefix}.${key}` : key, output);
    }
    return output;
  }
  output.push(prefix);
  return output;
}

test('基础配置合法，且每个可编辑配置项都有相邻的中文注释', () => {
  assert.equal(validateConfig(base), true);
  const leaves = flattenedLeaves(base).filter((item) => item !== 'version');
  for (const dotted of leaves) {
    const parts = dotted.split('.');
    const key = parts.at(-1);
    const parent = parts.slice(0, -1).reduce((value, part) => value[part], base);
    const comment = parent[`_comment_${key}`];
    assert.equal(typeof comment, 'string', `${dotted} 缺少 _comment_${key}`);
    assert.match(comment, /用途|说明/);
    assert.ok(comment.length >= 20, `${dotted} 注释过短`);
  }
});

test('必填选择器缺失或为空时给出带路径的中文错误', () => {
  const broken = structuredClone(base);
  broken.user.selectors.video = '';
  assert.throws(
    () => validateConfig(broken),
    (error) => error instanceof ConfigError && error.message.includes('user.selectors.video') && error.message.includes('非空字符串'),
  );
});

test('非法 URL、超时、顺序、倍速与重试上限会被拒绝', () => {
  const cases = [
    ['url', (c) => (c.user.courseUrl = 'not-a-url'), 'user.courseUrl'],
    ['protocol', (c) => (c.user.courseUrl = 'http://example.com'), 'https://'],
    ['timeout', (c) => (c.user.timeoutsMs.videoLoadTimeoutMs = 0), 'videoLoadTimeoutMs'],
    ['order', (c) => (c.coreLogic.order = 'random'), 'coreLogic.order'],
    ['speed', (c) => (c.coreLogic.targetSpeed = 8), 'targetSpeed'],
    ['placeholder', (c) => (c.user.selectors.speedOption = 'li[data-speed="2"]'), '{speed}'],
    ['retry bound', (c) => (c.user.retries.maxPerVideo = 21), '不能超过 20'],
    ['backoff', (c) => (c.user.retries.backoffFactor = 0.5), 'backoffFactor'],
  ];
  for (const [name, mutate, expected] of cases) {
    const broken = structuredClone(base);
    mutate(broken);
    assert.throws(() => validateConfig(broken), (error) => error.message.includes(expected), name);
  }
});

test('覆盖文件只修改指定字段并保留基础配置', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ykt-config-test-'));
  const file = path.join(dir, 'override.json');
  fs.writeFileSync(
    file,
    JSON.stringify({ user: { courseUrl: 'https://example.com/course/1' }, coreLogic: { targetSpeed: 2, order: 'continueFromActive' } }),
    'utf8',
  );
  try {
    const { config, files } = loadConfig(file);
    assert.equal(files.length, 2);
    assert.equal(config.user.courseUrl, 'https://example.com/course/1');
    assert.equal(config.coreLogic.targetSpeed, 2);
    assert.equal(config.coreLogic.order, 'continueFromActive');
    assert.equal(config.user.selectors.video, base.user.selectors.video);
    assert.ok(summarizeConfig(config).timeoutsMs.videoLoadTimeoutMs > 0);
    assert.ok(!Object.keys(summarizeConfig(config).timeoutsMs).some((key) => key.startsWith('_')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('非法 JSON 给出明确位置提示', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ykt-config-test-'));
  const file = path.join(dir, 'broken.json');
  fs.writeFileSync(file, '{ "coreLogic": { "order": "curriculumOrder", } }', 'utf8');
  try {
    assert.throws(() => loadConfig(file), (error) => error instanceof ConfigError && error.message.includes('不是合法 JSON'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
