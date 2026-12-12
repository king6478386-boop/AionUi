/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from 'vitest';
import {
  MAX_PROJECT_GROUP_DEPTH,
  MAX_PROJECT_NOTE_LENGTH,
  PROJECT_GROUPS_VERSION,
  assignProjectToGroup,
  buildProjectGroupTree,
  canCreateProjectGroup,
  canMoveProjectGroup,
  createEmptyProjectGroupState,
  createProjectGroup,
  deleteProjectGroup,
  flattenProjectGroups,
  getGroupDepth,
  moveProjectGroup,
  normalizeProjectNote,
  parseProjectGroupState,
  renameProjectGroup,
  serializeProjectGroupState,
  setProjectNote,
  toggleProjectGroupCollapsed,
} from '@/renderer/pages/conversation/GroupedHistory/utils/projectGroupHelpers';
import type {
  ProjectGroup,
  ProjectGroupState,
} from '@/renderer/pages/conversation/GroupedHistory/utils/projectGroupHelpers';

type Project = { workspace: string; displayName: string };

const project = (workspace: string): Project => ({ workspace, displayName: workspace });

const group = (id: string, parentId: string | null = null, order = 0, name = id): ProjectGroup => ({
  id,
  name,
  parentId,
  order,
});

const stateWith = (groups: ProjectGroup[], assignments: Record<string, string> = {}): ProjectGroupState => ({
  ...createEmptyProjectGroupState(),
  groups,
  assignments,
});

const create = (state: ProjectGroupState, id: string, parentId: string | null = null): ProjectGroupState => {
  const result = createProjectGroup(state, { id, name: id, parentId });
  if (!result) throw new Error(`failed to create ${id}`);
  return result.state;
};

describe('buildProjectGroupTree', () => {
  it('puts child groups (by order) before projects (in given recency order) at every level', () => {
    const state = stateWith([group('b', null, 1), group('a', null, 0), group('a2', 'a', 1), group('a1', 'a', 0)], {
      '/p2': 'a',
      '/p3': 'a',
      '/p4': 'a1',
    });
    const tree = buildProjectGroupTree(state, [project('/p1'), project('/p2'), project('/p3'), project('/p4')]);

    expect(tree.roots.map((n) => n.group.id)).toEqual(['a', 'b']);
    expect(tree.roots[0].children.map((n) => n.group.id)).toEqual(['a1', 'a2']);
    expect(tree.roots[0].projects.map((p) => p.workspace)).toEqual(['/p2', '/p3']);
    expect(tree.roots[0].children[0].projects.map((p) => p.workspace)).toEqual(['/p4']);
    expect(tree.ungrouped.map((p) => p.workspace)).toEqual(['/p1']);
  });

  it('keeps empty groups and counts projects recursively', () => {
    const state = stateWith([group('a'), group('a1', 'a'), group('empty', null, 1)], { '/p1': 'a', '/p2': 'a1' });
    const tree = buildProjectGroupTree(state, [project('/p1'), project('/p2')]);

    expect(tree.roots.map((n) => [n.group.id, n.projectCount])).toEqual([
      ['a', 2],
      ['empty', 0],
    ]);
    expect(tree.roots[0].children[0].projectCount).toBe(1);
    expect(tree.roots[0].depth).toBe(1);
    expect(tree.roots[0].children[0].depth).toBe(2);
  });

  it('ignores assignments of projects that currently have no conversations, but keeps them in state', () => {
    const state = stateWith([group('a')], { '/gone': 'a' });
    const tree = buildProjectGroupTree(state, []);
    expect(tree.roots[0].projectCount).toBe(0);
    expect(state.assignments['/gone']).toBe('a');
  });

  it('treats projects assigned to unknown groups as ungrouped', () => {
    const tree = buildProjectGroupTree(stateWith([], { '/p1': 'missing' }), [project('/p1')]);
    expect(tree.ungrouped.map((p) => p.workspace)).toEqual(['/p1']);
  });
});

describe('createProjectGroup / renameProjectGroup', () => {
  it('appends new groups after existing siblings and trims names', () => {
    let state = create(createEmptyProjectGroupState(), 'a');
    const result = createProjectGroup(state, { id: 'b', name: '  Work  ', parentId: null });
    expect(result?.group).toEqual({ id: 'b', name: 'Work', parentId: null, order: 1 });
    state = result!.state;
    expect(renameProjectGroup(state, 'b', ' Home ').groups.find((g) => g.id === 'b')?.name).toBe('Home');
    expect(renameProjectGroup(state, 'b', '   ')).toBe(state);
  });

  it('rejects empty names, duplicate ids and unknown parents', () => {
    const state = create(createEmptyProjectGroupState(), 'a');
    expect(createProjectGroup(state, { id: 'x', name: '  ', parentId: null })).toBeNull();
    expect(createProjectGroup(state, { id: 'a', name: 'dup', parentId: null })).toBeNull();
    expect(createProjectGroup(state, { id: 'x', name: 'x', parentId: 'missing' })).toBeNull();
  });

  it(`limits nesting to ${MAX_PROJECT_GROUP_DEPTH} levels`, () => {
    let state = create(createEmptyProjectGroupState(), 'l1');
    state = create(state, 'l2', 'l1');
    state = create(state, 'l3', 'l2');
    expect(getGroupDepth(state, 'l3')).toBe(3);
    expect(canCreateProjectGroup(state, 'l2')).toBe(true);
    expect(canCreateProjectGroup(state, 'l3')).toBe(false);
    expect(createProjectGroup(state, { id: 'l4', name: 'l4', parentId: 'l3' })).toBeNull();
  });
});

