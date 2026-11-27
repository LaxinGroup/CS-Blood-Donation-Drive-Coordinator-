import type { User } from '@/lib/api';

/** Landing page for each role after sign-in. */
export function homePathFor(role: User['role']): string {
    if (role === 'COORDINATOR') return '/coordinator';
    if (role === 'STAFF') return '/staff';
    if (role === 'ADMIN') return '/admin';
    return '/donor';
}

/** The name of each role's own page, as the navbar shows it. */
export function portalLabelFor(role: User['role']): string {
    if (role === 'COORDINATOR') return 'Coordinator';
    if (role === 'STAFF') return 'Check-in desk';
    if (role === 'ADMIN') return 'Admin';
    return 'Donor portal';
}
