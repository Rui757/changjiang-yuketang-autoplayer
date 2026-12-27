import test from 'node:test';
import assert from 'node:assert/strict';
import { computeRetryDelay, retryAsync } from '../src/retry.js';
import { parseSpeedLabel } from '../src/video-player.js';

const retries = { maxPerVideo: 3, baseDelayMs: 100, backoffFactor: 1.5, maxDelayMs: 250 };

test('重试间隔按倍数递增并受 maxDelayMs 封顶', () => {
  assert.equal(computeRetryDelay(1, retries), 100);
  assert.equal(computeRetryDelay(2, retries), 150);
  assert.equal(computeRetryDelay(3, retries), 225);
  assert.equal(computeRetryDelay(4, retries), 250);
});

test('失败后有限重试，成功后返回真实结果', async () => {
  let calls = 0;
  const delays = [];
  const result = await retryAsync(
    async (attempt) => {
      calls += 1;
      if (attempt < 3) throw new Error('临时失败');
      return 'ok';
    },
    {
      retries,
      sleep: async (ms) => delays.push(ms),
      onRetry: async (_error, attempt) => {
        assert.ok(attempt >= 1);
      },
    },
  );
  assert.equal(result, 'ok');
  assert.equal(calls, 3);
  assert.deepEqual(delays, [100, 150]);
});

test('重试耗尽后停止，不会无限循环', async () => {
  let calls = 0;
  const delays = [];
  await assert.rejects(
    retryAsync(
      async () => {
        calls += 1;
        throw new Error('持续失败');
      },
      { retries, sleep: async (ms) => delays.push(ms) },
    ),
    (error) => error.message === '持续失败' && error.attempts === 4,
  );
  assert.equal(calls, 4);
  assert.deepEqual(delays, [100, 150, 225]);
});

test('不可重试错误立即抛出，不消耗重试次数', async () => {
  let calls = 0;
  await assert.rejects(
    retryAsync(
      async () => {
        calls += 1;
        throw new Error('需要人工处理');
      },
      {
        retries,
        shouldRetry: () => false,
        sleep: async () => assert.fail('不应等待'),
      },
    ),
    (error) => error.attempts === 1,
  );
  assert.equal(calls, 1);
});

test('播放器倍速文字解析', () => {
  assert.equal(parseSpeedLabel('1.00X'), 1);
  assert.equal(parseSpeedLabel('2.00X'), 2);
  assert.equal(parseSpeedLabel('1.25X'), 1.25);
  assert.equal(parseSpeedLabel('未知'), null);
});
