'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Spinner } from '@/components/ui';
export default function LegacySupportPage(){const router=useRouter();useEffect(()=>router.replace('/app/ticket'),[router]);return <div className="feature-empty"><Spinner/> در حال انتقال به تیکت‌ها…</div>}
