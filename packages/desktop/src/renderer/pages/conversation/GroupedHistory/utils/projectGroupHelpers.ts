/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pure helpers for the sidebar "project groups" feature.
 *
 * Project groups are a renderer-only organisation layer: the user creates
 * (nested) groups and assigns project workspaces to them. Nothing here touches
 * the backend; the whole state is persisted in localStorage by `useProjectGroups`.
 */

export const PROJECT_GROUPS_VERSION = 1;

/** Maximum nesting depth of groups (a root group has depth 1). */
export const MAX_PROJECT_GROUP_DEPTH = 3;

/** Maximum length of a project note. */
export const MAX_PROJECT_NOTE_LENGTH = 100;

export type ProjectGroup = {
  id: string;
  name: string;
  parentId: string | null;
  order: number;
};

export type ProjectGroupState = {
  version: typeof PROJECT_GROUPS_VERSION;
  groups: ProjectGroup[];
  /** workspace path → group id */
  assignments: Record<string, string>;
  /** Ids of collapsed groups (groups are expanded by default). */
  collapsedGroupIds: string[];
  /** workspace path → short user note describing the project */
  notes: Record<string, string>;
};

export type ProjectGroupTreeNode<P> = {
  group: ProjectGroup;
  depth: number;
  children: ProjectGroupTreeNode<P>[];
  projects: P[];
  /** Number of projects in this group and all of its descendants. */
  projectCount: number;
};

export type ProjectGroupTree<P> = {
  roots: ProjectGroupTreeNode<P>[];
  ungrouped: P[];
};

