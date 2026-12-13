/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { ipcBridge } from '@/common';
import { getAgentUsage, getAllAgentUsage } from '@/process/services/agentUsage/agentUsageService';

/**
 * Register IPC providers for querying per-agent 5h / weekly usage quotas.
 */
export function initAgentUsageBridge(): void {
  ipcBridge.agentUsage.getUsage.provider(async ({ backend, forceRefresh }) => {
    return getAgentUsage(backend, Boolean(forceRefresh));
  });

  ipcBridge.agentUsage.getAllUsage.provider(async ({ backends, forceRefresh }) => {
    return getAllAgentUsage(backends, Boolean(forceRefresh));
  });
}
