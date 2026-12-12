/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { Menu } from '@arco-design/web-react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

import ProjectGroupTree from '@/renderer/pages/conversation/GroupedHistory/ProjectGroupTree';
import type { ProjectRenderExtras } from '@/renderer/pages/conversation/GroupedHistory/ProjectGroupTree';
import { PROJECT_GROUPS_STORAGE_KEY } from '@/renderer/pages/conversation/GroupedHistory/hooks/useProjectGroups';
import { parseProjectGroupState } from '@/renderer/pages/conversation/GroupedHistory/utils/projectGroupHelpers';

type Project = { workspace: string; displayName: string };

const PROJECTS: Project[] = [
  { workspace: '/w/alpha', displayName: 'alpha' },
  { workspace: '/w/beta', displayName: 'beta' },
  { workspace: '/w/gamma', displayName: 'gamma' },
];

const seed = (value: unknown) => localStorage.setItem(PROJECT_GROUPS_STORAGE_KEY, JSON.stringify(value));
const stored = () => parseProjectGroupState(localStorage.getItem(PROJECT_GROUPS_STORAGE_KEY));

const renderTree = (
  overrides: Partial<React.ComponentProps<typeof ProjectGroupTree<Project>>> = {},
  { withMenus = false }: { withMenus?: boolean } = {}
) => {
  const menus = new Map<string, ProjectRenderExtras>();
  const result = render(
    <ProjectGroupTree<Project>
      projects={PROJECTS}
      collapsed={false}
      sectionCollapsed={false}
      isMobile={false}
      dragDisabled={false}
      renderSectionLabel={(trailing) => (
        <div data-testid='section-label'>
          projects
          {trailing}
        </div>
      )}
      renderProject={(project, extras) => {
        menus.set(project.workspace, extras);
        return (
          <div data-testid='project'>
            {project.displayName}
            <div data-testid={`header-${project.displayName}`}>{extras.header}</div>
            {withMenus && <Menu data-testid={`menu-${project.displayName}`}>{extras.menuItems}</Menu>}
          </div>
        );
      }}
      {...overrides}
    />
  );
  return { ...result, menus };
};

const projectOrder = () => screen.queryAllByTestId('project').map((el) => el.firstChild?.textContent);

