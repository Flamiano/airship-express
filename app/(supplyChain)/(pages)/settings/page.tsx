import { Metadata } from 'next';
import { Suspense } from 'react';
import SettingsContentWrapper from './SettingsContentWrapper';
import { PageSkeleton } from '../../components/ui/SkeletonLoader';
import { SessionGuard } from '../../components/server/SessionGuard';

export const metadata: Metadata = {
    title: 'System Settings & Access Controls | Supply Chain Management',
    description: 'Configure user inactivity timers, auto-logout warnings, and role-based page permissions',
};

export default function SettingsPage() {
    return (
        <Suspense fallback={<PageSkeleton />}>
            <SessionGuard requiredRole={['Superadmin', 'Executive','Admin']}>
                <SettingsContentWrapper />
            </SessionGuard>
        </Suspense>
    );
}
