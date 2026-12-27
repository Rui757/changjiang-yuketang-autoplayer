import {
  ensureCourseWorkspace,
  inspectManualIntervention,
  manualInterventionError,
} from './browser.js';
import {
  findLeaf,
  inventoryStats,
  isCompleted,
  pendingBrief,
  pendingVideos,
  planQueue,
  readCourseSnapshot,
} from './course-tree.js';
import {
  AppError,
  FatalRunError,
  ManualInterventionError,
  RetryableError,
  StopRequestedError,
} from './errors.js';
import { monitorPlayback } from './playback-monitor.js';
import { retryAsync } from './retry.js';
import {
  armEndedEvent,
  ensurePlaybackSpeed,
  ensurePlaying,
  pausePlaybackBestEffort,
  readVideoState,
  waitForVideoLoaded,
} from './video-player.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function seconds(value, digits = 1) {
  return Number.isFinite(value) ? Number(value.toFixed(digits)) : null;
}

export class AutoPlayer {
  constructor({ page, config, logger, onlyIndex, limit }) {
    this.page = page;
    this.config = config;
    this.logger = logger;
    this.onlyIndex = onlyIndex;
    this.limit = limit;
    this.stopRequested = false;
  }

  requestStop() {
    this.stopRequested = true;
  }

  async run({ dryRun = false } = {}) {
    const startedAt = Date.now();
    const summary = {
      runId: this.logger.runId,
      startedAt: new Date(startedAt).toISOString(),
      status: 'running',
      mode: dryRun ? 'dry-run' : this.limit !== undefined || this.onlyIndex !== undefined ? 'partial' : 'full',
      plannedOptions: {
        order: this.config.coreLogic.order,
        targetSpeed: this.config.coreLogic.targetSpeed,
        videoTypeText: this.config.coreLogic.videoTypeText,
        healthCheckIntervalMs: this.config.coreLogic.healthCheckIntervalMs,
        stallTimeoutMs: this.config.coreLogic.stallTimeoutMs,
        pauseGraceMs: this.config.coreLogic.pauseGraceMs,
      },
      completed: [],
    };

    try {
      await ensureCourseWorkspace(this.page, this.config, this.logger);
      const snapshot = await readCourseSnapshot(this.page, this.config);
      if (!snapshot.hasTree || snapshot.leaves.length === 0) {
        throw new RetryableError('COURSE_TREE_NOT_FOUND', '课程知识树没有可读取的条目');
      }
      const stats = inventoryStats(snapshot, this.config);
      let queue = planQueue(snapshot, this.config, { onlyIndex: this.onlyIndex });
      if (this.limit !== undefined) queue = queue.slice(0, this.limit);
      if (this.onlyIndex !== undefined && queue.length === 0) {
        throw new FatalRunError(
          `知识树第 ${this.onlyIndex} 条不是当前待播的视频知识点，无法用 --only-index 单独测试。`,
          { code: 'ONLY_INDEX_NOT_PENDING_VIDEO' },
        );
      }
      summary.initial = {
        stats,
        activeTitle: snapshot.leaves.find((leaf) => leaf.active)?.title ?? null,
        activeIndex: snapshot.leaves.find((leaf) => leaf.active)?.index ?? null,
        pendingVideos: pendingBrief(pendingVideos(snapshot, this.config)),
        planned: pendingBrief(queue),
      };
      this.logger.info('run_planned', {
        runId: summary.runId,
        order: this.config.coreLogic.order,
        targetSpeed: this.config.coreLogic.targetSpeed,
        ...stats,
        plannedCount: queue.length,
      });
      for (const item of summary.initial.planned) {
        this.logger.info('queue_item', { index: item.index, title: item.title });
      }

      if (dryRun) {
        summary.status = 'dry_run';
        summary.finishedAt = new Date().toISOString();
        this.logger.info('dry_run_finished', { plannedCount: queue.length });
        return summary;
      }

      for (let position = 0; position < queue.length; position += 1) {
        if (this.stopRequested) throw new StopRequestedError();
        const target = queue[position];
        const liveSnapshot = await readCourseSnapshot(this.page, this.config);
        const liveLeaf = findLeaf(liveSnapshot, target);
        if (liveLeaf?.completed) {
          this.logger.info('skip_already_completed', { index: target.index, title: target.title });
          continue;
        }
        this.logger.info('video_queue_position', {
          position: position + 1,
          total: queue.length,
          index: target.index,
          title: target.title,
        });

        const firstAttemptAt = Date.now();
        const result = await this._completeVideoWithRetries(target);
        const entry = {
          index: target.index,
          title: target.title,
          attempts: result.attempts,
          durationSeconds: seconds(result.duration),
          startOffsetSeconds: seconds(result.startOffset),
          endOffsetSeconds: seconds(result.endOffset),
          playbackRate: result.playbackRate ?? this.config.coreLogic.targetSpeed,
          viaEndedEvent: result.viaEndedEvent ?? null,
          startedAt: new Date(firstAttemptAt).toISOString(),
          completedAt: new Date().toISOString(),
          wallSeconds: seconds((Date.now() - firstAttemptAt) / 1000),
        };
        summary.completed.push(entry);
        this.logger.info('video_completed', entry);
      }

      const finalSnapshot = await readCourseSnapshot(this.page, this.config);
      const finalStats = inventoryStats(finalSnapshot, this.config);
      const remaining = pendingVideos(finalSnapshot, this.config);
      summary.final = { stats: finalStats, remainingPendingVideos: pendingBrief(remaining) };
      summary.finishedAt = new Date().toISOString();
      summary.wallSeconds = seconds((Date.now() - startedAt) / 1000);

      const partial = this.limit !== undefined || this.onlyIndex !== undefined;
      if (partial) {
        summary.status = 'partial_completed';
        this.logger.info('partial_run_finished', {
          completedThisRun: summary.completed.length,
          remainingPendingVideos: remaining.length,
          ...finalStats,
        });
      } else if (remaining.length === 0) {
        summary.status = 'completed';
        this.logger.info('run_completed', {
          completedThisRun: summary.completed.length,
          wallSeconds: summary.wallSeconds,
          ...finalStats,
        });
      } else {
        throw new FatalRunError(
          `计划队列已执行完，但知识树中仍有 ${remaining.length} 个未完成视频，拒绝误报成功。`,
          { code: 'PENDING_VIDEOS_REMAIN', details: pendingBrief(remaining) },
        );
      }
      return summary;
    } catch (error) {
      let finalError = error;
      if (finalError instanceof ManualInterventionError) {
        summary.status = 'manual_intervention_required';
      } else if (finalError instanceof StopRequestedError) {
        summary.status = 'stopped';
      } else {
        summary.status = 'failed';
      }
      summary.finishedAt = new Date().toISOString();
      summary.wallSeconds = seconds((Date.now() - startedAt) / 1000);
      summary.error = {
        name: finalError.name,
        code: finalError.code ?? null,
        message: finalError.message,
        attempts: finalError.attempts ?? null,
        details: finalError.details ?? null,
      };
      this.logger.error('run_aborted', {
        status: summary.status,
        code: summary.error.code,
        attempts: summary.error.attempts,
        message: finalError.message,
      });
      finalError.runSummary = summary;
      throw finalError;
    } finally {
      this.logger.writeSummary(summary);
    }
  }