describe('ProjectGroupTree', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    localStorage.clear();
  });

  it('renders all projects ungrouped when there is no stored state', () => {
    renderTree();
    expect(projectOrder()).toEqual(['alpha', 'beta', 'gamma']);
    expect(screen.getByTestId('section-label')).toBeTruthy();
  });

  it('renders groups (with recursive counts) before ungrouped projects, including empty groups', () => {
    seed({
      version: 1,
      groups: [
        { id: 'g1', name: 'Work', parentId: null, order: 0 },
        { id: 'g2', name: 'Client', parentId: 'g1', order: 0 },
        { id: 'g3', name: 'Empty', parentId: null, order: 1 },
      ],
      assignments: { '/w/beta': 'g2', '/w/gamma': 'g1' },
      collapsedGroupIds: [],
    });
    const { container } = renderTree();

    expect(screen.getByText('Work')).toBeTruthy();
    expect(screen.getByText('Client')).toBeTruthy();
    expect(screen.getByText('Empty')).toBeTruthy();
    // Subgroup first, then the group's own projects, then root groups, then ungrouped projects.
    expect(projectOrder()).toEqual(['beta', 'gamma', 'alpha']);
    const text = container.textContent ?? '';
    expect(text.indexOf('Work2')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('Empty0')).toBeGreaterThan(text.indexOf('Work2'));
  });

  it('collapses a group on header click and persists the state', () => {
    seed({
      version: 1,
      groups: [{ id: 'g1', name: 'Work', parentId: null, order: 0 }],
      assignments: { '/w/beta': 'g1' },
      collapsedGroupIds: [],
    });
    renderTree();
    fireEvent.click(screen.getByText('Work'));
    expect(projectOrder()).toEqual(['alpha', 'gamma']);
    expect(stored().collapsedGroupIds).toEqual(['g1']);
  });

  it('hides group headers but shows every project when the sidebar is collapsed', () => {
    seed({
      version: 1,
      groups: [{ id: 'g1', name: 'Work', parentId: null, order: 0 }],
      assignments: { '/w/beta': 'g1' },
      collapsedGroupIds: ['g1'],
    });
    renderTree({ collapsed: true });
    expect(screen.queryByText('Work')).toBeNull();
    expect(screen.queryByTestId('section-label')).toBeNull();
    expect(projectOrder()).toEqual(['beta', 'alpha', 'gamma']);
  });

  it('creates a root group from the section "+" button', async () => {
    renderTree();
    fireEvent.click(screen.getByRole('button', { name: 'conversation.history.newProjectGroup' }));
    const input = await screen.findByPlaceholderText('conversation.history.projectGroupNamePlaceholder');
    fireEvent.change(input, { target: { value: '  Personal  ' } });
    fireEvent.click(screen.getByText('common.create'));
    await waitFor(() => expect(screen.getByText('Personal')).toBeTruthy());
    expect(stored().groups).toEqual([expect.objectContaining({ name: 'Personal', parentId: null })]);
  });

  it('moves projects into and out of groups via the move-to-group menu handler', () => {
    seed({
      version: 1,
      groups: [{ id: 'g1', name: 'Work', parentId: null, order: 0 }],
      assignments: {},
      collapsedGroupIds: [],
    });
    const { menus } = renderTree();
    expect(menus.get('/w/alpha')?.onMenuItemClick('archive')).toBe(false);

    act(() => {
      expect(menus.get('/w/gamma')?.onMenuItemClick('move-to-group:g1')).toBe(true);
    });
    expect(stored().assignments).toEqual({ '/w/gamma': 'g1' });
    expect(projectOrder()).toEqual(['gamma', 'alpha', 'beta']);

    act(() => {
      menus.get('/w/gamma')?.onMenuItemClick('move-to-group-remove');
    });
    expect(stored().assignments).toEqual({});
    expect(projectOrder()).toEqual(['alpha', 'beta', 'gamma']);
  });

  it('lists every group in the move-to-group submenu and offers removal only for grouped projects', () => {
    seed({
      version: 1,
      groups: [
        { id: 'g1', name: 'Work', parentId: null, order: 0 },
        { id: 'g2', name: 'Client', parentId: 'g1', order: 0 },
      ],
      assignments: { '/w/beta': 'g2' },
      collapsedGroupIds: [],
    });
    renderTree({}, { withMenus: true });
    const betaMenu = screen.getByTestId('menu-beta');
    const alphaMenu = screen.getByTestId('menu-alpha');
    expect(betaMenu.textContent).toContain('conversation.history.moveToProjectGroup');
    expect(betaMenu.textContent).toContain('Work');
    expect(betaMenu.textContent).toContain('Client');
    expect(betaMenu.textContent).toContain('conversation.history.newProjectGroupEllipsis');
    expect(betaMenu.textContent).toContain('conversation.history.removeFromProjectGroup');
    expect(alphaMenu.textContent).not.toContain('conversation.history.removeFromProjectGroup');
  });

  it('deletes a group after confirmation and moves its projects and subgroups up', async () => {
    seed({
      version: 1,
      groups: [
        { id: 'g1', name: 'Work', parentId: null, order: 0 },
        { id: 'g2', name: 'Client', parentId: 'g1', order: 0 },
      ],
      assignments: { '/w/beta': 'g1', '/w/gamma': 'g2' },
      collapsedGroupIds: [],
    });
    renderTree();
    fireEvent.click(screen.getAllByRole('button', { name: 'conversation.history.projectGroupActions' })[0]);
    fireEvent.click(await screen.findByText('conversation.history.deleteProjectGroup'));
    expect(await screen.findByText('conversation.history.deleteProjectGroupConfirm')).toBeTruthy();
    // Nothing changes before the user confirms.
    expect(stored().groups).toHaveLength(2);
    fireEvent.click(screen.getByText('common.delete'));

    await waitFor(() => expect(screen.queryByText('Work')).toBeNull());
    expect(stored().groups).toEqual([{ id: 'g2', name: 'Client', parentId: null, order: 0 }]);
    expect(stored().assignments).toEqual({ '/w/gamma': 'g2' });
    expect(projectOrder()).toEqual(['gamma', 'alpha', 'beta']);
  });

  it('shows a project note after the name and edits it from the project menu', async () => {
    seed({
      version: 1,
      groups: [],
      assignments: {},
      collapsedGroupIds: [],
      notes: { '/w/alpha': 'Sidebar fork' },
    });
    const { menus } = renderTree({}, { withMenus: true });
    expect(screen.getByTestId('header-alpha').textContent).toBe('alphaSidebar fork');
    expect(screen.getByTestId('header-beta').textContent).toBe('beta');
    expect(screen.getByTestId('menu-alpha').textContent).toContain('conversation.history.editProjectNote');
    expect(screen.getByTestId('menu-beta').textContent).toContain('conversation.history.addProjectNote');

    // Add a note to beta through the modal.
    act(() => {
      expect(menus.get('/w/beta')?.onMenuItemClick('edit-project-note')).toBe(true);
    });
    const input = await screen.findByPlaceholderText('conversation.history.projectNotePlaceholder');
    fireEvent.change(input, { target: { value: '  Game   server \n tools ' } });
    fireEvent.click(screen.getByText('conversation.history.saveName'));
    await waitFor(() => expect(screen.getByTestId('header-beta').textContent).toBe('betaGame server tools'));
    expect(stored().notes).toEqual({ '/w/alpha': 'Sidebar fork', '/w/beta': 'Game server tools' });

    // Clearing the input removes the note.
    act(() => {
      menus.get('/w/alpha')?.onMenuItemClick('edit-project-note');
    });
    const alphaInput = await screen.findByDisplayValue('Sidebar fork');
    fireEvent.change(alphaInput, { target: { value: '' } });
    fireEvent.click(screen.getByText('conversation.history.saveName'));
    await waitFor(() => expect(screen.getByTestId('header-alpha').textContent).toBe('alpha'));
    expect(stored().notes).toEqual({ '/w/beta': 'Game server tools' });
  });

  it('keeps rendering when stored data is corrupted', () => {
    localStorage.setItem(PROJECT_GROUPS_STORAGE_KEY, '{"version":1,"groups":[{"id":"a","parentId":"a"}');
    renderTree();
    expect(projectOrder()).toEqual(['alpha', 'beta', 'gamma']);
  });
});
