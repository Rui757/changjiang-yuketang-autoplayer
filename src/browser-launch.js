import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { BrowserConnectionError } from './errors.js';
import { resolveProfileDir } from './config.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function endpointAlive(cdpEndpoint, timeoutMs = 900) {
  try {
    const response = await fetch(`${cdpEndpoint.replace(/\/$/, '')}/json/version`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * 启动一个使用独立 profile 的 Edge，并开放本机回环调试端口。
 * 不读取默认个人 Profile，也不会把 Cookie 写入项目配置。
 */
export async function launchBrowser(config, logger) {
  const endpoint = config.user.browser.cdpEndpoint;
  if (await endpointAlive(endpoint)) {
    logger.info('browser_already_running', { cdpEndpoint: endpoint });
    return { alreadyRunning: true };
  }
  const executablePath = config.user.browser.executablePath;
  if (!fs.existsSync(executablePath)) {
    throw new BrowserConnectionError(`找不到浏览器可执行文件：${executablePath}；请修改 user.browser.executablePath。`);
  }
  const profileDir = resolveProfileDir(config);
  fs.mkdirSync(profileDir, { recursive: true });
  let port;
  try {
    const url = new URL(endpoint);
    port = url.port || (url.protocol === 'https:' ? '443' : '80');
  } catch {
    throw new BrowserConnectionError(`无法从 user.browser.cdpEndpoint 解析端口：${endpoint}`);
  }
  const args = [
    `--user-data-dir=${profileDir}`,
    `--remote-debugging-port=${port}`,
    '--remote-debugging-address=127.0.0.1',
    '--remote-allow-origins=*',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--disable-extensions',
    '--disable-session-crashed-bubble',
    '--hide-crash-restore-bubble',
    config.user.courseUrl,
  ];
  logger.info('launching_browser', { executablePath, profileDir, port });
  const child = spawn(executablePath, args, { detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();
  const deadline = Date.now() + Math.min(config.user.timeoutsMs.pageLoadTimeoutMs, 30000);
  while (Date.now() < deadline) {
    if (await endpointAlive(endpoint)) {
      logger.info('browser_launched', { pid: child.pid, cdpEndpoint: endpoint, profileDir });
      return { alreadyRunning: false, pid: child.pid };
    }
    await sleep(500);
  }
  throw new BrowserConnectionError(
    `浏览器进程已启动（PID ${child.pid ?? '未知'}），但调试端点 ${endpoint} 未就绪。可稍后重试 npm run browser。`,
  );
}