  async _completeVideoWithRetries(target) {
    try {
      const result = await retryAsync(
        async (attempt) => {
          this.logger.info('video_attempt_start', {
            index: target.index,
            title: target.title,
            attempt,
            maxAttempts: this.config.user.retries.maxPerVideo + 1,
          });
          try {
            return await this._completeVideoAttempt(target, attempt);
          } catch (error) {
            if (
              error instanceof ManualInterventionError ||
              error instanceof StopRequestedError ||
              (error instanceof AppError && !(error instanceof RetryableError))
            ) {
              throw error;
            }
            if (!(error instanceof RetryableError)) {
              error = new RetryableError('UNEXPECTED_ATTEMPT_ERROR', error.message || String(error), {
                cause: error,
              });
            }
            // 重试等待/刷新前先尽力用原生按钮暂停，避免旧播放实例在等待期间继续前进。
            await pausePlaybackBestEffort(this.page, this.config, this.logger);
            // 极少数情况下视频已播完并写入完成标记，但事件等待因导航被销毁。
            try {
              const snapshot = await readCourseSnapshot(this.page, this.config);
              if (isCompleted(snapshot, target)) {
                this.logger.warn('failure_but_completion_recorded', {
                  title: target.title,
                  code: error.code,
                  message: error.message,
                });
                return {
                  status: 'completed',
                  recoveredByDomCheck: true,
                  attempts: attempt,
                  duration: null,
                  startOffset: null,
                  endOffset: null,
                  viaEndedEvent: null,
                };
              }
            } catch {
              // 保留原始错误；后续有限重试会尝试刷新页面。
            }
            throw error;
          }
        },
        {
          retries: this.config.user.retries,
          shouldRetry: (error) => error instanceof RetryableError,
          onRetry: (error, attempt, delayMs) => {
            this.logger.warn('video_retry_scheduled', {
              index: target.index,
              title: target.title,
              failedAttempt: attempt,
              nextAttempt: attempt + 1,
              maxAttempts: this.config.user.retries.maxPerVideo + 1,
              delayMs,
              code: error.code ?? null,
              message: error.message,
            });
          },
        },
      );
      return { ...result, attempts: result.attempts ?? 1 };
    } catch (error) {
      if (
        error instanceof ManualInterventionError ||
        error instanceof StopRequestedError ||
        error instanceof FatalRunError
      ) {
        throw error;
      }
      const attempts = error.attempts ?? this.config.user.retries.maxPerVideo + 1;
      throw new FatalRunError(
        `视频“${target.title}”在 ${attempts} 次尝试后仍失败：${error.message}`,
        {
          code: 'RETRIES_EXHAUSTED',
          cause: error,
          details: { target, lastErrorCode: error.code ?? null },
        },
      );
    }
  }

