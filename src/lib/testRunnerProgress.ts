import type { ApexTestRunResult, TestExecutionProgress } from './apexTypes';

export interface SuiteProgressMetrics {
  executionPercent: number;
  totalMethods: number;
  passedMethods: number;
  failedMethods: number;
  passRatePercent: number;
  averageCoveragePercent: number;
  meetsSalesforceDeployThreshold: boolean;
}

export function computeSuiteProgressMetrics(
  progress: TestExecutionProgress,
  results: ApexTestRunResult[]
): SuiteProgressMetrics {
  const executionPercent = progress.isRunning
    ? progress.totalClasses > 0
      ? Math.min(99, Math.round((progress.completedClasses / progress.totalClasses) * 100))
      : 0
    : results.length > 0
      ? 100
      : 0;

  const passedMethods = results.reduce((sum, r) => sum + r.passed, 0);
  const failedMethods = results.reduce((sum, r) => sum + r.failed, 0);
  const totalMethods = passedMethods + failedMethods;

  const passRatePercent =
    totalMethods > 0 ? Math.round((passedMethods / totalMethods) * 100) : 0;

  const averageCoveragePercent =
    results.length > 0
      ? Math.round(
          results.reduce((sum, r) => sum + r.coveragePercent, 0) / results.length
        )
      : 0;

  return {
    executionPercent,
    totalMethods,
    passedMethods,
    failedMethods,
    passRatePercent,
    averageCoveragePercent,
    meetsSalesforceDeployThreshold: averageCoveragePercent >= 75,
  };
}
