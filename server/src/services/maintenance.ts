export type MaintenanceOperation = 'restore' | 'test_restore' | null;

export interface MaintenanceState {
  active: boolean;
  operation: MaintenanceOperation;
  reason: string;
  startedAt: string | null;
}

const state: MaintenanceState = {
  active: false,
  operation: null,
  reason: '',
  startedAt: null,
};

export function getMaintenanceState(): MaintenanceState {
  return { ...state };
}

export function enterMaintenanceMode(
  operation: Exclude<MaintenanceOperation, null>,
  reason: string,
): void {
  state.active = true;
  state.operation = operation;
  state.reason = reason;
  state.startedAt = new Date().toISOString();
}

export function exitMaintenanceMode(): void {
  state.active = false;
  state.operation = null;
  state.reason = '';
  state.startedAt = null;
}

export async function withMaintenanceMode<T>(
  operation: Exclude<MaintenanceOperation, null>,
  reason: string,
  fn: () => Promise<T>,
): Promise<T> {
  enterMaintenanceMode(operation, reason);
  try {
    return await fn();
  } finally {
    exitMaintenanceMode();
  }
}