  async _completeVideoAttempt(target, attempt) {
    if (this.stopRequested) throw new StopRequestedError();
    const { timeoutsMs } = this.config.user;
    const attemptStartedAt = Date.now();

    if (attempt > 1) {
      this.logger.info('reload_before_retry', { index: target.index, title: target.title, attempt });
      await this.page.reload({ waitUntil: 'domcontentloaded', timeout: timeoutsMs.pageLoadTimeoutMs });
      await ensureCourseWorkspace(this.page, this.config, this.logger);
    }

    let snapshot = await readCourseSnapshot(this.page, this.config);
    let liveLeaf = findLeaf(snapshot, target);
    if (!liveLeaf) {
      if (!snapshot.hasTree) throw new RetryableError('COURSE_TREE_NOT_FOUND', '重新读取时没有找到课程知识树');
      throw new RetryableError('TARGET_LEAF_NOT_FOUND', `知识树中找不到目标知识点 #${target.index} ${target.title}`);
    }
    if (liveLeaf.completed) {
      this.logger.info('target_already_completed_before_attempt', {
        index: target.index,
        title: target.title,
        attempt,
      });
      return {
        status: 'completed',
        alreadyCompleted: true,
        duration: null,
        startOffset: null,
        endOffset: null,
        viaEndedEvent: null,
      };
    }
    if (liveLeaf.tag !== this.config.coreLogic.videoTypeText) {
      throw new FatalRunError(`目标知识点 #${target.index} 的类型已不是视频：${liveLeaf.tag}`);
    }

    const stateBefore = await readVideoState(this.page, this.config);
    const alreadyCurrent =
      liveLeaf.active &&
      stateBefore.unitTitle === target.title &&
      stateBefore.activeTitle === target.title;
    if (!alreadyCurrent) {
      this.logger.info('open_leaf', { index: liveLeaf.index, title: liveLeaf.title });
      const item = this.page.locator(this.config.user.selectors.leafItem).nth(liveLeaf.index - 1);
      await item.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
      await item.locator(this.config.user.selectors.leafTitle).click({
        timeout: Math.min(10000, timeoutsMs.pageLoadTimeoutMs),
      });
    } else {
      this.logger.info('resume_active_leaf', { index: liveLeaf.index, title: liveLeaf.title });
    }

    const loaded = await waitForVideoLoaded(this.page, this.config, target, timeoutsMs.videoLoadTimeoutMs);
    this.logger.info('video_loaded', {
      title: target.title,
      currentTime: seconds(loaded.currentTime),
      duration: seconds(loaded.duration),
      autoPlaying: loaded.paused === false,
      ended: loaded.ended,
    });

    if (loaded.ended) {
      await this._waitForCompletion(target);
      return {
        status: 'completed',
        duration: loaded.duration,
        startOffset: loaded.currentTime,
        endOffset: loaded.currentTime,
        playbackRate: loaded.playbackRate,
        viaEndedEvent: 'already-ended-on-load',
        wallMs: Date.now() - attemptStartedAt,
      };
    }

    await ensurePlaybackSpeed(this.page, this.config, this.logger);
    let play = await ensurePlaying(this.page, this.config, this.logger);
    if (play.alreadyEnded) {
      this.logger.info('video_ended_before_monitor', { title: target.title });
      await this._waitForCompletion(target);
      return {
        status: 'completed',
        duration: play.state.duration,
        startOffset: loaded.currentTime,
        endOffset: play.state.currentTime,
        playbackRate: play.state.playbackRate,
        viaEndedEvent: 'already-ended-before-monitor',
        wallMs: Date.now() - attemptStartedAt,
      };
    }

    let current = play.state;
    if (
      Math.abs((current.playbackRate ?? 0) - this.config.coreLogic.targetSpeed) > 0.01 &&
      this.config.coreLogic.requireTargetSpeed
    ) {
      this.logger.warn('speed_mismatch_after_start', {
        expected: this.config.coreLogic.targetSpeed,
        actual: current.playbackRate,
      });
      await ensurePlaybackSpeed(this.page, this.config, this.logger);
      current = await readVideoState(this.page, this.config);
      if (current.paused && !current.ended) {
        const resumed = await ensurePlaying(this.page, this.config, this.logger);
        current = resumed.state;
      }
      if (Math.abs((current.playbackRate ?? 0) - this.config.coreLogic.targetSpeed) > 0.01) {
        throw new RetryableError(
          'PLAYBACK_SPEED_MISMATCH',
          `播放开始后实际倍速 ${current.playbackRate} 与配置 ${this.config.coreLogic.targetSpeed} 不一致`,
          { details: current },
        );
      }
    }

    this.logger.info('video_playing', {
      title: target.title,
      currentTime: seconds(current.currentTime),
      duration: seconds(current.duration),
      playbackRate: current.playbackRate,
    });

    const endedSignal = armEndedEvent(this.page, this.config);
    const end = await monitorPlayback({
      page: this.page,
      config: this.config,
      logger: this.logger,
      target,
      endedSignal,
      startState: current,
      stopCheck: () => this.stopRequested,
    });
    this.logger.info('video_ended', {
      title: target.title,
      signal: end.signal,
      currentTime: seconds(end.currentTime, 2),
      duration: seconds(end.duration, 2),
      playbackRate: end.playbackRate,
    });
    await this._waitForCompletion(target);
    return {
      status: 'completed',
      duration: end.duration ?? loaded.duration,
      startOffset: loaded.currentTime,
      endOffset: end.currentTime,
      playbackRate: end.playbackRate,
      viaEndedEvent: end.signal,
      wallMs: Date.now() - attemptStartedAt,
    };
  }

  async _waitForCompletion(target) {
    const deadline = Date.now() + this.config.user.timeoutsMs.completionStatusTimeoutMs;
    let last = null;
    while (Date.now() < deadline) {
      const manual = await inspectManualIntervention(this.page, this.config).catch(() => ({ manual: false }));
      if (manual.manual) throw manualInterventionError(manual);
      last = await readCourseSnapshot(this.page, this.config);
      if (isCompleted(last, target)) {
        this.logger.info('completion_marked', { index: target.index, title: target.title });
        return last;
      }
      await sleep(this.config.user.timeoutsMs.completionPollIntervalMs);
    }
    const currentLeaf = last ? findLeaf(last, target) : null;
    throw new RetryableError(
      'COMPLETION_NOT_CONFIRMED',
      `视频自然结束后 ${this.config.user.timeoutsMs.completionStatusTimeoutMs}ms 内，目录未出现完成标记：${target.title}`,
      { details: { target, currentLeaf, activeTitle: last?.activeTitle, url: last?.url } },
    );
  }
}
