import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { normalizePhone } from '../src/sms/sms.service';
import { localMobile } from '../src/common/local-input';
import { integer } from '../src/common/validation';
import { normalizeValue } from '../src/admin/settings.runtime';
import { AuthController } from '../src/auth/auth.controller';
import { SubscriptionsController } from '../src/subscriptions/subscriptions.controller';
import { CartService } from '../src/orders/cart.service';
import { AdminService } from '../src/admin/admin.service';

test('OTP and checkout accept localized input without truncation or changing credentials', () => {
  for (const value of [' ۰۹۱۲ ٣٤٥ ۶۷۸۹ ', '0098 912-345-6789', '+98 (0) 912 345 6789', '۹۱۲۳۴۵۶۷۸۹']) {
    assert.equal(localMobile(value), '09123456789');
    assert.equal(normalizePhone(value), '+989123456789');
  }
  assert.equal(normalizeValue('AI_TEMPERATURE', ' ٠٫ ۳ '), '0.3');
  assert.equal(normalizeValue('AI_API_KEY', 'A١۳'), 'A١۳');
  const auth = new AuthController({ verifyOtp: (phone: string, code: string) => [phone, code] } as never);
  assert.deepEqual(auth.verifyOtp({ phone: '۰۹۱۲ ۳۴۵ ۶۷۸۹', code: ' ٠١٢ ۳۴۵ ' }), ['09123456789', '012345']);
  assert.throws(() => auth.verifyOtp({ phone: '02112345678', code: '123456' }));
  assert.throws(() => auth.verifyOtp({ phone: '09123456789', code: '1234567' }));
  const plans = new SubscriptionsController({ quote: (...args: unknown[]) => args } as never);
  const planId = '12345678-0000-4000-8000-000000000001';
  assert.deepEqual(plans.quote({ planId, months: ' ۳ ', extraInstagram: '٢' }), [planId, 3, 2, '', false]);
  assert.throws(() => plans.quote({ planId, months: '۱۹' }));
  assert.equal(integer.parse(' ۱۲٬۳۴۵ '), 12345);
  for (const value of ['', '۰،۰', '۳,۱', '۲e۵', null, false, '-1', '1.2', '2147483648'])
    assert.equal(integer.safeParse(value).success, false);
});

test('cart checks all item quantities in a single shop-scoped lookup', async () => {
  let queries = 0;
  const cart = new CartService({
    variant: {
      findMany: async ({ where }: any) => {
        queries++;
        assert.equal(where.shopId, 'one');
        assert.equal(where.product.active, true);
        return ['x', 'y'].map((id) => ({ id, active: true, stock: 2 }));
      },
    },
  } as never);
  const item = { variantId: 'x', quantity: 2 };
  await cart.validate('one', [item, { variantId: 'y', quantity: 1 }]);
  assert.equal(queries, 1);
  await assert.rejects(cart.validate('one', [item, item]), /کافی/);
  await assert.rejects(cart.validate('one', [{ variantId: 'other', quantity: 1 }]), /موجود نیست/);
});

test('overlapping admin cold loads share one build and recover after errors', async () => {
  const service = Object.create(AdminService.prototype);
  let queries = 0;
  service.buildOverview = async () => {
    if (++queries === 1) throw new Error('test');
    return { ok: true };
  };
  await assert.rejects(service.overview());
  const [a, b] = await Promise.all([service.overview(), service.overview()]);
  assert.equal(a, b);
  assert.equal(queries, 2);
});
