export interface AppVersionInfo {
  version: string;
  commit: string;
  buildTime: string;
  label: string;
  tooltip: string;
}

export function buildVersionInfo(
  version: string,
  commit: string,
  buildTime: string,
): AppVersionInfo {
  const cleanVersion = version.trim() || '1.0.0-dev';
  const cleanCommit = commit.trim();
  const cleanBuildTime = buildTime.trim() || 'lokal';

  const label = cleanCommit
    ? `v${cleanVersion} · ${cleanCommit}`
    : `v${cleanVersion}`;
  const tooltip = `Fahrschulen RoutePilot v${cleanVersion}${
    cleanCommit ? ` · Build ${cleanCommit}` : ''
  } · Stand: ${cleanBuildTime}`;

  return {
    version: cleanVersion,
    commit: cleanCommit,
    buildTime: cleanBuildTime,
    label,
    tooltip,
  };
}

export const APP_VERSION_INFO: AppVersionInfo = buildVersionInfo(
  typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0-dev',
  typeof __APP_COMMIT__ !== 'undefined' ? __APP_COMMIT__ : 'dev',
  typeof __APP_BUILD_TIME__ !== 'undefined' ? __APP_BUILD_TIME__ : 'lokal',
);
