import { chromium } from 'playwright-core';
import {
  BrowserConnectionError,
  ManualInterventionError,
  RetryableError,
} from './errors.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function inspectManualIntervention(page, config) {
  const { urlIncludes, textMarkers } = config.user.manualIntervention;
  return page.evaluate(
    ({ urls, markers }) => {
      const url = location.href;
      const text = document.body?.innerText?.slice(0, 30000) ?? '';
      const urlHit = urls.find((item) => url.includes(item));
      const textHit = markers.find((item) => text.includes(item));
      return {
        manual: Boolean(urlHit || textHit),
        urlHit: urlHit ?? null,
        textHit: textHit ?? null,
        url,
        title: document.title,
        visibility: document.visibilityState,
      };
    },
    { urls: urlIncludes, markers: textMarkers },
  );
}

export function manualInterventionError(info) {
  const reasons = [];
  if (info.urlHit) reasons.push(`页面 URL 命中 "${info.urlHit}"`);
  if (info.textHit) reasons.push(`页面文字命中 "${info.textHit}"`);
  return new ManualInterventionError(
    `检测到需要人工处理的页面状态（${reasons.join('；') || '登录/验证'}）。` +
      '请在同一浏览器窗口完成登录或验证，然后重新运行；脚本不会尝试绕过。',
    { details: info },
  );
}

export async function connectToBrowser(config) {
  const endpoint = config.user.browser.cdpEndpoint;
  let browser;
  try {
    browser = await chromium.connectOverCDP(endpoint, {
      timeout: Math.min(config.user.timeoutsMs.pageLoadTimeoutMs, 30000),
    });
  } catch (error) {
    throw new BrowserConnectionError(
      `无法连接浏览器调试端点 ${endpoint}。请先运行 npm run browser 并完成登录。原始错误：${error.message}`,
      { cause: error },
    );
  }
  const context = browser.contexts()[0];
  if (!context) {
    throw new BrowserConnectionError('浏览器调试端点已连接，但没有可用的默认浏览器上下文。');
  }
  const expectedHost = new URL(config.user.courseUrl).hostname;
  let page;
  for (const candidate of context.pages()) {
    try {
      if (new URL(candidate.url()).hostname === expectedHost) {
        page = candidate;
        break;
      }
    } catch {
      // 扩展页或 about:blank 不是课程页面，继续寻找。
    }
  }
  if (!page) page = await context.newPage();
  return { browser, context, page };
}

async function hasAny(page, selector) {
  try {
    return (await page.locator(selector).count()) > 0;
  } catch {
    return false;
  }
}

async function waitForLoadedPage(page, config, deadline) {
  try {
    await page.waitForLoadState('domcontentloaded', { timeout: Math.max(1000, deadline - Date.now()) });
  } catch {
    // 如果已有可用 DOM，后续的可读状态判断仍可继续；超时会在这里或外层抛出。
  }
}

/**
 * 保证 page 位于新版学习空间并出现知识树。
 * 支持三种入口：已在学习空间；直接打开视频页；旧版 studentLog“未完成”入口页。
 */
export async function ensureCourseWorkspace(page, config, logger) {
  const { selectors, timeoutsMs } = config.user;
  const deadline = Date.now() + timeoutsMs.pageLoadTimeoutMs;

  const manualBefore = await inspectManualIntervention(page, config).catch(() => ({ manual: false }));
  if (manualBefore.manual) throw manualInterventionError(manualBefore);

  if (!(await hasAny(page, selectors.courseTree))) {
    // 只有当页面还不是新版知识树时才导航；避免把已经打开在当前视频的页面重定向回入口。
    logger.info('navigate_course_url', { url: config.user.courseUrl });
    try {
      await page.goto(config.user.courseUrl, {
        waitUntil: 'domcontentloaded',
        timeout: timeoutsMs.pageLoadTimeoutMs,
      });
    } catch (error) {
      throw new RetryableError('PAGE_LOAD_TIMEOUT', `打开课程入口失败：${error.message}`, { cause: error });
    }
  }
  await waitForLoadedPage(page, config, deadline);

  let clickedLegacy = false;
  let last = null;
  while (Date.now() < deadline) {
    const manual = await inspectManualIntervention(page, config).catch(() => ({ manual: false }));
    if (manual.manual) throw manualInterventionError(manual);

    if (await hasAny(page, selectors.courseTree)) {
      const count = await page.locator(selectors.leafItem).count();
      if (count > 0) {
        logger.info('workspace_ready', { leafCount: count, url: page.url() });
        return page;
      }
    }

    if (!clickedLegacy && (await hasAny(page, selectors.legacyUnfinishedItem))) {
      const rows = page.locator(selectors.legacyUnfinishedItem);
      const count = await rows.count();
      for (let index = 0; index < count; index += 1) {
        const row = rows.nth(index);
        const type = (await row.locator(selectors.legacyType).innerText().catch(() => '')).trim();
        if (type === config.coreLogic.videoTypeText) {
          logger.info('enter_legacy_video_entry', { row: index + 1 });
          try {
            await row.locator(selectors.legacyGoButton).click({ timeout: 8000 });
            clickedLegacy = true;
          } catch (error) {
            throw new RetryableError('LEGACY_ENTRY_CLICK_FAILED', `从旧版未完成列表进入视频页失败：${error.message}`, {
              cause: error,
            });
          }
          break;
        }
      }
    }
    last = await inspectManualIntervention(page, config).catch(() => null);
    await sleep(timeoutsMs.loadPollIntervalMs);
  }

  throw new RetryableError(
    'COURSE_TREE_NOT_FOUND',
    `在 ${timeoutsMs.pageLoadTimeoutMs}ms 内没有找到课程知识树（${selectors.courseTree}）。` +
      '请确认已登录、入口 URL 属于当前课程且页面结构选择器正确。',
    { details: last },
  );
}
