export class AppError extends Error {
  constructor(message, { code = 'APP_ERROR', cause, details } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = this.constructor.name;
    this.code = code;
    this.details = details;
  }
}

export class ConfigError extends AppError {
  constructor(message, options = {}) {
    super(message, { code: 'CONFIG_ERROR', ...options });
  }
}

export class BrowserConnectionError extends AppError {
  constructor(message, options = {}) {
    super(message, { code: 'BROWSER_CONNECTION_ERROR', ...options });
  }
}

/** 登录失效、验证码等必须由用户处理的状态。 */
export class ManualInterventionError extends AppError {
  constructor(message, options = {}) {
    super(message, { code: 'MANUAL_INTERVENTION', ...options });
  }
}

/** 可在同一知识点上重试的错误，例如加载超时、卡顿、意外暂停。 */
export class RetryableError extends AppError {
  constructor(code, message, { cause, details } = {}) {
    super(message, { code, cause, details });
  }
}

/** 重试耗尽或不可恢复的错误，必须停止，不能无限循环。 */
export class FatalRunError extends AppError {
  constructor(message, { code = 'RUN_FAILED', cause, details } = {}) {
    super(message, { code, cause, details });
  }
}

export class StopRequestedError extends AppError {
  constructor(message = '收到停止请求') {
    super(message, { code: 'STOP_REQUESTED' });
  }
}
