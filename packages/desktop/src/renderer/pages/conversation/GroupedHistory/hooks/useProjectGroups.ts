/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import {
  assignProjectToGroup,
  createEmptyProjectGroupState,
  createProjectGroup,
  deleteProjectGroup,
  moveProjectGroup,
  parseProjectGroupState,
  renameProjectGroup,
  serializeProjectGroupState,
  setProjectNote,
  toggleProjectGroupCollapsed,
} from '../utils/projectGroupHelpers';
import type { ProjectGroup, ProjectGroupState } from '../utils/projectGroupHelpers';

export const PROJECT_GROUPS_STORAGE_KEY = 'aionui_project_groups';
export const PROJECT_GROUPS_EVENT = 'aionui:project-groups-changed';

export const readProjectGroupState = (): ProjectGroupState => {
  if (typeof window === 'undefined') return createEmptyProjectGroupState();
  try {
    return parseProjectGroupState(localStorage.getItem(PROJECT_GROUPS_STORAGE_KEY));
  } catch {
    return createEmptyProjectGroupState();
  }
};

const writeProjectGroupState = (state: ProjectGroupState): void => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PROJECT_GROUPS_STORAGE_KEY, serializeProjectGroupState(state));
  } catch (error) {
    console.error('[ProjectGroups] Failed to persist project groups:', error);
  }
  window.dispatchEvent(new CustomEvent<ProjectGroupState>(PROJECT_GROUPS_EVENT, { detail: state }));
};

const generateGroupId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `group-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Project groups state backed by localStorage, kept in sync across hook
 * instances (custom event) and windows (storage event).
 */
export const useProjectGroups = () => {
  const [state, setState] = useState<ProjectGroupState>(() => readProjectGroupState());
  // Latest state, updated synchronously so several actions in one handler compose correctly.
  const stateRef = useRef(state);

  useEffect(() => {
    const apply = (next: ProjectGroupState) => {
      stateRef.current = next;
      setState(next);
    };
    const handleChange = (event: Event) => {
      const detail = (event as CustomEvent<ProjectGroupState>).detail;
      if (detail !== stateRef.current) apply(detail ?? readProjectGroupState());
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === PROJECT_GROUPS_STORAGE_KEY) apply(readProjectGroupState());
    };
    window.addEventListener(PROJECT_GROUPS_EVENT, handleChange);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(PROJECT_GROUPS_EVENT, handleChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const update = useCallback((updater: (prev: ProjectGroupState) => ProjectGroupState) => {
    const prev = stateRef.current;
    const next = updater(prev);
    if (next === prev) return;
    stateRef.current = next;
    setState(next);
    writeProjectGroupState(next);
  }, []);

  const createGroup = useCallback(
    (name: string, parentId: string | null): ProjectGroup | null => {
      const result = createProjectGroup(stateRef.current, { id: generateGroupId(), name, parentId });
      if (!result) return null;
      update(() => result.state);
      return result.group;
    },
    [update]
  );

  /** Create a root group and put the project into it in a single write. */
  const createGroupWithProject = useCallback(
    (name: string, workspace: string): ProjectGroup | null => {
      const result = createProjectGroup(stateRef.current, { id: generateGroupId(), name, parentId: null });
      if (!result) return null;
      update(() => assignProjectToGroup(result.state, workspace, result.group.id));
      return result.group;
    },
    [update]
  );

  const renameGroup = useCallback(
    (groupId: string, name: string) => update((prev) => renameProjectGroup(prev, groupId, name)),
    [update]
  );

  const deleteGroup = useCallback((groupId: string) => update((prev) => deleteProjectGroup(prev, groupId)), [update]);

  const assignProject = useCallback(
    (workspace: string, groupId: string | null) => update((prev) => assignProjectToGroup(prev, workspace, groupId)),
    [update]
  );

  const moveGroup = useCallback(
    (groupId: string, parentId: string | null) => update((prev) => moveProjectGroup(prev, groupId, parentId)),
    [update]
  );

  const setGroupCollapsed = useCallback(
    (groupId: string, collapsed: boolean) =>
      update((prev) =>
        prev.collapsedGroupIds.includes(groupId) === collapsed ? prev : toggleProjectGroupCollapsed(prev, groupId)
      ),
    [update]
  );

  const setNote = useCallback(
    (workspace: string, note: string) => update((prev) => setProjectNote(prev, workspace, note)),
    [update]
  );

  const toggleGroupCollapsed = useCallback(
    (groupId: string) => update((prev) => toggleProjectGroupCollapsed(prev, groupId)),
    [update]
  );

  return {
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
  };
};
