/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { Input, Modal } from '@arco-design/web-react';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

const MAX_GROUP_NAME_LENGTH = 64;

type GroupNameModalProps = {
  visible: boolean;
  title: string;
  okText: string;
  initialName?: string;
  onOk: (name: string) => void;
  onCancel: () => void;
};

/** Small modal asking for a project group name (create / rename). */
const GroupNameModal: React.FC<GroupNameModalProps> = ({
  visible,
  title,
  okText,
  initialName = '',
  onOk,
  onCancel,
}) => {
  const { t } = useTranslation();
  const [name, setName] = useState(initialName);

  useEffect(() => {
    if (visible) setName(initialName);
  }, [visible, initialName]);

  const handleOk = () => {
    if (name.trim()) onOk(name.trim());
  };

  return (
    <Modal
      title={title}
      visible={visible}
      onOk={handleOk}
      onCancel={onCancel}
      okText={okText}
      cancelText={t('conversation.history.cancelEdit')}
      okButtonProps={{ disabled: !name.trim() }}
      style={{ borderRadius: '12px' }}
      alignCenter
      unmountOnExit
      getPopupContainer={() => document.body}
    >
      <Input
        autoFocus
        value={name}
        onChange={setName}
        onPressEnter={handleOk}
        placeholder={t('conversation.history.projectGroupNamePlaceholder')}
        maxLength={MAX_GROUP_NAME_LENGTH}
        allowClear
      />
    </Modal>
  );
};

export default GroupNameModal;
