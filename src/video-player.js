import {
  inspectManualIntervention,
  manualInterventionError,
} from './browser.js';
import { RetryableError } from './errors.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function normalize(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

function parseSpeedLabel(text) {
  if (typeof text !== 'string') return null;
  const match = text.replace(/\s+/g, '').match(/([0-9]+(?:\.[0-9]+)?)X/i);
  return match ? Number.parseFloat(match[1]) : null;
}

/** 读取当前 HTML5 Video、当前目录标题和播放器提示。 */
export async function readVideoState(page, config) {
  const { selectors } = config.user;
  const raw = await page.evaluate(
    ({ s }) => {
      const norm = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
      const video = document.querySelector(s.video);
      const active = document.querySelector(s.activeLeaf);
      const speedButton = document.querySelector(s.speedButton);
      const alert = document.querySelector(s.playerAlert);
      const duration = video && Number.isFinite(video.duration) ? video.duration : null;
      const currentTime = video && Number.isFinite(video.currentTime) ? video.currentTime : null;
      return {
        url: location.href,
        documentTitle: document.title,
        exists: Boolean(video),
        activeTitle: norm(active?.querySelector(s.leafTitle)?.innerText),
        unitTitle: norm(document.querySelector(s.unitTitle)?.innerText),
        readyState: video?.readyState ?? -1,
        networkState: video?.networkState ?? -1,
        duration,
        currentTime,
        paused: video?.paused ?? null,
        ended: video?.ended ?? null,
        playbackRate: video?.playbackRate ?? null,
        mediaError: video?.error
          ? { code: video.error.code ?? null, message: video.error.message ?? '' }
          : null,
        playerAlert: norm(alert?.innerText ?? alert?.textContent),
        speedText: norm(speedButton?.querySelector(s.speedLabel)?.innerText),
        pageTitle: document.title,
        bodySnippet: norm(document.body?.innerText?.slice(0, 800)),
      };
    },
    { s: selectors },
  );
  raw.speedValue = parseSpeedLabel(raw.speedText);
  return raw;
}

function matchesTarget(state, target) {
  return (
    state.exists &&
    state.activeTitle === target.title &&
    state.unitTitle === target.title
  );
}

export async function waitForVideoLoaded(page, config, target, timeoutMs = config.user.timeoutsMs.videoLoadTimeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    const manual = await inspectManualIntervention(page, config).catch(() => ({ manual: false }));
    if (manual.manual) throw manualInterventionError(manual);
    last = await readVideoState(page, config).catch(() => null);
    if (last?.mediaError) {
      throw new RetryableError('MEDIA_ERROR', `视频加载报错：${last.mediaError.message || last.mediaError.code}`, {
        details: last,
      });
    }
    if (last && /加载失败|播放失败|视频不存在|已下架/.test(last.playerAlert)) {
      throw new RetryableError('VIDEO_LOAD_FAILED', `播放器提示：${last.playerAlert}`, { details: last });
    }
    if (matchesTarget(last, target) && last.duration > 0 && last.readyState >= 1) {
      return last;
    }
    await sleep(config.user.timeoutsMs.loadPollIntervalMs);
  }
  throw new RetryableError(
    'VIDEO_LOAD_TIMEOUT',
    `切换知识点后等待视频就绪超时（${timeoutMs}ms）：${target.title}`,
    { details: last },
  );
}

function speedOptionSelector(config, speed) {
  return config.user.selectors.speedOption.replaceAll('{speed}', String(speed));
}

/**
 * 只能操作网站自身的倍速界面。该播放器仅在速度控件内出现真实 mousemove 后才接受选项，
 * 所以这里用 Playwright 的浏览器鼠标事件做短距离移动，不直接写 video.playbackRate。
 */
export async function ensurePlaybackSpeed(page, config, logger) {
  const targetSpeed = config.coreLogic.targetSpeed;
  let state = await readVideoState(page, config);
  if (state.ended) return state;
  if (targetSpeed === 1) return state;
  if (
    state.speedValue !== null &&
    Math.abs(state.speedValue - targetSpeed) < 0.001 &&
    Math.abs((state.playbackRate ?? 0) - targetSpeed) < 0.01
  ) {
    logger.info('speed_already_set', { targetSpeed });
    return state;
  }

  const speedButton = page.locator(config.user.selectors.speedButton).first();
  try {
    await speedButton.waitFor({ state: 'visible', timeout: 5000 });
    await speedButton.hover({ timeout: 5000 });
    await sleep(120);
    const buttonBox = await speedButton.boundingBox();
    if (!buttonBox) throw new Error('倍速控件没有可点击区域');
    await page.mouse.move(
      buttonBox.x + buttonBox.width * 0.3,
      buttonBox.y + buttonBox.height * 0.25,
      { steps: 4 },
    );
    await sleep(80);
    const option = speedButton.locator(speedOptionSelector(config, targetSpeed)).first();
    await option.waitFor({ state: 'visible', timeout: 3000 });
    const optionBox = await option.boundingBox();
    if (!optionBox) throw new Error('目标倍速选项没有可点击区域');
    await page.mouse.move(optionBox.x + optionBox.width / 2, optionBox.y + optionBox.height / 2, {
      steps: 12,
    });
    await sleep(120);
    await page.mouse.down();
    await sleep(80);
    await page.mouse.up();
  } catch (error) {
    throw new RetryableError('SPEED_SWITCH_FAILED', `无法在播放器界面选择 ${targetSpeed}X：${error.message}`, {
      cause: error,
    });
  }

  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    await sleep(200);
    state = await readVideoState(page, config);
    if (
      state.speedValue !== null &&
      Math.abs(state.speedValue - targetSpeed) < 0.001 &&
      Math.abs((state.playbackRate ?? 0) - targetSpeed) < 0.01
    ) {
      logger.info('speed_switched_via_ui', { targetSpeed, playbackRate: state.playbackRate });
      return state;
    }
  }
  if (config.coreLogic.requireTargetSpeed) {
    throw new RetryableError(
      'SPEED_NOT_APPLIED',
      `播放器界面未能切换到 ${targetSpeed}X（当前界面 ${state.speedText || '未知'}，video.playbackRate=${state.playbackRate}）。`,
      { details: state },
    );
  }
  logger.warn('speed_switch_ignored', { targetSpeed, actual: state.playbackRate });
  return state;
}

