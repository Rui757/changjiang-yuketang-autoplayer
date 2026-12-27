import {
  inspectManualIntervention,
  manualInterventionError,
} from './browser.js';
import { RetryableError, StopRequestedError } from './errors.js';
import {
  pausePlaybackBestEffort,
  readVideoState,
} from './video-player.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function round(value, digits = 1) {
  return Number.isFinite(value) ? Number(value.toFixed(digits)) : value;
}

function waitForTickOrSignal(signalPromise, ms) {
  let timer;
  const tick = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ kind: 'tick' }), ms);
  });
  return Promise.race([
    signalPromise.then((result) => ({ kind: 'signal', result })),
    tick,
  ]).finally(() => clearTimeout(timer));
}

function endedSummary(result, now = Date.now()) {
  return {
    signal: 'ended',
    signalAt: result.signalAt ?? now,
    currentTime: result.currentTime,
    duration: result.duration,
    playbackRate: result.playbackRate,
    ended: result.ended,
  };
}

/**
 * 等待真实的 ended 事件，同时每 healthCheckIntervalMs 做一次低频健康检查。
 * 不修改 currentTime，不 dispatch 任何媒体事件；异常时抛出 RetryableError 供外层有限重试。
 */
export async function monitorPlayback({
  page,
  config,
  logger,
  target,
  endedSignal,
  startState,
  stopCheck = () => false,
}) {
  const tickMs = config.coreLogic.healthCheckIntervalMs;
  const startedAt = Date.now();
  const hardDeadline = startedAt + config.user.timeoutsMs.videoPlaybackTimeoutMs;
  let lastTime = startState.currentTime ?? 0;
  let lastProgressAt = startedAt;
  let pausedSince = null;
  let resumeAttempts = 0;
  let lastProgressLogAt = 0;
  const signalPromise = Promise.resolve(endedSignal);
  let lastSnapshot = startState;

  logger.info('playback_monitor_started', {
    title: target.title,
    currentTime: round(startState.currentTime),
    duration: round(startState.duration),
    playbackRate: startState.playbackRate,
  });

  for (;;) {
    const winner = await waitForTickOrSignal(signalPromise, tickMs);

    if (winner.kind === 'signal') {
      const result = winner.result ?? {};
      if (result.signal === 'ended') {
        logger.info('ended_event_received', {
          title: target.title,
          currentTime: round(result.currentTime, 2),
          duration: round(result.duration, 2),
          eventLagMs: Math.max(0, Date.now() - (result.signalAt ?? Date.now())),
        });
        return endedSummary(result);
      }
      if (result.signal === 'error') {
        throw new RetryableError(
          'MEDIA_ERROR_EVENT',
          `播放器触发媒体 error 事件：${result.mediaError?.message || result.mediaError?.code || '未知错误'}`,
          { details: result },
        );
      }
      if (result.signal === 'missing') {
        throw new RetryableError('VIDEO_ELEMENT_MISSING', '安装 ended 监听时没有找到 video 元素');
      }
      if (result.signal === 'waiter_error') {
        const after = await readVideoState(page, config).catch(() => null);
        if (after?.ended) {
          logger.warn('ended_waiter_lost_but_state_ended', { message: result.message });
          return endedSummary(after);
        }
        throw new RetryableError(
          'END_WAITER_BROKEN',
          `等待 ended 事件期间页面上下文发生变化：${result.message}`,
          { details: { result, after } },
        );
      }
      throw new RetryableError('UNKNOWN_END_SIGNAL', `未知的结束等待信号：${JSON.stringify(result)}`);
    }

    if (stopCheck()) {
      await pausePlaybackBestEffort(page, config, logger);
      throw new StopRequestedError();
    }

    const now = Date.now();
    const manual = await inspectManualIntervention(page, config).catch(() => ({ manual: false }));
    if (manual.manual) {
      await pausePlaybackBestEffort(page, config, logger);
      throw manualInterventionError(manual);
    }

    let state;
    try {
      state = await readVideoState(page, config);
    } catch (error) {
      throw new RetryableError('STATE_READ_FAILED', `读取视频状态失败：${error.message}`, { cause: error });
    }
    lastSnapshot = state;

    if (!state.exists) {
      throw new RetryableError('VIDEO_DISAPPEARED', '播放期间 video 元素消失', { details: state });
    }
    if (state.activeTitle !== target.title || state.unitTitle !== target.title) {
      throw new RetryableError('UNEXPECTED_NAVIGATION', '播放期间当前知识点发生变化，可能发生了错误跳转', {
        details: { expected: target.title, activeTitle: state.activeTitle, unitTitle: state.unitTitle, url: state.url },
      });
    }
    if (state.mediaError) {
      throw new RetryableError('MEDIA_ERROR', `播放期间媒体报错：${state.mediaError.message || state.mediaError.code}`, {
        details: state,
      });
    }
    if (/加载失败|播放失败|视频不存在|已下架/.test(state.playerAlert)) {
      throw new RetryableError('PLAYER_ERROR_ALERT', `播放器提示：${state.playerAlert}`, { details: state });
    }

    // 有些情况下 ended 已经触发但 Promise 往返被卡住；真实 ended=true 可作兜底确认。
    if (state.ended === true) {
      logger.warn('ended_state_observed_without_promise', { title: target.title });
      return endedSummary(state, now);
    }

    if (state.currentTime !== null && state.currentTime < lastTime - config.coreLogic.maxProgressBackwardSeconds) {
      throw new RetryableError(
        'PLAYBACK_REWIND_DETECTED',
        `播放进度异常倒退：${lastTime} → ${state.currentTime}`,
        { details: state },
      );
    }
    if (state.currentTime !== null && state.currentTime > lastTime + 0.05) {
      lastTime = state.currentTime;
      lastProgressAt = now;
    }

    if (now - lastProgressLogAt >= tickMs || lastProgressLogAt === 0) {
      lastProgressLogAt = now;
      const percent = state.duration > 0 ? (state.currentTime / state.duration) * 100 : null;
      logger.info('video_progress', {
        title: target.title,
        currentTime: round(state.currentTime),
        duration: round(state.duration),
        percent: round(percent),
        playbackRate: state.playbackRate,
        paused: state.paused,
        resumeAttempts,
      });
    }

    if (state.paused) {
      if (pausedSince === null) {
        pausedSince = now;
        logger.warn('unexpected_pause_detected', {
          title: target.title,
          currentTime: round(state.currentTime),
          graceMs: config.coreLogic.pauseGraceMs,
        });
      }
      if (now - pausedSince >= config.coreLogic.pauseGraceMs) {
        if (resumeAttempts >= config.coreLogic.maxResumeAttempts) {
          throw new RetryableError(
            'PLAYBACK_PAUSED',
            `视频意外暂停且自动恢复 ${resumeAttempts} 次仍未成功（${target.title}）`,
            { details: state },
          );
        }
        resumeAttempts += 1;
        logger.warn('auto_resume_attempt', { title: target.title, attempt: resumeAttempts });
        try {
          await page.locator(config.user.selectors.playButton).first().click({ timeout: 5000 });
        } catch (error) {
          throw new RetryableError('RESUME_CLICK_FAILED', `自动点击播放失败：${error.message}`, {
            cause: error,
            details: state,
          });
        }
        pausedSince = Date.now();
        await sleep(300);
      }
    } else {
      pausedSince = null;
      if (now - lastProgressAt >= config.coreLogic.stallTimeoutMs) {
        throw new RetryableError(
          'PLAYBACK_STALLED',
          `视频未暂停但 ${config.coreLogic.stallTimeoutMs}ms 内进度没有前进（${target.title}）`,
          { details: state },
        );
      }
    }

    if (now >= hardDeadline) {
      throw new RetryableError(
        'VIDEO_PLAYBACK_TIMEOUT',
        `单个视频运行超过 ${config.user.timeoutsMs.videoPlaybackTimeoutMs}ms 仍未自然结束（${target.title}）`,
        { details: state },
      );
    }
  }

  return endedSummary(lastSnapshot, Date.now());
}
