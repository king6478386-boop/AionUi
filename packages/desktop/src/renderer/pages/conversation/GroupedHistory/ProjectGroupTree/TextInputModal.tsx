/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { Input, Modal } from '@arco-design/web-react';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

type TextInputModalProps = {
  visible: boolean;
  title: string;
  okText: string;
  placeholder: string;
  maxLength: number;
  initialValue?: string;
  /** Allow confirming an empty value (e.g. to clear a note). */
  allowEmpty?: boolean;
  onOk: (value: string) => void;
  onCancel: () => void;
};

/** Small single-line input modal used for group names and project notes. */
const TextInputModal: React.FC<TextInputModalProps> = ({
  visible,
  title,
  okText,
  placeholder,
  maxLength,
  initialValue = '',
  allowEmpty = false,
  onOk,
  onCancel,
}) => {
  const { t } = useTranslation();
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    if (visible) setValue(initialValue);
  }, [visible, initialValue]);

  const canSubmit = allowEmpty || value.trim().length > 0;
  const handleOk = () => {
    if (canSubmit) onOk(value.trim());
  };

  return (
    <Modal
      title={title}
      visible={visible}
      onOk={handleOk}
      onCancel={onCancel}
      okText={okText}
      cancelText={t('conversation.history.cancelEdit')}
      okButtonProps={{ disabled: !canSubmit }}
      style={{ borderRadius: '12px' }}
      alignCenter
      unmountOnExit
      getPopupContainer={() => document.body}
    >
      <Input
        autoFocus
        value={value}
        onChange={setValue}
        onPressEnter={handleOk}
        placeholder={placeholder}
        maxLength={maxLength}
        showWordLimit={maxLength > 64}
        allowClear
      />
    </Modal>
  );
};

export default TextInputModal;
