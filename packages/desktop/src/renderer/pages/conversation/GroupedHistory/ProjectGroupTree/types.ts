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

/** "Move to group" submenu for a project's action menu. */
export type MoveToGroupMenu = {
  /** A `Menu.SubMenu` element to place inside the project's `Menu`. */
  node: React.ReactNode;
  /** Handle a clicked menu key; returns true when the key belonged to this submenu. */
  onMenuItemClick: (key: string) => boolean;
};

export type ProjectGroupDragData = { type: 'project'; workspace: string } | { type: 'group'; groupId: string };

export type ProjectGroupDropData = { type: 'group'; groupId: string } | { type: 'root' };
