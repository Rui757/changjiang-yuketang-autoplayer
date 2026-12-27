export function computeRetryDelay(attempt, retries) {
  const raw = retries.baseDelayMs * Math.pow(retries.backoffFactor, Math.max(0, attempt - 1));
  return Math.max(0, Math.min(retries.maxDelayMs, Math.round(raw)));
}

/**
 * maxRetries 表示失败后最多再试几次，不含首次尝试。
 * 是否应该重试由 shouldRetry 决定；人工介入等错误不会进入重试。
 */
export async function retryAsync(task, options) {
  const {
    retries,
    shouldRetry = () => true,
    onRetry = () => {},
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = options;

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await task(attempt);
    } catch (error) {
      if (attempt > retries.maxPerVideo || !shouldRetry(error)) {
        error.attempts = attempt;
        throw error;
      }
      const delayMs = computeRetryDelay(attempt, retries);
      await onRetry(error, attempt, delayMs);
      await sleep(delayMs);
    }
  }
}
