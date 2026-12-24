import { api, type ChannelConnection } from '@/lib/api';

type Platform = ChannelConnection['platform'];

// Some installations connect Telegram and Instagram outside the generic channel list.
export async function connectedChannels() {
  const [accounts, instagram, telegram] = await Promise.allSettled([
    api.channels(),
    api.instagramStatus(),
    api.telegramStatus(),
  ]);
  const active: Platform[] =
    accounts.status === 'fulfilled'
      ? accounts.value.filter((c) => ['ACTIVE', 'CONNECTED'].includes(c.status)).map((c) => c.platform)
      : [];
  if (
    instagram.status === 'fulfilled' &&
    instagram.value.accountLinked &&
    instagram.value.account?.active &&
    !active.includes('INSTAGRAM')
  )
    active.push('INSTAGRAM');
  if (telegram.status === 'fulfilled' && telegram.value.active && !active.includes('TELEGRAM'))
    active.push('TELEGRAM');
  return { active, complete: [accounts, instagram, telegram].every((item) => item.status === 'fulfilled') };
}
