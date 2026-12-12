/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { Tooltip } from '@arco-design/web-react';
import React from 'react';

type ProjectTitleProps = {
  name: string;
  note?: string;
};

/** Project header title: the folder name, followed by the user's note in muted text (full note on hover). */
const ProjectTitle: React.FC<ProjectTitleProps> = ({ name, note }) => {
  const nameNode = (
    <span className='text-14px font-[500] truncate text-t-primary min-w-0 shrink-0 max-w-full'>{name}</span>
  );
  if (!note) {
    return <span className='flex items-center flex-1 min-w-0'>{nameNode}</span>;
  }
  return (
    <Tooltip content={note} position='right' mini getPopupContainer={() => document.body}>
      <span className='flex items-baseline gap-6px flex-1 min-w-0 overflow-hidden'>
        <span className='text-14px font-[500] truncate text-t-primary min-w-0 shrink-0 max-w-[65%]'>{name}</span>
        <span className='text-12px truncate text-t-tertiary min-w-0 flex-1'>{note}</span>
      </span>
    </Tooltip>
  );
};

export default ProjectTitle;
