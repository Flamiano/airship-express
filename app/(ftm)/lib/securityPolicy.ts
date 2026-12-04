export const SECURITY_POLICY_OPTIONS = {
  maxUsersPerDevice: [1, 2, 3, 5, 10],
  sessionTimeoutMinutes: [3, 4, 5, 10, 15, 30],
  lockoutThreshold: [3, 4, 5, 6, 8, 10],
  lockoutDurationMinutes: [5, 10, 15, 30, 45, 60],
} as const;

export type SecurityPolicyKey = keyof typeof SECURITY_POLICY_OPTIONS;

export function parseSecurityPolicy(config: Record<string, unknown>) {
  const result: Partial<Record<SecurityPolicyKey, number>> = {};
  for (const key of Object.keys(SECURITY_POLICY_OPTIONS) as SecurityPolicyKey[]) {
    if (typeof config[key] !== "string" && typeof config[key] !== "number") continue;
    const value = Number(config[key]);
    if ((SECURITY_POLICY_OPTIONS[key] as readonly number[]).includes(value)) result[key] = value;
  }
  return result;
}
