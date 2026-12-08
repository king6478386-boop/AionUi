/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Local self-build updater for this no-login fork.
 *
 * The app is built from a local checkout of the fork (branch `no-login`). "Check"
 * fetches upstream iOfficeAI/AionUi and reports how many commits are not merged
 * yet; "Run" launches `auto-update/update-aionui.sh` detached, which merges,
 * rebuilds, replaces /Applications/AionUi.app and relaunches it.
 *
 * Paths can be overridden with AIONUI_LOCAL_REPO / AIONUI_LOCAL_UPDATE_SCRIPT.
 */

import { execFile, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { app } from 'electron';
import { ipcBridge } from '@/common';
import type { ILocalUpdateRunResult, ILocalUpdateStatus } from '@/common/adapter/ipcBridge';

const execFileAsync = promisify(execFile);

const REPO_DIR = process.env.AIONUI_LOCAL_REPO || '/Volumes/SSD/workspace/my_aionui/AionUi';
const UPDATE_DIR = path.join(path.dirname(REPO_DIR), 'auto-update');
const UPDATE_SCRIPT = process.env.AIONUI_LOCAL_UPDATE_SCRIPT || path.join(UPDATE_DIR, 'update-aionui.sh');
const LOG_DIR = path.join(UPDATE_DIR, 'logs');
const LOCK_DIR = '/tmp/aionui-autoupdate.lock';
const LOCAL_BRANCH = 'no-login';
const UPSTREAM_REF = 'upstream/main';

// GUI apps on macOS get a minimal PATH; git lives in /usr/bin, bun/gh in Homebrew.
const CHILD_ENV: NodeJS.ProcessEnv = {
  HOME: process.env.HOME,
  USER: process.env.USER,
  LANG: process.env.LANG || 'en_US.UTF-8',
  PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',
};

async function git(args: string[], timeout = 15_000): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-C', REPO_DIR, ...args], { env: CHILD_ENV, timeout });
  return stdout.trim();
}

function isUpdating(): boolean {
  return fs.existsSync(LOCK_DIR);
}

/** Last meaningful line of the newest update log, e.g. "updated to 2.2.3" or "FAIL: ...". */
function readLastLogLine(): string | undefined {
  try {
    const files = fs
      .readdirSync(LOG_DIR)
      .filter((name) => name.endsWith('.log'))
      .toSorted();
    const latest = files.at(-1);
    if (!latest) return undefined;
    const lines = fs
      .readFileSync(path.join(LOG_DIR, latest), 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('====='));
    return lines.at(-1)?.slice(0, 300);
  } catch {
    return undefined;
  }
}

async function checkForUpdates(): Promise<ILocalUpdateStatus> {
  const base: ILocalUpdateStatus = {
    currentVersion: app.getVersion(),
    hasUpdate: false,
    newCommits: 0,
    commits: [],
    updating: isUpdating(),
    lastLogLine: readLastLogLine(),
  };

  if (!fs.existsSync(path.join(REPO_DIR, '.git'))) {
    return { ...base, error: `repo not found: ${REPO_DIR}` };
  }

  try {
    base.currentCommit = await git(['rev-parse', '--short', LOCAL_BRANCH]);
    await git(['fetch', '-q', 'upstream', 'main'], 60_000);
    const count = Number(await git(['rev-list', '--count', `${LOCAL_BRANCH}..${UPSTREAM_REF}`])) || 0;
    const log = count > 0 ? await git(['log', '--format=%h %s', '-n', '10', `${LOCAL_BRANCH}..${UPSTREAM_REF}`]) : '';
    let upstreamVersion: string | undefined;
    try {
      upstreamVersion = (JSON.parse(await git(['show', `${UPSTREAM_REF}:package.json`])) as { version?: string })
        .version;
    } catch {
      upstreamVersion = undefined;
    }
    return {
      ...base,
      hasUpdate: count > 0,
      newCommits: count,
      commits: log ? log.split('\n') : [],
      upstreamVersion,
      checkedAt: Date.now(),
    };
  } catch (error) {
    return { ...base, error: error instanceof Error ? error.message : String(error) };
  }
}

function startUpdate(): ILocalUpdateRunResult {
  if (isUpdating()) return { started: false, reason: 'already-running' };
  if (!fs.existsSync(UPDATE_SCRIPT)) return { started: false, reason: `script not found: ${UPDATE_SCRIPT}` };

  // Detached + own process group: the script quits and replaces this app, so it
  // must outlive us. Output goes to the script's own dated log file.
  const child = spawn('/bin/zsh', [UPDATE_SCRIPT], {
    detached: true,
    stdio: 'ignore',
    env: CHILD_ENV,
    cwd: path.dirname(UPDATE_SCRIPT),
  });
  child.unref();
  return { started: true };
}

export function initLocalUpdateBridge(): void {
  ipcBridge.localUpdate.check.provider(() => checkForUpdates());
  ipcBridge.localUpdate.run.provider(async () => startUpdate());
  ipcBridge.localUpdate.openLogs.provider(async () => {
    const { shell } = await import('electron');
    fs.mkdirSync(LOG_DIR, { recursive: true });
    await shell.openPath(LOG_DIR);
  });
}
