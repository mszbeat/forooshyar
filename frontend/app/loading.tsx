import { SkeletonRows } from '@/components/ui';

export default function Loading() {
  return (
    <div className="card route-loading" role="status" aria-label="در حال بارگذاری صفحه">
      <SkeletonRows rows={4} />
    </div>
  );
}