export const createEmptyProjectGroupState = (): ProjectGroupState => ({
  version: PROJECT_GROUPS_VERSION,
  groups: [],
  assignments: {},
  collapsedGroupIds: [],
  notes: {},
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const compareGroups = (a: ProjectGroup, b: ProjectGroup): number =>
  a.order - b.order || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);

const getGroupMap = (groups: ProjectGroup[]): Map<string, ProjectGroup> => new Map(groups.map((g) => [g.id, g]));

/** Depth of a group (root = 1). Returns 0 for unknown ids. Assumes the state is acyclic. */
export const getGroupDepth = (state: ProjectGroupState, groupId: string | null): number => {
  const byId = getGroupMap(state.groups);
  let depth = 0;
  let current = groupId ? byId.get(groupId) : undefined;
  while (current && depth <= state.groups.length) {
    depth += 1;
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return depth;
};

/** Height of the subtree rooted at a group (a group without child groups has height 1). */
export const getGroupSubtreeHeight = (state: ProjectGroupState, groupId: string): number => {
  const children = state.groups.filter((g) => g.parentId === groupId);
  if (children.length === 0) return 1;
  return 1 + Math.max(...children.map((child) => getGroupSubtreeHeight(state, child.id)));
};

/** Whether `ancestorId` is `groupId` itself or one of its ancestors. */
const isSelfOrAncestor = (state: ProjectGroupState, ancestorId: string, groupId: string | null): boolean => {
  const byId = getGroupMap(state.groups);
  let current = groupId ? byId.get(groupId) : undefined;
  let steps = 0;
  while (current && steps <= state.groups.length) {
    if (current.id === ancestorId) return true;
    current = current.parentId ? byId.get(current.parentId) : undefined;
    steps += 1;
  }
  return false;
};

/**
 * Parse and sanitise persisted state. Never throws: corrupted JSON, unknown
 * versions, missing parents, cycles, over-deep nesting and dangling
 * assignments all degrade to root-level / ungrouped entries.
 */
export const parseProjectGroupState = (raw: string | null | undefined): ProjectGroupState => {
  if (!raw) return createEmptyProjectGroupState();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return createEmptyProjectGroupState();
  }
  if (!isRecord(parsed) || parsed.version !== PROJECT_GROUPS_VERSION) {
    return createEmptyProjectGroupState();
  }

  // 1. Valid, unique groups.
  const groups: ProjectGroup[] = [];
  const seen = new Set<string>();
  const rawGroups = Array.isArray(parsed.groups) ? parsed.groups : [];
  rawGroups.forEach((item, index) => {
    if (!isRecord(item)) return;
    const { id, name, parentId, order } = item;
    if (typeof id !== 'string' || !id || seen.has(id)) return;
    seen.add(id);
    groups.push({
      id,
      name: typeof name === 'string' && name.trim() ? name : id,
      parentId: typeof parentId === 'string' && parentId ? parentId : null,
      order: typeof order === 'number' && Number.isFinite(order) ? order : index,
    });
  });

  // 2. Missing parents → root.
  for (const group of groups) {
    if (group.parentId && (group.parentId === group.id || !seen.has(group.parentId))) {
      group.parentId = null;
    }
  }

  // 3. Break cycles: walk up from each group; if the walk returns to the group itself,
  //    cut its parent link. Groups that merely lead into a cycle are left alone — the
  //    cycle is broken when one of its own members is processed.
  const byId = getGroupMap(groups);
  for (const group of groups) {
    const visited = new Set<string>([group.id]);
    let current = group.parentId ? byId.get(group.parentId) : undefined;
    while (current) {
      if (current.id === group.id) {
        group.parentId = null;
        break;
      }
      if (visited.has(current.id)) break;
      visited.add(current.id);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
  }

  // 4. Over-deep groups → root (repeat until stable; each pass only shortens chains).
  const state: ProjectGroupState = { ...createEmptyProjectGroupState(), groups };
  let changed = true;
  while (changed) {
    changed = false;
    for (const group of groups) {
      if (group.parentId && getGroupDepth(state, group.id) > MAX_PROJECT_GROUP_DEPTH) {
        group.parentId = null;
        changed = true;
      }
    }
  }

  // 5. Assignments pointing to existing groups only.
  const assignments: Record<string, string> = {};
  if (isRecord(parsed.assignments)) {
    for (const [workspace, groupId] of Object.entries(parsed.assignments)) {
      if (workspace && typeof groupId === 'string' && seen.has(groupId)) {
        assignments[workspace] = groupId;
      }
    }
  }

  // 6. Collapsed ids of existing groups only.
  const collapsedGroupIds = Array.isArray(parsed.collapsedGroupIds)
    ? Array.from(new Set(parsed.collapsedGroupIds.filter((id): id is string => typeof id === 'string' && seen.has(id))))
    : [];

  // 7. Non-empty string notes only (older data has no `notes` field).
  const notes: Record<string, string> = {};
  if (isRecord(parsed.notes)) {
    for (const [workspace, note] of Object.entries(parsed.notes)) {
      const normalized = typeof note === 'string' ? normalizeProjectNote(note) : '';
      if (workspace && normalized) notes[workspace] = normalized;
    }
  }

  return { version: PROJECT_GROUPS_VERSION, groups, assignments, collapsedGroupIds, notes };
};

/** Collapse whitespace/newlines and clamp to {@link MAX_PROJECT_NOTE_LENGTH} characters. */
export const normalizeProjectNote = (note: string): string =>
  Array.from(note.replace(/\s+/g, ' ').trim()).slice(0, MAX_PROJECT_NOTE_LENGTH).join('').trim();

/** Set a project's note; an empty note removes it. Notes are kept even while the project has no conversations. */
export const setProjectNote = (state: ProjectGroupState, workspace: string, note: string): ProjectGroupState => {
  const normalized = normalizeProjectNote(note);
  if ((state.notes[workspace] ?? '') === normalized) return state;
  const notes = { ...state.notes };
  if (normalized) {
    notes[workspace] = normalized;
  } else {
    delete notes[workspace];
  }
  return { ...state, notes };
};

export const serializeProjectGroupState = (state: ProjectGroupState): string => JSON.stringify(state);

/**
 * Build the render tree. Within each level, child groups come first (by `order`),
 * then projects in the order they were given (callers pass them by recency).
 * Empty groups are kept. Assignments to unknown groups are treated as ungrouped.
 */
export const buildProjectGroupTree = <P extends { workspace: string }>(
  state: ProjectGroupState,
  projects: P[]
): ProjectGroupTree<P> => {
  const byId = getGroupMap(state.groups);
  const projectsByGroup = new Map<string, P[]>();
  const ungrouped: P[] = [];
  for (const project of projects) {
    const groupId = state.assignments[project.workspace];
    if (groupId && byId.has(groupId)) {
      const list = projectsByGroup.get(groupId) ?? [];
      list.push(project);
      projectsByGroup.set(groupId, list);
    } else {
      ungrouped.push(project);
    }
  }

  const childrenByParent = new Map<string | null, ProjectGroup[]>();
  for (const group of state.groups) {
    const parentKey = group.parentId && byId.has(group.parentId) ? group.parentId : null;
    const list = childrenByParent.get(parentKey) ?? [];
    list.push(group);
    childrenByParent.set(parentKey, list);
  }

  const visited = new Set<string>();
  const buildLevel = (parentId: string | null, depth: number): ProjectGroupTreeNode<P>[] =>
    (childrenByParent.get(parentId) ?? [])
      .filter((group) => !visited.has(group.id))
      .toSorted(compareGroups)
      .map((group) => {
        visited.add(group.id);
        const children = buildLevel(group.id, depth + 1);
        const groupProjects = projectsByGroup.get(group.id) ?? [];
        return {
          group,
          depth,
          children,
          projects: groupProjects,
          projectCount: groupProjects.length + children.reduce((sum, child) => sum + child.projectCount, 0),
        };
      });

  return { roots: buildLevel(null, 1), ungrouped };
};

/** Groups flattened in tree order with their depth — used for "move to group" menus. */
export const flattenProjectGroups = (state: ProjectGroupState): Array<{ group: ProjectGroup; depth: number }> => {
  const result: Array<{ group: ProjectGroup; depth: number }> = [];
  const walk = (nodes: ProjectGroupTreeNode<never>[]) => {
    for (const node of nodes) {
      result.push({ group: node.group, depth: node.depth });
      walk(node.children);
    }
  };
  walk(buildProjectGroupTree<never>(state, []).roots);
  return result;
};

const nextSiblingOrder = (state: ProjectGroupState, parentId: string | null, excludeId?: string): number => {
  const siblings = state.groups.filter((g) => g.parentId === parentId && g.id !== excludeId);
  return siblings.length === 0 ? 0 : Math.max(...siblings.map((g) => g.order)) + 1;
};

/** Whether a new group can be created under `parentId` (null = root). */
export const canCreateProjectGroup = (state: ProjectGroupState, parentId: string | null): boolean => {
  if (parentId === null) return true;
  if (!state.groups.some((g) => g.id === parentId)) return false;
  return getGroupDepth(state, parentId) < MAX_PROJECT_GROUP_DEPTH;
};

/** Create a group. Returns null when the name is empty or the depth limit would be exceeded. */
export const createProjectGroup = (
  state: ProjectGroupState,
  params: { id: string; name: string; parentId: string | null }
): { state: ProjectGroupState; group: ProjectGroup } | null => {
  const name = params.name.trim();
  if (!name || state.groups.some((g) => g.id === params.id)) return null;
  if (!canCreateProjectGroup(state, params.parentId)) return null;
  const group: ProjectGroup = {
    id: params.id,
    name,
    parentId: params.parentId,
    order: nextSiblingOrder(state, params.parentId),
  };
  return { state: { ...state, groups: [...state.groups, group] }, group };
};

export const renameProjectGroup = (state: ProjectGroupState, groupId: string, name: string): ProjectGroupState => {
  const trimmed = name.trim();
  if (!trimmed) return state;
  return {
    ...state,
    groups: state.groups.map((g) => (g.id === groupId ? { ...g, name: trimmed } : g)),
  };
};

/**
 * Delete a group only. Its child groups and projects move up to the deleted
 * group's parent (or to root / ungrouped). Promoted child groups take the
 * deleted group's position among their new siblings.
 */
export const deleteProjectGroup = (state: ProjectGroupState, groupId: string): ProjectGroupState => {
  const target = state.groups.find((g) => g.id === groupId);
  if (!target) return state;
  const parentId = target.parentId;

  const oldSiblings = state.groups.filter((g) => g.parentId === parentId).toSorted(compareGroups);
  const promoted = state.groups.filter((g) => g.parentId === groupId).toSorted(compareGroups);
  const newSiblingOrder = oldSiblings.flatMap((g) => (g.id === groupId ? promoted : [g]));
  const orderById = new Map(newSiblingOrder.map((g, index) => [g.id, index]));

  const groups = state.groups
    .filter((g) => g.id !== groupId)
    .map((g) => {
      const order = orderById.get(g.id);
      if (order === undefined) return g;
      return { id: g.id, name: g.name, parentId, order };
    });

  const assignments: Record<string, string> = {};
  for (const [workspace, assigned] of Object.entries(state.assignments)) {
    if (assigned !== groupId) {
      assignments[workspace] = assigned;
    } else if (parentId) {
      assignments[workspace] = parentId;
    }
  }

  return {
    ...state,
    groups,
    assignments,
    collapsedGroupIds: state.collapsedGroupIds.filter((id) => id !== groupId),
  };
};

/** Assign a project to a group, or remove it from any group with `groupId = null`. */
export const assignProjectToGroup = (
  state: ProjectGroupState,
  workspace: string,
  groupId: string | null
): ProjectGroupState => {
  if (groupId !== null && !state.groups.some((g) => g.id === groupId)) return state;
  if ((state.assignments[workspace] ?? null) === groupId) return state;
  const assignments = { ...state.assignments };
  if (groupId === null) {
    delete assignments[workspace];
  } else {
    assignments[workspace] = groupId;
  }
  return { ...state, assignments };
};

/** Whether `groupId` can be moved under `newParentId` without creating a cycle or exceeding the depth limit. */
export const canMoveProjectGroup = (state: ProjectGroupState, groupId: string, newParentId: string | null): boolean => {
  const group = state.groups.find((g) => g.id === groupId);
  if (!group) return false;
  if (group.parentId === newParentId) return false;
  if (newParentId === null) return true;
  if (!state.groups.some((g) => g.id === newParentId)) return false;
  if (isSelfOrAncestor(state, groupId, newParentId)) return false;
  return getGroupDepth(state, newParentId) + getGroupSubtreeHeight(state, groupId) <= MAX_PROJECT_GROUP_DEPTH;
};

/** Move a group (with its subtree) under a new parent; returns the state unchanged when the move is invalid. */
export const moveProjectGroup = (
  state: ProjectGroupState,
  groupId: string,
  newParentId: string | null
): ProjectGroupState => {
  if (!canMoveProjectGroup(state, groupId, newParentId)) return state;
  const order = nextSiblingOrder(state, newParentId, groupId);
  return {
    ...state,
    groups: state.groups.map((g) => (g.id === groupId ? { ...g, parentId: newParentId, order } : g)),
  };
};

export const toggleProjectGroupCollapsed = (state: ProjectGroupState, groupId: string): ProjectGroupState => {
  const collapsed = state.collapsedGroupIds.includes(groupId);
  return {
    ...state,
    collapsedGroupIds: collapsed
      ? state.collapsedGroupIds.filter((id) => id !== groupId)
      : [...state.collapsedGroupIds, groupId],
  };
};
