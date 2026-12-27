import fs from 'node:fs';
import path from 'node:path';
import { PACKAGE_ROOT } from './config.js';

function pad(value) {
  return String(value).padStart(2, '0');
}

function makeRunId(date) {
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

function consoleSafe(value) {
  return JSON.stringify(value)
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 1800);
}

export function createLogger({ logDir = path.join(PACKAGE_ROOT, 'logs'), runId } = {}) {
  fs.mkdirSync(logDir, { recursive: true });
  const createdAt = new Date();
  const id = runId ?? makeRunId(createdAt);
  const jsonlPath = path.join(logDir, `run-${id}.jsonl`);
  const textPath = path.join(logDir, `run-${id}.log`);
  const summaryPath = path.join(logDir, `run-${id}.summary.json`);

  function write(level, event, data = {}) {
    const record = { ts: new Date().toISOString(), level, event, ...data };
    fs.appendFileSync(jsonlPath, `${JSON.stringify(record)}\n`, 'utf8');
    const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    const nestedMessage = typeof data.message === 'string' ? ` ${data.message}` : '';
    const isVerbose = level === 'debug';
    const shortData = { ...data };
    delete shortData.message;
    let extra = '';
    if (!isVerbose && Object.keys(shortData).length > 0) {
      extra = ` ${consoleSafe(shortData)}`;
    }
    const line = `[${time}] ${level.toUpperCase().padEnd(5)} ${event}${nestedMessage}${extra}`;
    fs.appendFileSync(textPath, `${line}\n`, 'utf8');
    if (level === 'error') console.error(line);
    else if (!isVerbose) console.log(line);
  }

  return {
    runId: id,
    createdAt: createdAt.toISOString(),
    logDir,
    jsonlPath,
    textPath,
    summaryPath,
    info: (event, data) => write('info', event, data),
    warn: (event, data) => write('warn', event, data),
    error: (event, data) => write('error', event, data),
    debug: (event, data) => write('debug', event, data),
    writeSummary(summary) {
      fs.writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
    },
  };
}