describe('deleteProjectGroup', () => {
  it('moves child groups and projects up to the parent without losing any project', () => {
    const state = stateWith(
      [group('root'), group('sib1', 'root', 0), group('target', 'root', 1), group('sib2', 'root', 2)].concat([
        group('c1', 'target', 0),
        group('c2', 'target', 1),
      ]),
      { '/p1': 'target', '/p2': 'c1', '/p3': 'sib1' }
    );
    const next = deleteProjectGroup(toggleProjectGroupCollapsed(state, 'target'), 'target');

    expect(next.groups.some((g) => g.id === 'target')).toBe(false);
    expect(next.collapsedGroupIds).toEqual([]);
    expect(next.assignments).toEqual({ '/p1': 'root', '/p2': 'c1', '/p3': 'sib1' });
    // Promoted children take the deleted group's position among the new siblings.
    const tree = buildProjectGroupTree(next, []);
    expect(tree.roots[0].children.map((n) => n.group.id)).toEqual(['sib1', 'c1', 'c2', 'sib2']);
  });

  it('makes projects of a deleted root group ungrouped', () => {
    const next = deleteProjectGroup(stateWith([group('a'), group('a1', 'a')], { '/p1': 'a' }), 'a');
    expect(next.assignments).toEqual({});
    expect(next.groups).toEqual([group('a1', null, 0)]);
    expect(buildProjectGroupTree(next, [project('/p1')]).ungrouped).toHaveLength(1);
  });

  it('is a no-op for unknown groups', () => {
    const state = stateWith([group('a')]);
    expect(deleteProjectGroup(state, 'missing')).toBe(state);
  });
});

describe('assignProjectToGroup', () => {
  it('assigns, reassigns and removes projects', () => {
    let state = stateWith([group('a'), group('b')]);
    state = assignProjectToGroup(state, '/p1', 'a');
    expect(state.assignments).toEqual({ '/p1': 'a' });
    state = assignProjectToGroup(state, '/p1', 'b');
    expect(state.assignments).toEqual({ '/p1': 'b' });
    state = assignProjectToGroup(state, '/p1', null);
    expect(state.assignments).toEqual({});
  });

  it('ignores unknown groups and unchanged assignments', () => {
    const state = stateWith([group('a')], { '/p1': 'a' });
    expect(assignProjectToGroup(state, '/p1', 'missing')).toBe(state);
    expect(assignProjectToGroup(state, '/p1', 'a')).toBe(state);
  });
});

describe('moveProjectGroup', () => {
  const chain = () => stateWith([group('a'), group('b', 'a'), group('c', 'b'), group('x')]);

  it('prevents cycles', () => {
    const state = chain();
    expect(canMoveProjectGroup(state, 'a', 'a')).toBe(false);
    expect(canMoveProjectGroup(state, 'a', 'c')).toBe(false);
    expect(moveProjectGroup(state, 'a', 'b')).toBe(state);
  });

  it('respects the depth limit including the moved subtree', () => {
    const state = chain();
    // a(1) → b(2) → c(3): moving the 3-level subtree `a` under x would need depth 4.
    expect(canMoveProjectGroup(state, 'a', 'x')).toBe(false);
    // b has height 2 → under x (depth 1) reaches depth 3: allowed.
    expect(canMoveProjectGroup(state, 'b', 'x')).toBe(true);
    const moved = moveProjectGroup(state, 'b', 'x');
    expect(moved.groups.find((g) => g.id === 'b')?.parentId).toBe('x');
    expect(getGroupDepth(moved, 'c')).toBe(3);
  });

  it('moves groups to root and appends them after existing root groups', () => {
    const moved = moveProjectGroup(chain(), 'c', null);
    expect(moved.groups.find((g) => g.id === 'c')).toEqual({ id: 'c', name: 'c', parentId: null, order: 1 });
    expect(canMoveProjectGroup(moved, 'c', null)).toBe(false);
  });
});

describe('flattenProjectGroups', () => {
  it('lists groups in tree order with depths', () => {
    const state = stateWith([group('b', null, 1), group('a', null, 0), group('a1', 'a')]);
    expect(flattenProjectGroups(state).map(({ group: g, depth }) => [g.id, depth])).toEqual([
      ['a', 1],
      ['a1', 2],
      ['b', 1],
    ]);
  });
});

