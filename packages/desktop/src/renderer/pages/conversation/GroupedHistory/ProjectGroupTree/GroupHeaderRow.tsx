/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { useDraggable, useDroppable } from '@dnd-kit/core';
import { Dropdown, Menu, Tooltip } from '@arco-design/web-react';
import { Delete, Edit, FolderPlus, MoreOne, Right } from '@icon-park/react';
import classNames from 'classnames';
import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { MAX_PROJECT_GROUP_DEPTH } from '../utils/projectGroupHelpers';
import type { ProjectGroup } from '../utils/projectGroupHelpers';
import type { ProjectGroupDragData, ProjectGroupDropData } from './types';

type GroupHeaderRowProps = {
  group: ProjectGroup;
  projectCount: number;
  expanded: boolean;
  isMobile: boolean;
  dragEnabled: boolean;
  /** Whether the item currently being dragged may be dropped on this group. */
  canDrop: boolean;
  canCreateSubgroup: boolean;
  onToggle: (groupId: string) => void;
  onCreateSubgroup: (group: ProjectGroup) => void;
  onRename: (group: ProjectGroup) => void;
  onDelete: (group: ProjectGroup) => void;
};

/** Header row of a project group: rotating arrow, name, project count and a hover action menu. */
const GroupHeaderRow: React.FC<GroupHeaderRowProps> = ({
  group,
  projectCount,
  expanded,
  isMobile,
  dragEnabled,
  canDrop,
  canCreateSubgroup,
  onToggle,
  onCreateSubgroup,
  onRename,
  onDelete,
}) => {
  const { t } = useTranslation();
  const dragData: ProjectGroupDragData = { type: 'group', groupId: group.id };
  const dropData: ProjectGroupDropData = { type: 'group', groupId: group.id };
  const {
    setNodeRef: setDragRef,
    listeners,
    isDragging,
  } = useDraggable({ id: `group:${group.id}`, data: dragData, disabled: !dragEnabled });
  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: `drop-group:${group.id}`,
    data: dropData,
    disabled: !canDrop,
  });
  const setRefs = useCallback(
    (node: HTMLElement | null) => {
      setDragRef(node);
      setDropRef(node);
    },
    [setDragRef, setDropRef]
  );
  const isDropTarget = isOver && canDrop;
  const onDragPointerDown = listeners?.onPointerDown as ((event: React.PointerEvent) => void) | undefined;

  const menu = (
    <Menu
      onClickMenuItem={(key) => {
        if (key === 'new-subgroup') onCreateSubgroup(group);
        if (key === 'rename') onRename(group);
        if (key === 'delete') onDelete(group);
      }}
    >
      <Menu.Item key='new-subgroup' disabled={!canCreateSubgroup}>
        <Tooltip
          disabled={canCreateSubgroup}
          content={t('conversation.history.projectGroupDepthLimit', { max: MAX_PROJECT_GROUP_DEPTH })}
          position='right'
        >
          <span className='flex items-center gap-8px'>
            <FolderPlus theme='outline' size='14' />
            {t('conversation.history.newProjectSubgroup')}
          </span>
        </Tooltip>
      </Menu.Item>
      <Menu.Item key='rename'>
        <span className='flex items-center gap-8px'>
          <Edit theme='outline' size='14' />
          {t('conversation.history.renameProjectGroup')}
        </span>
      </Menu.Item>
      <Menu.Item key='delete'>
        <span className='flex items-center gap-8px'>
          <Delete theme='outline' size='14' />
          {t('conversation.history.deleteProjectGroup')}
        </span>
      </Menu.Item>
    </Menu>
  );

  return (
    <div
      ref={setRefs}
      onPointerDown={(event) => {
        // Ignore pointer-downs bubbling out of the portaled action menu.
        if (onDragPointerDown && event.target instanceof Node && event.currentTarget.contains(event.target)) {
          onDragPointerDown(event);
        }
      }}
      className={classNames(
        'flex items-center gap-8px h-34px ps-10px pe-8px cursor-pointer rd-8px transition-colors min-w-0 group select-none',
        isDropTarget ? 'bg-[rgba(var(--primary-6),0.12)]' : 'hover:bg-fill-3',
        { 'opacity-40': isDragging }
      )}
      onClick={() => onToggle(group.id)}
    >
      <span className='size-22px flex items-center justify-center shrink-0 text-t-secondary'>
        <Right
          theme='outline'
          size={14}
          fill='currentColor'
          className={classNames('line-height-0 transition-transform duration-150', { 'rotate-90': expanded })}
        />
      </span>
      <span className='text-14px font-[500] truncate flex-1 text-t-primary min-w-0'>{group.name}</span>
      <span className='shrink-0 flex items-center justify-end gap-6px min-w-22px' onClick={(e) => e.stopPropagation()}>
        <span className={classNames('text-12px text-t-tertiary leading-none', { 'group-hover:hidden': !isMobile })}>
          {projectCount}
        </span>
        <Dropdown
          droplist={menu}
          trigger='click'
          position='br'
          getPopupContainer={() => document.body}
          unmountOnExit={false}
        >
          <span
            role='button'
            tabIndex={0}
            aria-label={t('conversation.history.projectGroupActions')}
            className={classNames(
              'flex-center cursor-pointer transition-colors text-t-secondary hover:text-t-primary size-20px rd-4px sider-action-btn',
              isMobile ? 'flex' : 'hidden group-hover:flex'
            )}
          >
            <MoreOne theme='outline' size='14' fill='currentColor' className='block leading-none' />
          </span>
        </Dropdown>
      </span>
    </div>
  );
};

export default GroupHeaderRow;
