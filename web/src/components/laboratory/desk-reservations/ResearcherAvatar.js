'use client';

import { useState } from 'react';
import { getInitials } from './deskLogic';

const AVATAR_GRADIENTS = [
  'from-blue-600 to-indigo-600 text-white',
  'from-indigo-600 to-violet-600 text-white',
  'from-sky-600 to-blue-700 text-white',
  'from-teal-600 to-emerald-700 text-white',
  'from-cyan-600 to-blue-700 text-white',
  'from-slate-600 to-slate-800 text-white',
];

function pickGradient(name) {
  const s = String(name || '');
  let hash = 0;
  for (let i = 0; i < s.length; i += 1) {
    hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  }
  return AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length];
}

const SIZE_CLASSES = {
  xs: 'h-5 w-5 text-[9px]',
  sm: 'h-7 w-7 text-[10.5px]',
  md: 'h-9 w-9 text-xs',
  lg: 'h-11 w-11 text-sm',
  xl: 'h-14 w-14 text-base',
  '2xl': 'h-16 w-16 text-lg',
  deskSingle:
    'h-9 w-9 text-[11px] sm:h-12 sm:w-12 sm:text-sm lg:h-14 lg:w-14 lg:text-base',
  deskSingleHorizontal:
    'h-8 w-8 text-[10.5px] sm:h-11 sm:w-11 sm:text-sm lg:h-12 lg:w-12 lg:text-base',
  deskSplit:
    'h-7 w-7 text-[9.5px] sm:h-8 sm:w-8 sm:text-xs lg:h-9 lg:w-9 lg:text-xs',
};

export default function ResearcherAvatar({
  name,
  avatarUrl,
  size = 'md',
  mine = false,
  className = '',
}) {
  const [failedUrl, setFailedUrl] = useState('');
  const rawUrl = typeof avatarUrl === 'string' ? avatarUrl.trim() : '';
  const cleanUrl =
    rawUrl &&
    !rawUrl.startsWith('//') &&
    (rawUrl.startsWith('/') || /^https?:\/\//i.test(rawUrl))
      ? rawUrl
      : '';
  const showImg = Boolean(cleanUrl && failedUrl !== cleanUrl);
  const sizeCls = SIZE_CLASSES[size] || SIZE_CLASSES.md;
  const ringCls = mine
    ? 'ring-2 ring-primary-500 dark:ring-sky-300 shadow-sm'
    : 'ring-2 ring-white/80 dark:ring-slate-300/35 shadow-sm';

  if (showImg) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={cleanUrl}
        alt={name ? `${name} portrait` : 'Researcher portrait'}
        loading="lazy"
        onError={() => setFailedUrl(cleanUrl)}
        className={`inline-block shrink-0 rounded-full object-cover bg-white dark:bg-slate-700 ${sizeCls} ${ringCls} ${className}`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br font-bold tracking-tight select-none ${pickGradient(name)} ${sizeCls} ${ringCls} ${className}`}
    >
      {getInitials(name)}
    </span>
  );
}
