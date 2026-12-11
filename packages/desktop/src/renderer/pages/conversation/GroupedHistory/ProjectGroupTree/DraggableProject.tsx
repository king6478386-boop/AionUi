/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { useDraggable } from '@dnd-kit/core';
import classNames from 'classnames';
import React from 'react';

import type { ProjectGroupDragData } from './types';

type DraggableProjectProps = {
  workspace: string;
  disabled: boolean;
  children: React.ReactNode;
};

/**
 * Makes a rendered project draggable by its header. Pointer-downs inside the
 * project's conversation list are ignored so conversation rows keep their own
 * click / menu behaviour, and events bubbling out of portals are ignored.
 */
const DraggableProject: React.FC<DraggableProjectProps> = ({ workspace, disabled, children }) => {
  const dragData: ProjectGroupDragData = { type: 'project', workspace };
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: `project:${workspace}`,
    data: dragData,
    disabled,
  });
  const onPointerDown = listeners?.onPointerDown as ((event: React.PointerEvent) => void) | undefined;

  return (
    <div
      ref={setNodeRef}
      className={classNames('min-w-0', { 'opacity-40': isDragging })}
      onPointerDown={(event) => {
        if (!onPointerDown || !(event.target instanceof Element)) return;
        // React events bubble out of portals (e.g. the project's dropdown menu); only real DOM descendants count.
        if (!event.currentTarget.contains(event.target)) return;
        if (event.target.closest('.workspace-collapse-content')) return;
        onPointerDown(event);
      }}
    >
      {children}
    </div>
  );
};

export default DraggableProject;
