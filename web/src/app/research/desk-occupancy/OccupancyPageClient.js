'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { FaArrowLeft } from 'react-icons/fa';
import {
  performClientSignOut,
  subscribeToAuthSync,
} from '@/lib/auth/clientSignOut';
import InstituteOccupancyView from '@/components/laboratory/desk-reservations/InstituteOccupancyView';

export default function OccupancyPageClient({
  viewerName = 'Authenticated Member',
  viewerEmail = '',
}) {
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    return subscribeToAuthSync({
      getCurrentEmail: () => viewerEmail,
      onSignedOut: () => {
        if (typeof window !== 'undefined') {
          window.location.replace('/');
        }
      },
      onSessionChanged: () => {
        if (typeof window !== 'undefined') {
          window.location.reload();
        }
      },
    });
  }, [viewerEmail]);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    await performClientSignOut({ redirectTo: '/' });
  };

  const handleRequireSignIn = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.location.replace('/login?returnTo=%2Fresearch%2Fdesk-occupancy');
    }
  }, []);

  return (
    <div className="min-h-screen bg-gray-50/50 py-4 dark:bg-gray-950 sm:py-10">
      <div className="mx-auto max-w-6xl space-y-4 px-3 sm:space-y-6 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <Link
            href="/research/laboratories"
            className="inline-flex min-h-[36px] items-center gap-1.5 sm:gap-2 text-xs sm:text-sm font-bold text-primary-600 hover:text-primary-700 dark:text-sky-400 dark:hover:text-sky-300"
          >
            <FaArrowLeft className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
            <span>Back to Laboratories</span>
          </Link>

          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <div className="min-w-0 text-right">
              <p className="truncate max-w-[140px] sm:max-w-none text-xs font-extrabold text-gray-900 dark:text-white">
                {viewerName}
              </p>
            </div>
            <button
              type="button"
              disabled={signingOut}
              onClick={handleSignOut}
              className="btn-secondary btn-sm shrink-0 text-xs font-bold"
            >
              {signingOut ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </div>

        <InstituteOccupancyView onRequireSignIn={handleRequireSignIn} />
      </div>
    </div>
  );
}
