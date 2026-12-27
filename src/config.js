import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigError } from './errors.js';

export const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BASE_CONFIG_PATH = path.join(PACKAGE_ROOT, 'config.json');

const SELECTOR_KEYS = [
  'courseTree',
  'leafItem',
  'leafTag',
  'leafTitle',
  'completedMarker',
  'activeLeaf',
  'unitTitle',
  'video',
  'playButton',
  'speedButton',
  'speedLabel',
  'speedOption',
  'playerAlert',
  'legacyUnfinishedItem',
  'legacyType',
  'legacyGoButton',
];

const TIMEOUT_KEYS = [
  'pageLoadTimeoutMs',
  'videoLoadTimeoutMs',
  'videoPlaybackTimeoutMs',
  'completionStatusTimeoutMs',
  'completionPollIntervalMs',
  'playbackProgressCheckMs',
  'loadPollIntervalMs',
];

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function deepMerge(base, override) {
  if (!isPlainObject(base) || !isPlainObject(override)) return override;
  const result = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (isPlainObject(value) && isPlainObject(base[key])) {
      result[key] = deepMerge(base[key], value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

function readJsonFile(filePath, label) {
  let text;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    throw new ConfigError(`无法读取${label}：${filePath}`, { cause: error });
  }
  try {
    // 去掉 UTF-8 BOM，其他内容保持严格 JSON（不允许 // 注释）。
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new ConfigError(
      `${label}不是合法 JSON：${filePath}\n请检查引号、逗号和反斜杠转义。原始错误：${error.message}`,
      { cause: error },
    );
  }
}

export function getByPath(object, dottedPath) {
  return dottedPath.split('.').reduce((value, key) => value?.[key], object);
}

/**
 * 读取内置基础配置；如果传入 --config 覆盖文件，则将其深度合并到基础配置上。
 * 覆盖文件可以只写需要修改的键，例如 user.courseUrl。
 */
export function loadConfig(configPath) {
  const base = readJsonFile(BASE_CONFIG_PATH, '基础配置文件');
  if (!configPath) {
    validateConfig(base);
    return { config: base, files: [BASE_CONFIG_PATH] };
  }
  const absolute = path.resolve(process.cwd(), configPath);
  if (absolute === BASE_CONFIG_PATH) {
    validateConfig(base);
    return { config: base, files: [BASE_CONFIG_PATH] };
  }
  const override = readJsonFile(absolute, '覆盖配置文件');
  if (!isPlainObject(override)) {
    throw new ConfigError(`覆盖配置文件顶层必须是 JSON 对象：${absolute}`);
  }
  const merged = deepMerge(base, override);
  validateConfig(merged);
  return { config: merged, files: [BASE_CONFIG_PATH, absolute] };
}

export function validateConfig(config) {
  const errors = [];
  const fail = (message) => errors.push(message);
  const requireString = (value, key, { allowEmpty = false } = {}) => {
    if (typeof value !== 'string' || (!allowEmpty && value.trim() === '')) {
      fail(`${key} 必须是${allowEmpty ? '' : '非空'}字符串`);
      return false;
    }
    return true;
  };
  const requirePositiveInt = (value, key) => {
    if (!Number.isInteger(value) || value <= 0) {
      fail(`${key} 必须是正整数（单位毫秒）`);
      return false;
    }
    return true;
  };

  if (!isPlainObject(config)) {
    throw new ConfigError('配置校验失败：顶层必须是 JSON 对象');
  }
  if (config.version !== 1) fail('version 必须是数字 1');
  if (!isPlainObject(config.user)) fail('缺少 user 用户配置对象');
  if (!isPlainObject(config.coreLogic)) fail('缺少 coreLogic 核心逻辑配置对象');
  if (errors.length > 0) {
    throw new ConfigError(`配置校验失败：\n- ${errors.join('\n- ')}`);
  }

  const { user, coreLogic } = config;
  if (requireString(user.courseUrl, 'user.courseUrl')) {
    try {
      const url = new URL(user.courseUrl);
      if (url.protocol !== 'https:') fail('user.courseUrl 必须使用 https://');
      if (!url.hostname) fail('user.courseUrl 缺少主机名');
    } catch {
      fail('user.courseUrl 不是合法 URL；请填写完整 https:// 课程页面地址');
    }
  }

  if (!isPlainObject(user.browser)) {
    fail('缺少 user.browser 对象');
  } else {
    if (requireString(user.browser.cdpEndpoint, 'user.browser.cdpEndpoint')) {
      try {
        const url = new URL(user.browser.cdpEndpoint);
        if (!['http:', 'https:'].includes(url.protocol)) {
          fail('user.browser.cdpEndpoint 必须是 http:// 或 https:// 地址');
        }
      } catch {
        fail('user.browser.cdpEndpoint 不是合法 URL（示例 http://127.0.0.1:9222）');
      }
    }
    requireString(user.browser.profileDir, 'user.browser.profileDir');
    requireString(user.browser.executablePath, 'user.browser.executablePath');
  }

  if (!isPlainObject(user.selectors)) {
    fail('缺少 user.selectors 对象');
  } else {
    for (const key of SELECTOR_KEYS) {
      requireString(user.selectors[key], `user.selectors.${key}`);
    }
    if (typeof user.selectors.speedOption === 'string' && !user.selectors.speedOption.includes('{speed}')) {
      fail('user.selectors.speedOption 必须包含 {speed} 占位符（示例 li[data-speed="{speed}"]）');
    }
  }

  if (!isPlainObject(user.manualIntervention)) {
    fail('缺少 user.manualIntervention 对象');
  } else {
    for (const key of ['urlIncludes', 'textMarkers']) {
      const value = user.manualIntervention[key];
      if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || item.trim() === '')) {
        fail(`user.manualIntervention.${key} 必须是由非空字符串组成的数组`);
      }
    }
  }

  if (!isPlainObject(user.timeoutsMs)) {
    fail('缺少 user.timeoutsMs 对象');
  } else {
    for (const key of TIMEOUT_KEYS) requirePositiveInt(user.timeoutsMs[key], `user.timeoutsMs.${key}`);
  }

  if (!isPlainObject(user.retries)) {
    fail('缺少 user.retries 对象');
  } else {
    const r = user.retries;
    if (!Number.isInteger(r.maxPerVideo) || r.maxPerVideo < 0) fail('user.retries.maxPerVideo 必须是非负整数');
    if (r.maxPerVideo > 20) fail('user.retries.maxPerVideo 不能超过 20（防止无限重试）');
    if (!Number.isInteger(r.baseDelayMs) || r.baseDelayMs < 0) fail('user.retries.baseDelayMs 必须是非负整数（毫秒）');
    if (typeof r.backoffFactor !== 'number' || r.backoffFactor < 1) fail('user.retries.backoffFactor 必须是大于等于 1 的数字');
    if (!Number.isInteger(r.maxDelayMs) || r.maxDelayMs < 0) fail('user.retries.maxDelayMs 必须是非负整数（毫秒）');
    if (Number.isFinite(r.baseDelayMs) && Number.isFinite(r.maxDelayMs) && r.baseDelayMs > r.maxDelayMs) {
      fail('user.retries.baseDelayMs 不能大于 maxDelayMs');
    }
  }

  if (!['curriculumOrder', 'continueFromActive'].includes(coreLogic.order)) {
    fail('coreLogic.order 只能是 "curriculumOrder" 或 "continueFromActive"');
  }
  if (typeof coreLogic.targetSpeed !== 'number' || !Number.isFinite(coreLogic.targetSpeed) || coreLogic.targetSpeed < 0.5 || coreLogic.targetSpeed > 2) {
    fail('coreLogic.targetSpeed 必须是 0.5–2 之间的数字（需为播放器提供的倍速）');
  }
  if (typeof coreLogic.requireTargetSpeed !== 'boolean') fail('coreLogic.requireTargetSpeed 必须是 true 或 false');
  requireString(coreLogic.videoTypeText, 'coreLogic.videoTypeText');
  requireString(coreLogic.endedEvent, 'coreLogic.endedEvent');
  requireString(coreLogic.mediaErrorEvent, 'coreLogic.mediaErrorEvent');
  requirePositiveInt(coreLogic.healthCheckIntervalMs, 'coreLogic.healthCheckIntervalMs');
  requirePositiveInt(coreLogic.stallTimeoutMs, 'coreLogic.stallTimeoutMs');
  requirePositiveInt(coreLogic.pauseGraceMs, 'coreLogic.pauseGraceMs');
  if (!Number.isInteger(coreLogic.maxResumeAttempts) || coreLogic.maxResumeAttempts < 0) {
    fail('coreLogic.maxResumeAttempts 必须是非负整数');
  }
  if (typeof coreLogic.maxProgressBackwardSeconds !== 'number' || coreLogic.maxProgressBackwardSeconds < 0) {
    fail('coreLogic.maxProgressBackwardSeconds 必须是非负数字');
  }
  if (
    Number.isFinite(coreLogic.healthCheckIntervalMs) &&
    Number.isFinite(coreLogic.stallTimeoutMs) &&
    coreLogic.stallTimeoutMs < coreLogic.healthCheckIntervalMs
  ) {
    fail('coreLogic.stallTimeoutMs 不能小于 healthCheckIntervalMs');
  }

  if (errors.length > 0) {
    throw new ConfigError(`配置校验失败：\n- ${errors.join('\n- ')}`);
  }
  return true;
}

export function resolveProfileDir(config) {
  return path.resolve(PACKAGE_ROOT, config.user.browser.profileDir);
}

export function summarizeConfig(config) {
  const timeouts = Object.fromEntries(
    Object.entries(config.user.timeoutsMs).filter(([key]) => !key.startsWith('_')),
  );
  return {
    courseUrl: config.user.courseUrl,
    cdpEndpoint: config.user.browser.cdpEndpoint,
    order: config.coreLogic.order,
    targetSpeed: config.coreLogic.targetSpeed,
    maxRetriesPerVideo: config.user.retries.maxPerVideo,
    timeoutsMs: timeouts,
  };
}
