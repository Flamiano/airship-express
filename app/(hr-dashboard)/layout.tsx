'use client';

import { useHRAccess } from '@/app/(hr-dashboard)/hooks/HRAccess';
import Loader from '@/app/components/Loader';
import ToastProvider from '@/app/(hr-dashboard)/(dashboard)/payroll-benefits-dashboard/components/ui/Toast';
import { InactivityProvider } from '@/app/(hr-dashboard)/(sessionTimeout)/providers/InactivityProvider';
import { SESSION_INACTIVITY_MINUTES, SESSION_WARNING_SECONDS } from '@/lib/hr-dashboard/constants/session';
import { usePathname } from 'next/navigation';
import {
    WORKFORCE_INACTIVITY_MINUTES,
    WORKFORCE_PATH_PREFIX,
    WORKFORCE_WARNING_SECONDS,
} from '@/app/(hr-dashboard)/(dashboard)/workforce-management-dashboard/utils/session';

export default function HRDashboardLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    const { isLoading, isAuthorized } = useHRAccess();
    const pathname = usePathname() ?? '';
    // Workforce dashboard has its own, longer inactivity settings; all other HR dashboards keep the shared ones.
    const isWorkforce = pathname === WORKFORCE_PATH_PREFIX || pathname.startsWith(`${WORKFORCE_PATH_PREFIX}/`);

    if (isLoading) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <Loader />
            </div>
        );
    }

    if (!isAuthorized) {
        return null;
    }

    return (
        <ToastProvider position="top-right" maxToasts={5}>
            {/* key: restart the timer cleanly when moving between workforce and other dashboards */}
            <InactivityProvider
                key={isWorkforce ? 'workforce' : 'hr'}
                timeoutMinutes={isWorkforce ? WORKFORCE_INACTIVITY_MINUTES : SESSION_INACTIVITY_MINUTES}
                warningSeconds={isWorkforce ? WORKFORCE_WARNING_SECONDS : SESSION_WARNING_SECONDS}
            >
                {children}
            </InactivityProvider>
        </ToastProvider>
    );
}