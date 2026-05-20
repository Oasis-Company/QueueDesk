export type SlaLevel = 'ok' | 'warning' | 'danger' | 'breached';

export interface SlaClockState {
  level: SlaLevel;
  remainingSeconds: number;
  elapsedSeconds: number;
  targetSeconds: number;
  consumptionPercent: number;
  isBreached: boolean;
  formattedRemaining: string;
  formattedElapsed: string;
}

export interface SlaCalculationInput {
  createdAt: Date;
  targetSeconds: number;
  currentTime?: Date;
}

export function calculateSlaLevel(
  remainingSeconds: number,
  targetSeconds: number
): SlaLevel {
  if (targetSeconds <= 0) {
    return 'ok';
  }

  const consumedSeconds = targetSeconds - remainingSeconds;
  const consumptionPercent = (consumedSeconds / targetSeconds) * 100;

  if (consumptionPercent < 50) {
    return 'ok';
  } else if (consumptionPercent < 75) {
    return 'warning';
  } else if (consumptionPercent < 100) {
    return 'danger';
  } else {
    return 'breached';
  }
}

export function formatDuration(seconds: number): string {
  const absSeconds = Math.abs(seconds);
  const sign = seconds < 0 ? '-' : '';

  if (absSeconds < 60) {
    return `${sign}${Math.floor(absSeconds)}s`;
  }

  const hours = Math.floor(absSeconds / 3600);
  const minutes = Math.floor((absSeconds % 3600) / 60);
  const secs = Math.floor(absSeconds % 60);

  if (hours > 0) {
    if (minutes > 0) {
      return `${sign}${hours}h ${minutes}m`;
    }
    return `${sign}${hours}h`;
  }

  if (secs > 0) {
    return `${sign}${minutes}m ${secs}s`;
  }
  return `${sign}${minutes}m`;
}

export function calculateSlaClockState(input: SlaCalculationInput): SlaClockState {
  const currentTime = input.currentTime ?? new Date();
  const elapsedMs = currentTime.getTime() - input.createdAt.getTime();
  const elapsedSeconds = Math.floor(elapsedMs / 1000);
  const remainingSeconds = input.targetSeconds - elapsedSeconds;

  const level = calculateSlaLevel(remainingSeconds, input.targetSeconds);
  const consumptionPercent = input.targetSeconds > 0
    ? Math.min((elapsedSeconds / input.targetSeconds) * 100, 100)
    : 0;
  const isBreached = remainingSeconds <= 0;

  return {
    level,
    remainingSeconds,
    elapsedSeconds,
    targetSeconds: input.targetSeconds,
    consumptionPercent,
    isBreached,
    formattedRemaining: formatDuration(remainingSeconds),
    formattedElapsed: formatDuration(elapsedSeconds),
  };
}

export function formatSlaClockState(clock: SlaClockState): {
  status: string;
  badgeColor: 'green' | 'yellow' | 'orange' | 'red';
  timeDisplay: string;
} {
  const statusMap: Record<SlaLevel, { label: string; color: 'green' | 'yellow' | 'orange' | 'red' }> = {
    ok: { label: 'On Track', color: 'green' },
    warning: { label: 'Warning', color: 'yellow' },
    danger: { label: 'At Risk', color: 'orange' },
    breached: { label: 'Breached', color: 'red' },
  };

  const { label, color } = statusMap[clock.level];

  let timeDisplay: string;
  if (clock.isBreached) {
    timeDisplay = `+${formatDuration(Math.abs(clock.remainingSeconds))}`;
  } else {
    timeDisplay = formatDuration(clock.remainingSeconds);
  }

  return {
    status: label,
    badgeColor: color,
    timeDisplay,
  };
}

export function getSlaDeadline(
  createdAt: Date,
  targetSeconds: number
): Date {
  return new Date(createdAt.getTime() + targetSeconds * 1000);
}

export function isSlaBreached(
  createdAt: Date,
  targetSeconds: number,
  currentTime?: Date
): boolean {
  const now = currentTime ?? new Date();
  const deadline = getSlaDeadline(createdAt, targetSeconds);
  return now > deadline;
}

export function getTimeUntilSlaBreach(
  createdAt: Date,
  targetSeconds: number,
  currentTime?: Date
): number {
  const now = currentTime ?? new Date();
  const deadline = getSlaDeadline(createdAt, targetSeconds);
  return Math.floor((deadline.getTime() - now.getTime()) / 1000);
}
