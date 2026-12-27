import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Every file talks to the same database, so run them one after another.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
    env: {
      NODE_ENV: 'test',
      // High limits so ordinary tests never trip them; rate-limit.test.ts lowers its own.
      AUTH_RATE_LIMIT_MAX: '1000',
      API_RATE_LIMIT_MAX: '10000',
      CHECKOUT_RATE_LIMIT_MAX: '1000',
      // Fake values: test/helpers.ts replaces the Paystack and Resend clients, so these never leave the process.
      PAYSTACK_SECRET_KEY: 'sk_test_ci_fake_key',
      PAYSTACK_WEBHOOK_SECRET: 'whsec_ci_fake_secret',
      RESEND_API_KEY: 're_ci_fake_key',
      EMAIL_FROM: 'Studio Test <orders@studio-test.local>',
      ADMIN_ORDER_EMAIL: 'shop-owner@studio-test.local',
      PUBLIC_SITE_URL: 'http://shop.studio-test.local',
      STANDARD_DELIVERY_FEE: '500',
      FREE_DELIVERY_THRESHOLD: '7500',
      NEXT_DAY_DELIVERY_FEE: '2000',
    },
  },
})
