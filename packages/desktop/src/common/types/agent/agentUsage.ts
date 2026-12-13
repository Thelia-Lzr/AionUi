/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

export type AgentUsageWindow = {
  id: string;
  label?: string;
  windowMinutes: number;
  usedPercent: number;
  resetsAt?: string;
  resetDescription?: string;
};

export type AgentUsagePoolLabelKey = 'gemini' | 'thirdParty' | 'default';

export type AgentUsagePool = {
  id: string;
  labelKey?: AgentUsagePoolLabelKey;
  label?: string;
  session5h?: AgentUsageWindow;
  weekly?: AgentUsageWindow;
};

export type AgentUsageSnapshot = {
  backend: string;
  provider: string;
  available: boolean;
  source?: string;
  accountEmail?: string;
  plan?: string;
  pools: AgentUsagePool[];
  updatedAt: number;
  error?: string;
};

export type GetAgentUsageParams = {
  backend: string;
  forceRefresh?: boolean;
};

export type GetAllAgentUsageParams = {
  backends: string[];
  forceRefresh?: boolean;
};

const THIRD_PARTY_MODEL_RE = /claude|gpt|o[134]/i;

/**
 * Convert a used percentage (0..100) into a clamped remaining percentage (0..100).
 */
export function getRemainingPercent(usedPercent: number): number {
  if (!Number.isFinite(usedPercent)) {
    return 0;
  }
  return Math.max(0, Math.min(100, 100 - usedPercent));
}

/**
 * Pick the quota pool matching the active model (for multi-pool providers such as Antigravity).
 */
export function selectAgentUsagePool(
  snapshot: AgentUsageSnapshot | null | undefined,
  currentModelId?: string
): AgentUsagePool | undefined {
  if (!snapshot?.pools.length) {
    return undefined;
  }

  if (snapshot.backend.toLowerCase() === 'antigravity' && snapshot.pools.length > 1) {
    const preferThirdParty = Boolean(currentModelId && THIRD_PARTY_MODEL_RE.test(currentModelId));
    const targetId = preferThirdParty ? '3p' : 'gemini';
    const matched = snapshot.pools.find((pool) => pool.id === targetId);
    if (matched) {
      return matched;
    }
  }

  return snapshot.pools[0];
}
