/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Message, Modal, Space, Spin, Tag } from '@arco-design/web-react';
import { ipcBridge } from '@/common';
import type { ILocalUpdateStatus } from '@/common/adapter/ipcBridge';

type LocalUpdateModalProps = {
  visible: boolean;
  onClose: () => void;
};

const POLL_INTERVAL_MS = 10_000;

/** Check upstream for new commits and trigger a local rebuild (no-login fork). */
const LocalUpdateModal: React.FC<LocalUpdateModalProps> = ({ visible, onClose }) => {
  const { t } = useTranslation();
  const [status, setStatus] = useState<ILocalUpdateStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [starting, setStarting] = useState(false);

  const check = useCallback(async () => {
    setChecking(true);
    try {
      const result = await ipcBridge.localUpdate.check.invoke();
      setStatus(result);
      if (result.error) {
        Message.error(t('settings.localUpdate.checkFailed', { reason: result.error }));
      }
    } catch (error) {
      Message.error(t('settings.localUpdate.checkFailed', { reason: String(error) }));
    } finally {
      setChecking(false);
    }
  }, [t]);

  // Check automatically every time the dialog opens.
  useEffect(() => {
    if (visible) void check();
  }, [visible, check]);

  // While an update runs, refresh the status so the latest log line shows up.
  useEffect(() => {
    if (!visible || !status?.updating) return undefined;
    const timer = window.setInterval(() => {
      void ipcBridge.localUpdate.check.invoke().then(setStatus);
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [visible, status?.updating]);

  const runUpdate = async () => {
    setStarting(true);
    try {
      const result = await ipcBridge.localUpdate.run.invoke();
      if (result.started) {
        Message.success(t('settings.localUpdate.started'));
        setStatus((prev) => (prev ? { ...prev, updating: true } : prev));
      } else if (result.reason === 'already-running') {
        Message.info(t('settings.localUpdate.alreadyRunning'));
      } else {
        Message.error(t('settings.localUpdate.startFailed', { reason: result.reason ?? '' }));
      }
    } finally {
      setStarting(false);
    }
  };

  const updating = Boolean(status?.updating);

  return (
    <Modal
      title={t('settings.localUpdate.title')}
      visible={visible}
      onCancel={onClose}
      unmountOnExit
      footer={
        <Space>
          <Button onClick={() => void ipcBridge.localUpdate.openLogs.invoke()}>
            {t('settings.localUpdate.openLogs')}
          </Button>
          <Button loading={checking} disabled={updating} onClick={() => void check()}>
            {checking ? t('settings.localUpdate.checking') : t('settings.localUpdate.check')}
          </Button>
          <Button type='primary' loading={starting} disabled={!status?.hasUpdate || updating} onClick={runUpdate}>
            {t('settings.localUpdate.updateNow')}
          </Button>
        </Space>
      }
    >
      <div className='flex flex-col gap-12px text-14px text-t-primary'>
        <div className='flex items-center gap-8px'>
          <span className='text-t-secondary'>{t('settings.localUpdate.currentVersion')}</span>
          <span>v{status?.currentVersion ?? '-'}</span>
          {status?.currentCommit && <Tag size='small'>{status.currentCommit}</Tag>}
        </div>
        {status?.upstreamVersion && (
          <div className='flex items-center gap-8px'>
            <span className='text-t-secondary'>{t('settings.localUpdate.upstreamVersion')}</span>
            <span>v{status.upstreamVersion}</span>
          </div>
        )}

        {checking && !status ? (
          <Spin />
        ) : status && !status.error ? (
          status.hasUpdate ? (
            <div className='flex flex-col gap-6px'>
              <Tag color='orange' className='self-start'>
                {t('settings.localUpdate.hasUpdate', { count: status.newCommits })}
              </Tag>
              <ul className='m-0 ps-18px text-13px text-t-secondary max-h-200px overflow-auto'>
                {status.commits.map((line) => (
                  <li key={line} className='truncate'>
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <Tag color='green' className='self-start'>
              {t('settings.localUpdate.upToDate')}
            </Tag>
          )
        ) : null}

        {updating && (
          <div className='flex items-start gap-8px text-13px text-t-secondary'>
            <Spin size={14} />
            <span>{t('settings.localUpdate.updating')}</span>
          </div>
        )}

        {status?.lastLogLine && (
          <div className='text-12px text-t-secondary break-all'>
            {t('settings.localUpdate.lastResult')}: {status.lastLogLine}
          </div>
        )}
      </div>
    </Modal>
  );
};

export default LocalUpdateModal;
