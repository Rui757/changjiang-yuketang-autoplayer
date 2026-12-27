#!/usr/bin/env node
import process from 'node:process';
import { AutoPlayer } from './auto-player.js';
import {
  connectToBrowser,
  ensureCourseWorkspace,
  inspectManualIntervention,
} from './browser.js';
import { launchBrowser } from './browser-launch.js';
import {
  loadConfig,
  PACKAGE_ROOT,
  summarizeConfig,
} from './config.js';
import {
  AppError,
  BrowserConnectionError,
  ConfigError,
  FatalRunError,
  ManualInterventionError,
  StopRequestedError,
} from './errors.js';
import { createLogger } from './logger.js';
import { readCourseSnapshot, planQueue, inventoryStats, pendingBrief } from './course-tree.js';

const HELP = `
长江雨课堂视频自动连续播放工具

用法（在本项目目录执行）：
  npm run check   [-- --config config.local.json]              仅校验配置，不连接浏览器
  npm run browser [-- --config config.local.json]              启动使用独立 profile 的 Edge 调试窗口
  npm run inspect [-- --config config.local.json] [--only-index N]  只读检查课程目录与播放队列
  npm run run     [-- --config config.local.json]              正式连续播放全部待播视频
  npm test                                                     运行离线测试

run / inspect 的可选参数：
  --config <文件>     覆盖配置，只需写要修改的字段
  --dry-run           与 inspect 相同，不播放
  --limit <N>         只处理计划队列前 N 个视频，用于小范围试运行
  --only-index <N>    只处理知识树中第 N 个条目（必须是一个待播视频），用于单项实测

退出码：0 成功；1 运行失败；2 配置错误；3 需要人工登录/验证；4 浏览器连接失败；130 用户停止。
`.trim();

function parseArgs(argv) {
  const options = { command: argv[0] && !argv[0].startsWith('-') ? argv[0] : 'help' };
  const rest = options.command === 'help' ? argv.slice(1) : argv.slice(1);
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (token === '--config') options.config = rest[++index];
    else if (token === '--dry-run') options.dryRun = true;
    else if (token === '--limit') options.limit = Number.parseInt(rest[++index], 10);
    else if (token === '--only-index') options.onlyIndex = Number.parseInt(rest[++index], 10);
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new ConfigError(`未知命令行参数：${token}\n\n${HELP}`);
  }
  if (options.limit !== undefined && (!Number.isInteger(options.limit) || options.limit < 1)) {
    throw new ConfigError('--limit 必须是大于 0 的整数');
  }
  if (options.onlyIndex !== undefined && (!Number.isInteger(options.onlyIndex) || options.onlyIndex < 1)) {
    throw new ConfigError('--only-index 必须是大于 0 的整数');
  }
  return options;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help || options.command === 'help') {
    console.log(HELP);
    return 0;
  }
  if (!['check', 'browser', 'inspect', 'run'].includes(options.command)) {
    throw new ConfigError(`未知命令：${options.command}\n\n${HELP}`);
  }

  const { config, files } = loadConfig(options.config);
  if (options.command === 'check') {
    console.log('配置校验通过。');
    console.log(JSON.stringify({ files, effectiveConfig: summarizeConfig(config) }, null, 2));
    return 0;
  }

  const logger = createLogger();
  logger.info('cli_started', {
    command: options.command,
    configFiles: files,
    cwd: process.cwd(),
    projectRoot: PACKAGE_ROOT,
  });

  if (options.command === 'browser') {
    const result = await launchBrowser(config, logger);
    console.log(
      result.alreadyRunning
        ? '浏览器调试端点已经运行，无须重复启动。'
        : '已启动独立浏览器窗口。首次使用时，请在该窗口手动登录并打开课程；不要把密码或验证码发给任何人。',
    );
    return 0;
  }

  const { page } = await connectToBrowser(config);
  logger.info('browser_connected', { cdpEndpoint: config.user.browser.cdpEndpoint, pageUrl: page.url() });
  const player = new AutoPlayer({
    page,
    config,
    logger,
    onlyIndex: options.onlyIndex,
    limit: options.limit,
  });
  const stop = (signal) => {
    logger.warn('stop_requested', { signal, note: '将在下一次健康检查时尽力暂停并保存日志' });
    player.requestStop();
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));

  const dryRun = options.command === 'inspect' || options.dryRun === true;
  if (options.command === 'inspect') {
    await ensureCourseWorkspace(page, config, logger);
    const manual = await inspectManualIntervention(page, config);
    if (manual.manual) throw new ManualInterventionError('当前页面需要人工登录或验证，请先在浏览器中处理。');
    const snapshot = await readCourseSnapshot(page, config);
    const stats = inventoryStats(snapshot, config);
    const queue = planQueue(snapshot, config, { onlyIndex: options.onlyIndex }).slice(
      0,
      options.limit ?? Number.POSITIVE_INFINITY,
    );
    const report = {
      url: snapshot.url,
      stats,
      activeTitle: snapshot.leaves.find((leaf) => leaf.active)?.title ?? null,
      plannedCount: queue.length,
      planned: pendingBrief(queue),
    };
    logger.info('inspect_result', report);
    console.log(JSON.stringify(report, null, 2));
    logger.writeSummary({ runId: logger.runId, status: 'inspect', ...report });
    return 0;
  }

  const summary = await player.run({ dryRun });
  if (summary.status === 'completed') {
    console.log(
      `运行完成：本次完成 ${summary.completed.length} 个视频；知识树待播视频剩余 0。日志：${logger.jsonlPath}`,
    );
  } else if (summary.status === 'partial_completed') {
    console.log(
      `小范围试运行完成：本次完成 ${summary.completed.length} 个视频；仍有 ${summary.final?.remainingPendingVideos?.length ?? '未知'} 个待播视频。日志：${logger.jsonlPath}`,
    );
  } else if (summary.status === 'dry_run') {
    console.log(`演练完成：计划处理 ${summary.initial?.planned?.length ?? 0} 个视频，未开始播放。`);
  }
  return 0;
}

let exitCode = 0;
try {
  exitCode = await main();
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(error.message);
    exitCode = 2;
  } else if (error instanceof BrowserConnectionError) {
    console.error(error.message);
    exitCode = 4;
  } else if (error instanceof ManualInterventionError) {
    console.error(`需要人工处理：${error.message}`);
    exitCode = 3;
  } else if (error instanceof StopRequestedError) {
    console.error('已按要求停止运行；若当时正在播放，脚本已尝试通过原生按钮暂停。');
    exitCode = 130;
  } else if (error instanceof FatalRunError || error instanceof AppError) {
    console.error(`运行失败（${error.code ?? error.name}）：${error.message}`);
    exitCode = 1;
  } else {
    console.error(`未预期的运行失败：${error?.stack || error}`);
    exitCode = 1;
  }
}
// attach-only 模式不关闭用户浏览器；等待 stdout/stderr 管道刷新后退出。
await sleep(400);
process.exit(exitCode);
