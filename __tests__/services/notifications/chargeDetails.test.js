import {
  PAIR_WINDOW_MS, createChargeDetails, isFacelessCharge, readDetailPayee,
} from '../../../app/services/notifications/chargeDetails';
import { itemRequiresCategory, parseBankNotification } from '../../../app/services/notifications/parseBankNotification';
import * as NotificationTemplatesDB from '../../../app/services/NotificationTemplatesDB';
import { __resetCustomTemplatesCache, reloadCustomTemplates } from '../../../app/services/notifications/customTemplates';
import { deriveFieldRule } from '../../../app/services/notifications/templateEngine';

jest.mock('../../../app/services/NotificationTemplatesDB');

const PKG = 'com.banqr.ameriabank';
const T0 = 1798876560000;
const MIN = 60 * 1000;

const debit = (amount, postTime, balance = '643,679.15') => ({
  title: 'АРКА транзакции',
  text: `DEBIT ACCOUNT | ${amount} AMD | 4000***4242, | AMERIABANK API GATE, AM | 02.01.2027 11:56 | BALANCE: ${balance} AMD`,
  packageName: PKG,
  postTime,
});
const autopay = (payee, amount, postTime) => ({
  title: 'Автоплатёж выполнен',
  text: `${payee} ${amount} AMD автоплатёж был успешно выполнен`,
  packageName: PKG,
  postTime,
});
const payeeOf = (window, charge) =>
  createChargeDetails(window).describe(charge, parseBankNotification(charge)).detailPayee ?? null;

const UCOM = 'Ucom (абонент: 10000001)';
const OVIO = 'Ovio (абонент: 0100002)';

beforeEach(() => {
  __resetCustomTemplatesCache();
});

describe('readDetailPayee', () => {
  const charge = { amount: '4000.00', currency: 'AMD' };
  it.each([
    ['the text before the amount', { text: `${UCOM} 4,000.00 AMD автоплатёж был успешно выполнен` }, UCOM],
    ['an account number right before the amount', { text: 'Ucom 10000001 4,000.00 AMD' }, 'Ucom 10000001'],
    ['a currency before the amount', { text: 'Ucom: AMD 4,000.00 paid' }, 'Ucom'],
    ['a symbol and grouping by spaces', { text: 'Ucom, 4\u00A0000 ֏ оплачено' }, 'Ucom'],
    ['the text after, when nothing is before', { text: '4,000.00 AMD | Ucom | OK' }, 'Ucom'],
    ['the title, when the text holds the amount alone', { title: 'Ucom', text: '4,000.00 AMD' }, 'Ucom'],
    ['the line the amount is on', { text: 'Done!\nUcom 4,000.00 AMD' }, 'Ucom'],
    ['another amount', { text: 'Ucom 4,500.00 AMD' }, null],
    ['another currency', { text: 'Ucom 4,000.00 USD' }, null],
    ['the tail of a larger amount', { text: 'Ucom 14 000 AMD' }, null],
    ['no amount', { text: 'Ucom' }, null],
  ])('reads %s', (name, notification, expected) => {
    expect(readDetailPayee(notification, charge)).toBe(expected);
  });

  it('does not read 500 in 12 500', () => {
    expect(readDetailPayee({ text: 'Shop 12 500 AMD' }, { amount: '500', currency: 'AMD' })).toBeNull();
  });
});

describe('isFacelessCharge', () => {
  it('is a debit through the gateway, or an expense with no payee', () => {
    expect(isFacelessCharge(parseBankNotification(debit('4,000.00', T0)))).toBe(true);
    expect(isFacelessCharge({ type: 'expense', kind: 'X', merchant: null })).toBe(true);
  });

  it('stays true of a queued row that was already paired', () => {
    expect(isFacelessCharge({
      type: 'expense', kind: 'DEBIT ACCOUNT', packageName: PKG, merchant: UCOM, detailPayee: UCOM, statedMerchant: 'AMERIABANK API GATE',
    })).toBe(true);
  });

  it('is not a purchase, a transfer to a person or money coming in', () => {
    expect(isFacelessCharge({ type: 'expense', kind: 'PURCHASE', packageName: PKG, merchant: 'GURMAN' })).toBe(false);
    expect(isFacelessCharge({ type: 'expense', kind: 'C2C', packageName: PKG, merchant: 'J. SAMPLEMAN' })).toBe(false);
    expect(isFacelessCharge({ type: 'income', kind: 'X', merchant: null })).toBe(false);
    expect(isFacelessCharge(null)).toBe(false);
  });
});

describe('itemRequiresCategory', () => {
  it('lets a charge bind a category once its payee is known', () => {
    const row = { kind: 'DEBIT ACCOUNT', packageName: PKG };
    expect(itemRequiresCategory(row)).toBe(true);
    expect(itemRequiresCategory({ ...row, detailPayee: UCOM })).toBe(false);
  });
});

