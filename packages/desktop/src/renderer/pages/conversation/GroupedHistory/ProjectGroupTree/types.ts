/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type React from 'react';

/** Minimal shape of a project rendered by the project group tree. */
export type ProjectGroupTreeProject = {
  workspace: string;
  displayName: string;
};

/** Extra pieces the tree hands to `renderProject` for one project. */
export type ProjectRenderExtras = {
  /** Menu items (note editing + "move to group" submenu) to place inside the project's `Menu`. */
  menuItems: React.ReactNode;
  /** Handle a clicked menu key; returns true when the key belonged to these items. */
  onMenuItemClick: (key: string) => boolean;
  /** Header content: project name plus its optional note. */
  header: React.ReactNode;
};

export type ProjectGroupDragData = { type: 'project'; workspace: string } | { type: 'group'; groupId: string };

export type ProjectGroupDropData = { type: 'group'; groupId: string } | { type: 'root' };
