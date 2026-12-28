/// <reference types="jest" />

// "Starting at" price and per-phase prices (FOV-3600).
// All fixtures below are hand-written store product objects.

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  NativeModules: {},
  Text: 'Text',
}));
jest.mock('@iaptic/react-native-iap', () => ({}));

import { Platform } from 'react-native';
import * as IAP from '@iaptic/react-native-iap';
import { StoreProducts } from '../classes/StoreProducts';
import { IapticEvents } from '../classes/IapticEvents';
import { utils } from '../classes/Utils';
import { ProductPrice } from '../components/SubscriptionView/ProductPrice';
import { IapticOffer, IapticProduct, IapticProductDefinition } from '../types';

const definition: IapticProductDefinition = { id: 'premium', type: 'paid subscription' };

function load(os: 'ios' | 'android', sub: object): IapticProduct {
  (Platform as { OS: string }).OS = os;
  const store = new StoreProducts([definition], [sub as IAP.Subscription], [], new IapticEvents());
  return store.get('premium')!;
}

/** The text rendered by <ProductPrice>, flattened to a string. */
function renderPrice(product: IapticProduct): string {
  const flatten = (node: any): string =>
    node == null || typeof node === 'boolean' ? ''
      : typeof node === 'string' || typeof node === 'number' ? String(node)
        : Array.isArray(node) ? node.map(flatten).join('')
          : typeof node.type === 'function' ? flatten(node.type(node.props))
            : flatten(node.props?.children);
  return flatten(ProductPrice({ product }));
}

// --- iOS fixtures (shape of RNIapIos.getProductObject) ---

const iosBase = {
  platform: 'ios',
  productId: 'premium',
  type: 'subs',
  title: 'Premium',
  description: 'Premium access',
  price: '9.99',
  currency: 'USD',
  localizedPrice: '$9.99',
  subscriptionPeriodNumberIOS: '1',
  subscriptionPeriodUnitIOS: 'MONTH',
  introductoryPrice: '',
  introductoryPriceAsAmountIOS: '',
  introductoryPricePaymentModeIOS: '',
  introductoryPriceNumberOfPeriodsIOS: '',
  introductoryPriceSubscriptionPeriodIOS: '',
  discounts: [],
};

const iosFreeTrial = {
  ...iosBase,
  introductoryPrice: '$0.00',
  introductoryPriceAsAmountIOS: '0',
  introductoryPricePaymentModeIOS: 'FREETRIAL',
  introductoryPriceNumberOfPeriodsIOS: '1',
  introductoryPriceSubscriptionPeriodIOS: 'WEEK',
};

const iosPaidIntro = {
  ...iosBase,
  introductoryPrice: '$1.99',
  introductoryPriceAsAmountIOS: '1.99',
  introductoryPricePaymentModeIOS: 'PAYASYOUGO',
  introductoryPriceNumberOfPeriodsIOS: '3',
  introductoryPriceSubscriptionPeriodIOS: 'MONTH',
};

// --- Android fixtures (shape of Play Billing ProductDetails) ---

function phase(formattedPrice: string, micros: number, billingPeriod: string, recurrenceMode: number, billingCycleCount = 0) {
  return { formattedPrice, priceAmountMicros: String(micros), priceCurrencyCode: 'USD', billingPeriod, billingCycleCount, recurrenceMode };
}

function offer(basePlanId: string, offerId: string | null, phases: object[]) {
  return { basePlanId, offerId, offerToken: `token-${basePlanId}-${offerId}`, offerTags: [], pricingPhases: { pricingPhaseList: phases } };
}

function android(offers: object[]) {
  return {
    platform: 'android',
    productId: 'premium',
    title: 'Premium (Example App)',
    description: 'Premium access',
    name: 'Premium',
    subscriptionOfferDetails: offers,
  };
}

const androidMonthlyWithTrial = android([
  offer('monthly', null, [phase('$9.99', 9990000, 'P1M', 1)]),
  offer('monthly', 'trial', [phase('Free', 0, 'P1W', 2, 1), phase('$9.99', 9990000, 'P1M', 1)]),
]);

const androidWeeklyAndMonthly = android([
  offer('weekly', null, [phase('$4.99', 4990000, 'P1W', 1)]),
  offer('monthly', null, [phase('$14.99', 14990000, 'P1M', 1)]),
]);

describe('"starting at" price ignores trials and intro offers', () => {
  it('iOS: $9.99/month with a free trial', () => {
    const product = load('ios', iosFreeTrial);
    expect(product.offers).toHaveLength(2);
    expect(renderPrice(product)).toBe('starting at $9.99 per month');
  });

  it('iOS: $9.99/month with a $1.99 intro', () => {
    expect(renderPrice(load('ios', iosPaidIntro))).toBe('starting at $9.99 per month');
  });

  it('Android: $9.99/month with a free trial', () => {
    expect(renderPrice(load('android', androidMonthlyWithTrial))).toBe('starting at $9.99 per month');
  });
});

describe('monthly conversion of weekly and daily prices', () => {
  it('Android: $4.99/week next to $14.99/month starts at $14.99', () => {
    expect(renderPrice(load('android', androidWeeklyAndMonthly))).toBe('starting at $14.99 per month');
  });

  const single = (micros: number, billingPeriod: string): IapticOffer => ({
    id: 'x', platform: 'android' as any, productId: 'x', offerType: 'Subscription',
    pricingPhases: [{ price: '', priceMicros: micros, currency: 'USD', billingPeriod, recurrenceMode: 'INFINITE_RECURRING', paymentMode: 'PayAsYouGo' }],
  });

  it.each([
    ['P1M', 9990000, 9990000],
    ['P3M', 30000000, 10000000],
    ['P1Y', 120000000, 10000000],
    ['P1W', 3000000, 13000000],      // $3/week = $13/month (×52/12)
    ['P2W', 6000000, 13000000],
    ['P1D', 1200000, 36500000],      // $1.20/day = $36.50/month (×365/12)
  ])('%s at %i micros → %i micros/month', (period, micros, expected) => {
    expect(utils.monthlyPriceMicros(single(micros, period))).toBeCloseTo(expected, 0);
  });
});

describe('iOS full-price phase', () => {
  it.each([
    ['no intro', iosBase, 1],
    ['free trial', iosFreeTrial, 2],
    ['paid intro', iosPaidIntro, 2],
  ])('%s: amount and localized price come from the regular price', (_label, fixture, offerCount) => {
    const product = load('ios', fixture);
    expect(product.offers).toHaveLength(offerCount);
    for (const o of product.offers) {
      const full = o.pricingPhases[o.pricingPhases.length - 1];
      expect(full.priceMicros).toBe(9990000);
      expect(full.price).toBe('$9.99');
      expect(full.recurrenceMode).toBe('INFINITE_RECURRING');
    }
  });

  it('a plain plan renders with its currency symbol', () => {
    expect(renderPrice(load('ios', iosBase))).toBe('$9.99 every 1 month');
  });

  it('intro phase keeps the intro amount', () => {
    const intro = load('ios', iosPaidIntro).offers.find(o => o.id === 'introductory')!;
    expect(intro.pricingPhases[0].priceMicros).toBe(1990000);
    expect(intro.pricingPhases[0].price).toBe('$1.99');
  });
});