describe('createChargeDetails', () => {
  it('gives each charge the payee of its own details', () => {
    const first = debit('7,500.00', T0 - 129 * MIN);
    const second = debit('4,000.00', T0);
    const window = [
      second, autopay(UCOM, '4,000.00', T0 - 1000),
      first, autopay(OVIO, '7,500.00', first.postTime - 1000),
    ];
    expect(payeeOf(window, second)).toBe(UCOM);
    expect(payeeOf(window, first)).toBe(OVIO);
  });

  it('keeps what the bank said and frees the charge from a manual category', () => {
    const charge = debit('4,000.00', T0);
    const described = createChargeDetails([charge, autopay(UCOM, '4,000.00', T0)])
      .describe(charge, parseBankNotification(charge));
    expect(described).toMatchObject({
      merchant: UCOM, detailPayee: UCOM, statedMerchant: 'AMERIABANK API GATE', requiresCategory: false, amount: '4000.00',
    });
  });

  it('pairs whichever came first', () => {
    const charge = debit('4,000.00', T0);
    expect(payeeOf([charge, autopay(UCOM, '4,000.00', T0 + 2 * MIN)], charge)).toBe(UCOM);
  });

  it('leaves a charge alone without details, with far ones or with another app’s', () => {
    const charge = debit('4,000.00', T0);
    expect(payeeOf([charge], charge)).toBeNull();
    expect(payeeOf([charge, autopay(UCOM, '4,000.00', T0 - PAIR_WINDOW_MS - 1)], charge)).toBeNull();
    expect(payeeOf([charge, { ...autopay(UCOM, '4,000.00', T0), packageName: 'com.other' }], charge)).toBeNull();
  });

  it('does not touch a purchase that names its shop', () => {
    const purchase = { ...debit('4,000.00', T0), text: debit('4,000.00', T0).text.replace('DEBIT ACCOUNT', 'PURCHASE').replace('AMERIABANK API GATE', 'GURMAN') };
    const parsed = parseBankNotification(purchase);
    expect(createChargeDetails([purchase, autopay(UCOM, '4,000.00', T0)]).describe(purchase, parsed)).toBe(parsed);
  });

  it('does not guess between two payees of the same amount', () => {
    const a = debit('4,000.00', T0);
    const b = debit('4,000.00', T0 + MIN, '639,679.15');
    const window = [a, autopay(UCOM, '4,000.00', T0), b, autopay(OVIO, '4,000.00', T0 + MIN)];
    expect(payeeOf(window, a)).toBeNull();
    expect(payeeOf(window, b)).toBeNull();
  });

  it('does not give one payee to two charges', () => {
    const a = debit('4,000.00', T0);
    const b = debit('4,000.00', T0 + MIN, '639,679.15');
    expect(payeeOf([a, autopay(UCOM, '4,000.00', T0), b], a)).toBeNull();
    expect(payeeOf([a, autopay(UCOM, '4,000.00', T0), b], b)).toBeNull();
  });

  it('takes nothing from the bank’s other transactions of the same amount', () => {
    const charge = debit('4,000.00', T0);
    const other = (kind) => ({ ...charge, text: charge.text.replace('DEBIT ACCOUNT', kind), postTime: T0 + 1000 });
    expect(payeeOf([charge, other('CREDIT ACCOUNT')], charge)).toBeNull();
    expect(payeeOf([charge, other('PRE-PURCHASE')], charge)).toBeNull();
    expect(payeeOf([charge, other('CREDIT ACCOUNT'), autopay(UCOM, '4,000.00', T0)], charge)).toBe(UCOM);
  });

  it('reads a message posted twice as one', () => {
    const charge = debit('4,000.00', T0);
    const again = { ...charge, postTime: T0 + MIN };
    expect(payeeOf([charge, autopay(UCOM, '4,000.00', T0), again], charge)).toBe(UCOM);
    expect(payeeOf([charge, autopay(UCOM, '4,000.00', T0), again], again)).toBe(UCOM);
    // Repeated details do not stand in for the details of another charge.
    const second = debit('4,000.00', T0 + MIN, '639,679.15');
    const window = [charge, autopay(UCOM, '4,000.00', T0), autopay(UCOM, '4,000.00', T0 + MIN), second];
    expect(payeeOf(window, charge)).toBeNull();
  });

  describe('with a template of the type detail', () => {
    const sample = {
      title: 'Списание', text: 'С вашего счёта списано 4,000.00 AMD в пользу Ucom', packageName: PKG, postTime: T0,
    };
    const span = (value) => ({ start: sample.text.indexOf(value), end: sample.text.indexOf(value) + value.length });
    const template = {
      id: 't1',
      name: 'DEBIT ACCOUNT',
      type: 'detail',
      packageName: PKG,
      enabled: true,
      currency: 'AMD',
      triggers: ['списано'],
      fields: {
        amount: deriveFieldRule(sample.text, span('4,000.00'), 'amount'),
        merchant: deriveFieldRule(sample.text, span('Ucom'), 'merchant'),
      },
    };

    it('takes the payee from where the user marked it', async () => {
      const charge = debit('4,000.00', T0);
      expect(payeeOf([charge, sample], charge)).toBe('С вашего счёта списано');
      NotificationTemplatesDB.getAllTemplates.mockResolvedValue([template]);
      await reloadCustomTemplates();
      expect(payeeOf([charge, sample], charge)).toBe('Ucom');
      // Another message with the amount in it no longer makes the pair uncertain.
      expect(payeeOf([charge, sample, autopay('Спасибо', '4,000.00', T0)], charge)).toBe('Ucom');
    });

    it('does not swallow the charges themselves when marked loosely', async () => {
      NotificationTemplatesDB.getAllTemplates.mockResolvedValue([{
        ...template,
        triggers: [],
        fields: {
          amount: { source: 'text', before: '', after: ' AMD', occurrence: 0 },
          merchant: { source: 'text', before: ' AMD | ', after: '', occurrence: 0 },
        },
      }]);
      await reloadCustomTemplates();
      const loose = { ...sample, text: '4,000.00 AMD | Ucom' };
      const charge = debit('4,000.00', T0);
      expect(parseBankNotification(loose)).toBeNull();
      expect(parseBankNotification(charge)).toMatchObject({ kind: 'DEBIT ACCOUNT', amount: '4000.00' });
      expect(payeeOf([charge, loose], charge)).toBe('Ucom');
    });

    it('books nothing by itself', async () => {
      NotificationTemplatesDB.getAllTemplates.mockResolvedValue([template]);
      await reloadCustomTemplates();
      expect(parseBankNotification(sample)).toBeNull();
    });
  });
});
