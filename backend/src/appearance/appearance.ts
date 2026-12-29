import { BadRequestException, Body, Controller, Get, Injectable, Put, Req, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../database/prisma.service';
import { AdminGuard } from '../admin/admin.guard';
import { AuditService } from '../logging/audit.service';

const color = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .transform((v) => v.toLowerCase());
const theme = z
  .object({ background: color, surface: color, text: color, primary: color, accent: color, highlight: color })
  .strict();
const pair = z.object({ dark: theme, light: theme }).strict();
const collection = z
  .object({
    selected: z.enum(['petrol', 'jade', 'amber', 'coral']),
    presets: z.object({ petrol: pair, jade: pair, amber: pair, coral: pair }).strict(),
  })
  .strict();
// Keep the active pair at the top level for clients that predate preset selection.
// Always derive it from the collection so a conflicting copy cannot go live.
export const appearanceSchema = z.union([
  pair,
  collection
    .extend({ dark: theme.optional(), light: theme.optional() })
    .transform((data) => ({ ...data, ...data.presets[data.selected] })),
]);
export type Appearance = z.infer<typeof appearanceSchema>;
const KEY = 'SITE_APPEARANCE';
function luminance(hex: string) {
  const values = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
}
export function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
export function parseAppearance(input: unknown): Appearance {
  const parsed = appearanceSchema.safeParse(input);
  if (!parsed.success) throw new BadRequestException('رنگ‌ها باید به‌صورت کد هگز شش رقمی معتبر باشند.');
  const pairs = 'presets' in parsed.data ? Object.values(parsed.data.presets) : [parsed.data];
  for (const palette of pairs)
    for (const name of ['dark', 'light'] as const) {
      const t = palette[name];
      if (contrast(t.text, t.background) < 4.5 || contrast(t.text, t.surface) < 4.5)
        throw new BadRequestException('رنگ متن و پس‌زمینه یا کارت کنتراست کافی ندارند.');
      if (
        contrast(t.accent, t.background) < 4.5 ||
        contrast(t.accent, t.surface) < 4.5 ||
        contrast(t.highlight, t.background) < 4.5 ||
        contrast(t.highlight, t.surface) < 4.5
      )
        throw new BadRequestException('رنگ تأکیدی یا ویژه باید از پس‌زمینه و کارت قابل تشخیص باشد.');
    }
  return parsed.data;
}
@Injectable()
export class AppearanceService {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
  ) {}
  async get() {
    const row = await this.db.appSetting.findUnique({ where: { key: KEY } });
    if (!row) return { palette: null };
    try {
      return { palette: parseAppearance(JSON.parse(row.value)) };
    } catch {
      return { palette: null };
    }
  }
  async save(body: unknown, adminId: string) {
    const palette = parseAppearance(body);
    const value = JSON.stringify(palette);
    await this.db.appSetting.upsert({
      where: { key: KEY },
      create: { key: KEY, value, updatedBy: adminId },
      update: { value, updatedBy: adminId },
    });
    this.audit.record({
      action: 'admin.appearance.update',
      userId: adminId,
      meta: { themes: ['dark', 'light'], preset: 'selected' in palette ? palette.selected : 'legacy' },
    });
    return { palette };
  }
}
@Controller('appearance')
export class PublicAppearanceController {
  constructor(private readonly appearance: AppearanceService) {}
  @Get() get() {
    return this.appearance.get();
  }
}
@Controller('admin/appearance')
@UseGuards(AdminGuard)
export class AdminAppearanceController {
  constructor(private readonly appearance: AppearanceService) {}
  @Get() get() {
    return this.appearance.get();
  }
  @Put() save(@Body() body: unknown, @Req() req: { admin: { id: string } }) {
    return this.appearance.save(body, req.admin.id);
  }
}