/** 通过原生播放按钮开始/恢复，并验证时间确实前进。 */
export async function ensurePlaying(page, config, logger) {
  let before = await readVideoState(page, config);
  if (before.ended) return { alreadyEnded: true, state: before };
  if (!before.exists) {
    throw new RetryableError('VIDEO_NOT_FOUND', '当前页面没有找到配置的视频元素');
  }
  if (before.paused) {
    logger.info('click_native_play', { title: before.unitTitle });
    try {
      await page.locator(config.user.selectors.playButton).first().click({ timeout: 5000 });
    } catch (error) {
      throw new RetryableError('PLAY_BUTTON_CLICK_FAILED', `点击播放按钮失败：${error.message}`, { cause: error });
    }
    await sleep(300);
    before = await readVideoState(page, config);
  }
  const windowMs = config.user.timeoutsMs.playbackProgressCheckMs;
  const startState = before;
  await sleep(windowMs);
  const after = await readVideoState(page, config);
  if (after.ended) return { alreadyEnded: true, state: after };
  if (!after.exists || after.paused) {
    throw new RetryableError('PLAYBACK_NOT_STARTED', '点击播放后视频仍处于暂停状态', { details: after });
  }
  const advanced =
    startState.currentTime !== null && after.currentTime !== null
      ? after.currentTime - startState.currentTime
      : -1;
  if (!(advanced > 0.05)) {
    throw new RetryableError(
      'PLAYBACK_NOT_ADVANCING',
      `开始播放 ${windowMs}ms 后进度没有前进（${startState.currentTime} → ${after.currentTime}）`,
      { details: { startState, after } },
    );
  }
  if (
    config.coreLogic.requireTargetSpeed &&
    Math.abs((after.playbackRate ?? 0) - config.coreLogic.targetSpeed) > 0.01
  ) {
    throw new RetryableError(
      'PLAYBACK_SPEED_MISMATCH',
      `实际播放倍速 ${after.playbackRate} 与配置 ${config.coreLogic.targetSpeed} 不一致`,
      { details: after },
    );
  }
  return { alreadyEnded: false, state: after, advanced };
}

/**
 * 为当前 video 安装一次性的 ended/error 事件监听器。
 * 返回的 Promise 只在真实媒体事件发生时 resolve；正常结束不靠高频轮询猜测。
 */
export function armEndedEvent(page, config) {
  const { video: selector, speedButton, playerAlert } = config.user.selectors;
  const endedEvent = config.coreLogic.endedEvent;
  const errorEvent = config.coreLogic.mediaErrorEvent;
  const rawPromise = page.evaluate(
    ({ videoSelector, endedName, errorName }) =>
      new Promise((resolve) => {
        const video = document.querySelector(videoSelector);
        const snapshot = () => ({
          signalAt: Date.now(),
          currentTime: Number.isFinite(video?.currentTime) ? video.currentTime : null,
          duration: Number.isFinite(video?.duration) ? video.duration : null,
          paused: video?.paused ?? null,
          ended: video?.ended ?? null,
          readyState: video?.readyState ?? null,
          playbackRate: video?.playbackRate ?? null,
          mediaError: video?.error
            ? { code: video.error.code ?? null, message: video.error.message ?? '' }
            : null,
        });
        if (!video) {
          resolve({ signal: 'missing' });
          return;
        }
        if (video.ended) {
          resolve({ signal: 'ended', ...snapshot() });
          return;
        }
        let settled = false;
        const finish = (signal) => {
          if (settled) return;
          settled = true;
          video.removeEventListener(endedName, onEnded);
          video.removeEventListener(errorName, onError);
          resolve({ signal, ...snapshot() });
        };
        const onEnded = () => finish('ended');
        const onError = () => finish('error');
        video.addEventListener(endedName, onEnded, { once: true });
        video.addEventListener(errorName, onError, { once: true });
      }),
    { videoSelector: selector, endedName: endedEvent, errorName: errorEvent },
  );
  return rawPromise.catch((error) => ({
    signal: 'waiter_error',
    message: error.message,
    signalAt: Date.now(),
  }));
}

/** 人工介入场景：尽量用播放器原生按钮把正在播放的视频暂停。 */
export async function pausePlaybackBestEffort(page, config, logger) {
  try {
    const state = await readVideoState(page, config);
    if (state.exists && state.paused === false && state.ended === false) {
      await page.locator(config.user.selectors.playButton).first().click({ timeout: 1500 });
      logger?.warn('playback_paused_for_manual_intervention', { title: state.unitTitle });
    }
  } catch {
    // 页面可能已跳转到登录页而没有播放器；保持原始人工介入提示即可。
  }
}

export { parseSpeedLabel, normalize };