describe('parseProjectGroupState', () => {
  const raw = (value: unknown) => JSON.stringify({ version: PROJECT_GROUPS_VERSION, ...(value as object) });

  it('returns an empty state for missing, corrupted or unknown-version data', () => {
    const empty = createEmptyProjectGroupState();
    expect(parseProjectGroupState(null)).toEqual(empty);
    expect(parseProjectGroupState('{not json')).toEqual(empty);
    expect(parseProjectGroupState('[]')).toEqual(empty);
    expect(parseProjectGroupState(JSON.stringify({ version: 999, groups: [group('a')] }))).toEqual(empty);
  });

  it('round-trips serialized state', () => {
    const state = toggleProjectGroupCollapsed(stateWith([group('a'), group('b', 'a')], { '/p1': 'b' }), 'a');
    expect(parseProjectGroupState(serializeProjectGroupState(state))).toEqual(state);
  });

  it('drops invalid / duplicate groups and moves orphans to root', () => {
    const state = parseProjectGroupState(
      raw({
        groups: [group('a'), { id: 'a', name: 'dup' }, { name: 'no id' }, 42, group('orphan', 'missing'), { id: 'b' }],
      })
    );
    expect(state.groups.map((g) => [g.id, g.parentId])).toEqual([
      ['a', null],
      ['orphan', null],
      ['b', null],
    ]);
    expect(state.groups.find((g) => g.id === 'b')?.name).toBe('b');
  });

  it('breaks cycles so every group is reachable from the root', () => {
    const state = parseProjectGroupState(
      raw({ groups: [group('a', 'b'), group('b', 'a'), group('c', 'c'), group('d', 'a')] })
    );
    const tree = buildProjectGroupTree(state, []);
    expect(flattenProjectGroups(state)).toHaveLength(4);
    expect(tree.roots.map((n) => n.group.id).toSorted()).toEqual(['a', 'c']);
    expect(state.groups.find((g) => g.id === 'd')?.parentId).toBe('a');
  });

  it('flattens over-deep nesting', () => {
    const state = parseProjectGroupState(
      raw({ groups: [group('l1'), group('l2', 'l1'), group('l3', 'l2'), group('l4', 'l3'), group('l5', 'l4')] })
    );
    for (const g of state.groups) {
      expect(getGroupDepth(state, g.id)).toBeLessThanOrEqual(MAX_PROJECT_GROUP_DEPTH);
    }
    expect(flattenProjectGroups(state)).toHaveLength(5);
  });

  it('drops assignments and collapsed ids pointing to missing groups', () => {
    const state = parseProjectGroupState(
      raw({
        groups: [group('a')],
        assignments: { '/p1': 'a', '/p2': 'missing', '/p3': 7 },
        collapsedGroupIds: ['a', 'missing', 3, 'a'],
      })
    );
    expect(state.assignments).toEqual({ '/p1': 'a' });
    expect(state.collapsedGroupIds).toEqual(['a']);
  });
});

describe('project notes', () => {
  it('normalizes whitespace and clamps length', () => {
    expect(normalizeProjectNote('  a \n\t b  ')).toBe('a b');
    expect(Array.from(normalizeProjectNote('笔'.repeat(MAX_PROJECT_NOTE_LENGTH + 20)))).toHaveLength(
      MAX_PROJECT_NOTE_LENGTH
    );
  });

  it('sets, replaces and clears notes without touching groups', () => {
    const base = stateWith([group('a')], { '/p1': 'a' });
    let state = setProjectNote(base, '/p1', ' Sidebar fork ');
    expect(state.notes).toEqual({ '/p1': 'Sidebar fork' });
    expect(state.groups).toBe(base.groups);
    expect(setProjectNote(state, '/p1', 'Sidebar fork')).toBe(state);
    state = setProjectNote(state, '/p1', 'Other');
    expect(state.notes).toEqual({ '/p1': 'Other' });
    state = setProjectNote(state, '/p1', '   ');
    expect(state.notes).toEqual({});
  });

  it('keeps notes when the project is in a deleted group', () => {
    const state = setProjectNote(stateWith([group('a')], { '/p1': 'a' }), '/p1', 'note');
    expect(deleteProjectGroup(state, 'a').notes).toEqual({ '/p1': 'note' });
  });

  it('parses notes leniently and accepts older data without notes', () => {
    const parsed = parseProjectGroupState(
      JSON.stringify({ version: PROJECT_GROUPS_VERSION, notes: { '/p1': ' ok ', '/p2': '', '/p3': 5 } })
    );
    expect(parsed.notes).toEqual({ '/p1': 'ok' });
    expect(parseProjectGroupState(JSON.stringify({ version: PROJECT_GROUPS_VERSION, groups: [] })).notes).toEqual({});
  });
});
