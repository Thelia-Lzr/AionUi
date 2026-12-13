/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { Button, Popover } from '@arco-design/web-react';
import { Refresh } from '@icon-park/react';
import React, { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  getRemainingPercent,
  selectAgentUsagePool,
  type AgentUsagePool,
  type AgentUsageWindow,
} from '@/common/types/agent/agentUsage';
import { useAgentUsage } from '@/renderer/hooks/agent/useAgentUsage';

export type AgentUsageBadgeProps = {
  backend?: string;
  currentModelId?: string;
  conversationId?: string;
  variant?: 'sendbox' | 'header' | 'card';
  className?: string;
};

function formatCountdown(resetsAt?: string): string | null {
  if (!resetsAt) {
    return null;
  }
  const targetMs = Date.parse(resetsAt);
  if (Number.isNaN(targetMs)) {
    return null;
  }
  const diffMs = targetMs - Date.now();
  if (diffMs <= 0) {
    return '0m';
  }
  const totalMinutes = Math.ceil(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  return `${minutes}m`;
}

function getRemainingToneClass(remainingPercent: number): string {
  if (remainingPercent <= 10) {
    return 'text-danger';
  }
  if (remainingPercent <= 25) {
    return 'text-warning';
  }
  return 'text-t-secondary';
}

function getRemainingBarFillClass(remainingPercent: number): string {
  if (remainingPercent <= 10) {
    return 'bg-danger';
  }
  if (remainingPercent <= 25) {
    return 'bg-warning';
  }
  return 'bg-primary';
}

function formatRoundedPercent(value: number): string {
  return `${Math.round(value)}%`;
}

const AgentUsageBadge: React.FC<AgentUsageBadgeProps> = ({
  backend,
  currentModelId,
  conversationId,
  variant = 'sendbox',
  className = '',
}) => {
  const { t } = useTranslation();
  const { usage, refresh } = useAgentUsage(backend, conversationId);
  const [refreshing, setRefreshing] = useState(false);

  const activePool = useMemo(() => selectAgentUsagePool(usage, currentModelId), [usage, currentModelId]);

  const handleRefresh = useCallback(
    async (event: React.MouseEvent | Event) => {
      event.stopPropagation();
      if (refreshing) {
        return;
      }
      setRefreshing(true);
      try {
        await refresh();
      } finally {
        setRefreshing(false);
      }
    },
    [refresh, refreshing]
  );

  if (!usage || !usage.available || !activePool || (!activePool.session5h && !activePool.weekly)) {
    return null;
  }

  const remaining5h = activePool.session5h ? getRemainingPercent(activePool.session5h.usedPercent) : undefined;
  const remainingWeekly = activePool.weekly ? getRemainingPercent(activePool.weekly.usedPercent) : undefined;

  const summaryParts: string[] = [];
  if (remaining5h !== undefined) {
    summaryParts.push(`${t('agent.usage.short5h')} ${formatRoundedPercent(remaining5h)}`);
  }
  if (remainingWeekly !== undefined) {
    summaryParts.push(`${t('agent.usage.shortWeekly')} ${formatRoundedPercent(remainingWeekly)}`);
  }

  const remainingValues = [remaining5h, remainingWeekly].filter((value): value is number => value !== undefined);
  const minRemaining = remainingValues.length > 0 ? Math.min(...remainingValues) : 100;
  const toneClass = getRemainingToneClass(minRemaining);

  const resolvePoolTitle = (pool: AgentUsagePool): string => {
    if (pool.labelKey === 'gemini') {
      return t('agent.usage.poolGemini');
    }
    if (pool.labelKey === 'thirdParty') {
      return t('agent.usage.poolThirdParty');
    }
    return pool.label ?? t('agent.usage.poolDefault');
  };

  const renderWindowRow = (win: AgentUsageWindow, title: string) => {
    const countdown = formatCountdown(win.resetsAt);
    const resetLabel = countdown ? t('agent.usage.resetsIn', { time: countdown }) : null;
    const remainingPercent = getRemainingPercent(win.usedPercent);

    return (
      <div key={win.id} className='flex flex-col gap-4px'>
        <div className='flex items-center justify-between gap-12px'>
          <span className='text-12px text-t-secondary'>{title}</span>
          <span className={`text-12px font-medium tabular-nums ${getRemainingToneClass(remainingPercent)}`}>
            {formatRoundedPercent(remainingPercent)}
          </span>
        </div>
        <div className='h-6px w-full overflow-hidden rounded-full bg-fill-3'>
          <div
            className={`h-full rounded-full transition-all duration-300 ${getRemainingBarFillClass(remainingPercent)}`}
            style={{
              width: `${remainingPercent}%`,
              minWidth: remainingPercent > 0 ? '2px' : undefined,
            }}
          />
        </div>
        {resetLabel && <div className='text-11px text-t-tertiary'>{resetLabel}</div>}
      </div>
    );
  };

  const metaParts = [usage.plan?.toUpperCase(), usage.accountEmail].filter((item): item is string => Boolean(item));

  const popoverContent = (
    <div
      className='min-w-220px max-w-280px p-4px text-12px'
      onClick={(event) => {
        event.stopPropagation();
      }}
    >
      <div className='mb-8px flex items-center justify-between gap-8px'>
        <div className='min-w-0'>
          <div className='text-13px font-medium text-t-primary'>{t('agent.usage.title')}</div>
          {metaParts.length > 0 && <div className='truncate text-11px text-t-tertiary'>{metaParts.join(' · ')}</div>}
        </div>
        <Button
          type='text'
          size='mini'
          loading={refreshing}
          icon={<Refresh theme='outline' size='13' />}
          aria-label={t('agent.usage.refresh')}
          onClick={(event) => {
            void handleRefresh(event);
          }}
        />
      </div>
      <div className='flex flex-col gap-10px'>
        {usage.pools.map((pool) => (
          <div key={pool.id} className='flex flex-col gap-8px'>
            {usage.pools.length > 1 && (
              <div className='text-11px font-medium text-t-tertiary'>{resolvePoolTitle(pool)}</div>
            )}
            {pool.session5h && renderWindowRow(pool.session5h, t('agent.usage.session5h'))}
            {pool.weekly && renderWindowRow(pool.weekly, t('agent.usage.weekly'))}
          </div>
        ))}
      </div>
    </div>
  );

  const variantClasses =
    variant === 'card'
      ? '!h-22px !px-8px !rounded-6px bg-fill-2 hover:bg-fill-3 !text-11px'
      : variant === 'header'
        ? '!h-28px !px-10px !rounded-full bg-fill-1 hover:bg-fill-2 !text-12px'
        : '!h-28px !px-10px !rounded-full bg-fill-1 hover:bg-fill-2 !text-12px';

  return (
    <Popover content={popoverContent} position={variant === 'sendbox' ? 'top' : 'bottom'} trigger='hover'>
      <Button
        data-testid={`agent-usage-badge-${variant}`}
        type='text'
        size='mini'
        onClick={(event) => {
          event.stopPropagation();
        }}
        className={`!inline-flex !items-center !gap-4px !font-normal tabular-nums whitespace-nowrap flex-shrink-0 ${variantClasses} ${toneClass} ${className}`}
      >
        <span>{summaryParts.join(' · ')}</span>
      </Button>
    </Popover>
  );
};

export default AgentUsageBadge;
