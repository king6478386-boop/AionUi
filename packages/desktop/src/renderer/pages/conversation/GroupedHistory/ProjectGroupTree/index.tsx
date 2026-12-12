/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { DragEndEvent, DragStartEvent } from '@dnd-kit/core';
import {
  DndContext,
  DragOverlay,
  MeasuringStrategy,
  PointerSensor,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { Menu, Modal, Tooltip } from '@arco-design/web-react';
import { Check, FolderClose, FolderPlus, Notes, Plus, Right } from '@icon-park/react';
import classNames from 'classnames';
import React, { useCallback, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { useProjectGroups } from '../hooks/useProjectGroups';
import {
  MAX_PROJECT_NOTE_LENGTH,
  buildProjectGroupTree,
  canCreateProjectGroup,
  canMoveProjectGroup,
  flattenProjectGroups,
} from '../utils/projectGroupHelpers';
import type { ProjectGroup, ProjectGroupTreeNode } from '../utils/projectGroupHelpers';
import DraggableProject from './DraggableProject';
import GroupHeaderRow from './GroupHeaderRow';
import ProjectTitle from './ProjectTitle';
import TextInputModal from './TextInputModal';
import type { ProjectGroupDragData, ProjectGroupDropData, ProjectGroupTreeProject, ProjectRenderExtras } from './types';

export type { ProjectRenderExtras } from './types';

const MOVE_KEY_PREFIX = 'move-to-group:';
const MOVE_KEY_NEW = 'move-to-group-new';
const MOVE_KEY_REMOVE = 'move-to-group-remove';
const NOTE_KEY = 'edit-project-note';
const MAX_GROUP_NAME_LENGTH = 64;
/** Menu indentation per group depth (static classes so UnoCSS can pick them up). */
const MENU_DEPTH_INDENT = ['', 'ps-12px', 'ps-24px', 'ps-36px'];
/** Re-measure drop targets during a drag: the "remove from group" zone appears only once a drag starts. */
const DND_MEASURING = { droppable: { strategy: MeasuringStrategy.Always } };

type NameModalState =
  | { mode: 'create'; parentId: string | null }
  | { mode: 'createWithProject'; workspace: string }
  | { mode: 'rename'; group: ProjectGroup }
  | { mode: 'note'; workspace: string; displayName: string };

type ProjectGroupTreeProps<P extends ProjectGroupTreeProject> = {
  /** Projects ordered by recency. */
  projects: P[];
  /** Sidebar collapsed into the icon rail: hide group headers and indentation, show everything. */
  collapsed: boolean;
  /** The whole "Projects" section is collapsed by its label. */
  sectionCollapsed: boolean;
  isMobile: boolean;
  /** Extra condition that disables drag & drop (e.g. batch selection mode). */
  dragDisabled: boolean;
  /** Render the section label; `trailing` holds the "new group" button. */
  renderSectionLabel: (trailing: React.ReactNode) => React.ReactNode;
  /** Render one project, given its header (name + note) and extra action-menu items. */
  renderProject: (project: P, extras: ProjectRenderExtras) => React.ReactNode;
};

const RootDropZone: React.FC<{ enabled: boolean; hint: string | null; children: React.ReactNode }> = ({
  enabled,
  hint,
  children,
}) => {
  const dropData: ProjectGroupDropData = { type: 'root' };
  const { setNodeRef, isOver } = useDroppable({ id: 'drop-root', data: dropData, disabled: !enabled });
  return (
    <div ref={setNodeRef} className='min-w-0'>
      {children}
      {hint && (
        <div
          className={classNames(
            'mx-4px my-4px h-34px flex-center rd-8px border border-dashed text-12px select-none transition-colors',
            isOver && enabled
              ? 'border-[rgb(var(--primary-6))] text-[rgb(var(--primary-6))] bg-[rgba(var(--primary-6),0.08)]'
              : 'border-[var(--color-border-3)] text-t-tertiary'
          )}
        >
          {hint}
        </div>
      )}
    </div>
  );
};

/**
 * "Projects" section organised into user-defined, nested project groups.
 * Group membership lives in localStorage only (see `useProjectGroups`).
 */
const ProjectGroupTree = <P extends ProjectGroupTreeProject>({
  projects,
  collapsed,
  sectionCollapsed,
  isMobile,
  dragDisabled,
  renderSectionLabel,
  renderProject,
}: ProjectGroupTreeProps<P>) => {
  const { t } = useTranslation();
  const {
    state,
    createGroup,
    createGroupWithProject,
    renameGroup,
    deleteGroup,
    assignProject,
    moveGroup,
    setGroupCollapsed,
    toggleGroupCollapsed,
    setNote,
  } = useProjectGroups();
  const [nameModal, setNameModal] = useState<NameModalState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectGroup | null>(null);
  const [activeDrag, setActiveDrag] = useState<ProjectGroupDragData | null>(null);

  const tree = useMemo(() => buildProjectGroupTree(state, projects), [state, projects]);
  const flatGroups = useMemo(() => flattenProjectGroups(state), [state]);
  const groupIds = useMemo(() => new Set(state.groups.map((g) => g.id)), [state.groups]);
  const collapsedIds = useMemo(() => new Set(state.collapsedGroupIds), [state.collapsedGroupIds]);

  const dragEnabled = !dragDisabled && !collapsed && !isMobile;
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const getAssignedGroupId = useCallback(
    (workspace: string): string | null => {
      const groupId = state.assignments[workspace];
      return groupId && groupIds.has(groupId) ? groupId : null;
    },
    [state.assignments, groupIds]
  );

  // ---- Modals ----------------------------------------------------------------

  const handleNameModalOk = (name: string) => {
    if (!nameModal) return;
    if (nameModal.mode === 'note') {
      setNote(nameModal.workspace, name);
    } else if (nameModal.mode === 'rename') {
      renameGroup(nameModal.group.id, name);
    } else if (nameModal.mode === 'createWithProject') {
      createGroupWithProject(name, nameModal.workspace);
    } else {
      const created = createGroup(name, nameModal.parentId);
      // Make sure a freshly created subgroup is visible.
      if (created && nameModal.parentId) setGroupCollapsed(nameModal.parentId, false);
    }
    setNameModal(null);
  };

  const nameModalTitle = (() => {
    if (!nameModal) return '';
    if (nameModal.mode === 'note') return t('conversation.history.projectNoteTitle', { name: nameModal.displayName });
    if (nameModal.mode === 'rename') return t('conversation.history.renameProjectGroup');
    if (nameModal.mode === 'create' && nameModal.parentId) return t('conversation.history.newProjectSubgroup');
    return t('conversation.history.newProjectGroup');
  })();

  // ---- Per-project header and menu items -------------------------------------------

  const buildProjectExtras = (project: P): ProjectRenderExtras => {
    const { workspace } = project;
    const note = state.notes[workspace] ?? '';
    const currentGroupId = getAssignedGroupId(workspace);
    const noteItem = (
      <Menu.Item key={NOTE_KEY}>
        <span className='flex items-center gap-8px'>
          <Notes theme='outline' size='14' />
          {note ? t('conversation.history.editProjectNote') : t('conversation.history.addProjectNote')}
        </span>
      </Menu.Item>
    );
    const moveSubMenu = (
      <Menu.SubMenu
        key='move-to-group'
        title={
          <span className='flex items-center gap-8px'>
            <FolderPlus theme='outline' size='14' />
            {t('conversation.history.moveToProjectGroup')}
          </span>
        }
      >
        {flatGroups.map(({ group, depth }) => (
          <Menu.Item key={`${MOVE_KEY_PREFIX}${group.id}`} disabled={group.id === currentGroupId}>
            <span className={classNames('flex items-center gap-6px min-w-0 max-w-240px', MENU_DEPTH_INDENT[depth - 1])}>
              <span className='truncate'>{group.name}</span>
              {group.id === currentGroupId && <Check theme='outline' size='12' className='shrink-0 line-height-0' />}
            </span>
          </Menu.Item>
        ))}
        <Menu.Item key={MOVE_KEY_NEW}>
          <span className='flex items-center gap-8px'>
            <Plus theme='outline' size='14' />
            {t('conversation.history.newProjectGroupEllipsis')}
          </span>
        </Menu.Item>
        {currentGroupId && (
          <Menu.Item key={MOVE_KEY_REMOVE}>{t('conversation.history.removeFromProjectGroup')}</Menu.Item>
        )}
      </Menu.SubMenu>
    );
    const onMenuItemClick = (key: string): boolean => {
      if (key === NOTE_KEY) {
        setNameModal({ mode: 'note', workspace, displayName: project.displayName });
        return true;
      }
      if (key === MOVE_KEY_NEW) {
        setNameModal({ mode: 'createWithProject', workspace });
        return true;
      }
      if (key === MOVE_KEY_REMOVE) {
        assignProject(workspace, null);
        return true;
      }
      if (key.startsWith(MOVE_KEY_PREFIX)) {
        assignProject(workspace, key.slice(MOVE_KEY_PREFIX.length));
        return true;
      }
      return false;
    };
    return {
      menuItems: [noteItem, moveSubMenu],
      onMenuItemClick,
      header: <ProjectTitle name={project.displayName} note={note} />,
    };
  };

  // ---- Drag & drop ---------------------------------------------------------------

  const canDropOnGroup = (groupId: string): boolean => {
    if (!activeDrag) return false;
    if (activeDrag.type === 'project') return getAssignedGroupId(activeDrag.workspace) !== groupId;
    return canMoveProjectGroup(state, activeDrag.groupId, groupId);
  };

  const canDropOnRoot = (() => {
    if (!activeDrag) return false;
    if (activeDrag.type === 'project') return getAssignedGroupId(activeDrag.workspace) !== null;
    return canMoveProjectGroup(state, activeDrag.groupId, null);
  })();

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDrag((event.active.data.current as ProjectGroupDragData | undefined) ?? null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDrag(null);
    const dragData = event.active.data.current as ProjectGroupDragData | undefined;
    const dropData = event.over?.data.current as ProjectGroupDropData | undefined;
    if (!dragData || !dropData) return;
    const targetGroupId = dropData.type === 'group' ? dropData.groupId : null;
    if (dragData.type === 'project') {
      assignProject(dragData.workspace, targetGroupId);
    } else {
      moveGroup(dragData.groupId, targetGroupId);
    }
  };

  const overlayLabel = (() => {
    if (!activeDrag) return null;
    if (activeDrag.type === 'project') {
      return projects.find((p) => p.workspace === activeDrag.workspace)?.displayName ?? null;
    }
    return state.groups.find((g) => g.id === activeDrag.groupId)?.name ?? null;
  })();

  // ---- Rendering -------------------------------------------------------------------

  const renderProjectItem = (project: P) => (
    <DraggableProject key={project.workspace} workspace={project.workspace} disabled={!dragEnabled}>
      {renderProject(project, buildProjectExtras(project))}
    </DraggableProject>
  );

  const renderGroupNode = (node: ProjectGroupTreeNode<P>): React.ReactNode => {
    const expanded = collapsed || !collapsedIds.has(node.group.id);
    return (
      <div key={node.group.id} className='min-w-0'>
        {!collapsed && (
          <GroupHeaderRow
            group={node.group}
            projectCount={node.projectCount}
            expanded={expanded}
            isMobile={isMobile}
            dragEnabled={dragEnabled}
            canDrop={canDropOnGroup(node.group.id)}
            canCreateSubgroup={canCreateProjectGroup(state, node.group.id)}
            onToggle={toggleGroupCollapsed}
            onCreateSubgroup={(group) => setNameModal({ mode: 'create', parentId: group.id })}
            onRename={(group) => setNameModal({ mode: 'rename', group })}
            onDelete={setDeleteTarget}
          />
        )}
        {expanded && (
          <div className={classNames('min-w-0', { 'ps-12px': !collapsed })}>
            {node.children.map(renderGroupNode)}
            {node.projects.map(renderProjectItem)}
          </div>
        )}
      </div>
    );
  };

  const addGroupButton = (
    <Tooltip content={t('conversation.history.newProjectGroup')} position='top'>
      <span
        role='button'
        tabIndex={0}
        aria-label={t('conversation.history.newProjectGroup')}
        className={classNames(
          'flex-center cursor-pointer transition-colors text-t-secondary hover:text-t-primary size-20px rd-4px sider-action-btn',
          isMobile ? 'flex' : 'hidden group-hover/label:flex'
        )}
        onClick={(e) => {
          e.stopPropagation();
          setNameModal({ mode: 'create', parentId: null });
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            setNameModal({ mode: 'create', parentId: null });
          }
        }}
      >
        <Plus theme='outline' size='14' fill='currentColor' className='block leading-none' />
      </span>
    </Tooltip>
  );

  return (
    <>
      <TextInputModal
        visible={nameModal !== null}
        title={nameModalTitle}
        okText={
          nameModal?.mode === 'rename' || nameModal?.mode === 'note'
            ? t('conversation.history.saveName')
            : t('common.create')
        }
        placeholder={
          nameModal?.mode === 'note'
            ? t('conversation.history.projectNotePlaceholder')
            : t('conversation.history.projectGroupNamePlaceholder')
        }
        maxLength={nameModal?.mode === 'note' ? MAX_PROJECT_NOTE_LENGTH : MAX_GROUP_NAME_LENGTH}
        allowEmpty={nameModal?.mode === 'note'}
        initialValue={
          nameModal?.mode === 'rename'
            ? nameModal.group.name
            : nameModal?.mode === 'note'
              ? (state.notes[nameModal.workspace] ?? '')
              : ''
        }
        onOk={handleNameModalOk}
        onCancel={() => setNameModal(null)}
      />
      <Modal
        title={t('conversation.history.deleteProjectGroup')}
        visible={deleteTarget !== null}
        onOk={() => {
          if (deleteTarget) deleteGroup(deleteTarget.id);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
        okText={t('common.delete')}
        cancelText={t('common.cancel')}
        okButtonProps={{ status: 'danger' }}
        style={{ borderRadius: '12px' }}
        alignCenter
        getPopupContainer={() => document.body}
      >
        <div className='text-14px leading-22px text-t-secondary'>
          {t('conversation.history.deleteProjectGroupConfirm', { name: deleteTarget?.name ?? '' })}
        </div>
      </Modal>

      {!collapsed && renderSectionLabel(addGroupButton)}
      {!sectionCollapsed && (
        <DndContext
          sensors={sensors}
          collisionDetection={pointerWithin}
          measuring={DND_MEASURING}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={() => setActiveDrag(null)}
        >
          {tree.roots.map(renderGroupNode)}
          <RootDropZone
            enabled={canDropOnRoot}
            hint={canDropOnRoot ? t('conversation.history.dropToRemoveFromProjectGroup') : null}
          >
            {tree.ungrouped.map(renderProjectItem)}
          </RootDropZone>
          {createPortal(
            <DragOverlay dropAnimation={null}>
              {activeDrag && overlayLabel !== null ? (
                <div className='flex items-center gap-8px h-34px ps-10px pe-12px rd-8px bg-[var(--bg-2)] border border-solid border-[var(--color-border-2)] text-14px font-[500] text-t-primary max-w-240px cursor-grabbing'>
                  <span className='size-22px flex items-center justify-center shrink-0'>
                    {activeDrag.type === 'project' ? (
                      <FolderClose theme='outline' size={16} fill='currentColor' className='line-height-0' />
                    ) : (
                      <Right theme='outline' size={14} fill='currentColor' className='line-height-0' />
                    )}
                  </span>
                  <span className='truncate min-w-0'>{overlayLabel}</span>
                </div>
              ) : null}
            </DragOverlay>,
            document.body
          )}
        </DndContext>
      )}
    </>
  );
};

export default ProjectGroupTree;
