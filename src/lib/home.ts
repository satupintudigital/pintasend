import { getTenantDashboardOverview, type DashboardOverviewData } from "./dashboard";
import { getTenantQuota } from "./quota";
import type { DayTrend } from "./dashboard";

// Re-export everything from dashboard module for backward compatibility
export type { DashboardOverviewData };
export { getTenantDashboardOverview, getTenantQuota };
export type { DayTrend } from "./dashboard";
