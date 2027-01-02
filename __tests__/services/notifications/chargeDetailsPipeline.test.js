/**
 * A direct debit names nobody; a second notification says who was paid. Runs the real
 * pipeline, parser and pairing against in-memory DB ports, with the messages as the
 * bank sends them.
 */

import * as pipeline from '../../../app/services/notifications/processBankNotifications';
import * as NotificationAccess from '../../../app/services/NotificationAccess';
import * as OperationsDB from '../../../app/services/OperationsDB';
import * as AccountsDB from '../../../app/services/AccountsDB';
import * as NotificationRulesDB from '../../../app/services/NotificationRulesDB';
import * as PendingNotificationsDB from '../../../app/services/PendingNotificationsDB';

jest.mock('../../../app/services/DismissedNotificationsDB', () => {
  const actual = jest.requireActual('../../../app/services/DismissedNotificationsDB');
  return {
    notificationFingerprint: actual.notificationFingerprint,
    loadDismissedFingerprints: jest.fn(async () => new Set()),
    rememberDismissedNotification: jest.fn(),
    forgetDismissedNotification: jest.fn(),
  };
});
jest.mock('../../../app/services/NotificationAccess');
jest.mock('../../../app/services/OperationsDB');
jest.mock('../../../app/services/AccountsDB');
jest.mock('../../../app/services/NotificationRulesDB');
jest.mock('../../../app/services/PendingNotificationsDB');
jest.mock('../../../app/services/PreferencesDB', () => {
  const { PREF_KEYS } = jest.requireActual('../../../app/services/PreferencesDB');
  const store = new Map();
  return {
    PREF_KEYS,
    __store: store,
    getPreference: jest.fn(async (key) => (key === PREF_KEYS.BANK_NOTIFICATIONS_ENABLED ? '1' : null)),
    setPreference: jest.fn(),
    deletePreference: jest.fn(),
    getNumberPreference: jest.fn(async () => null),
    getJsonPreference: jest.fn(async (key, fallback = null) => {
      if (key === PREF_KEYS.BANK_NOTIFICATIONS_PACKAGES) return ['com.banqr.ameriabank'];
      return store.has(key) ? JSON.parse(store.get(key)) : fallback;
    }),
    setJsonPreference: jest.fn(async (key, value) => { store.set(key, JSON.stringify(value)); }),
  };
});
jest.mock('../../../app/services/currency', () => {
  const actual = jest.requireActual('../../../app/services/currency');
  return { ...actual, fetchLiveExchangeRate: jest.fn(async () => ({ rate: null })) };
});
jest.mock('../../../app/services/perfTrace', () => ({
  startTrace: () => ({ mark: () => {}, end: () => {} }),
  traceAsync: (name, fn) => fn(),
}));
jest.mock('../../../app/services/notifications/localNotifications', () => ({
  dismissPendingOperationsAlert: jest.fn(async () => {}),
  presentPendingOperationsAlert: jest.fn(async () => {}),
  syncPendingOperationsAlert: jest.fn(async () => {}),
}));

const PKG = 'com.banqr.ameriabank';
const AMD = { id: 9, currency: 'AMD', autoTxnRounding: null, autoTxnRoundingMode: null, hidden: false };
const MIN_MS = 60 * 1000;
const T0 = new Date(2027, 0, 2, 11, 56).getTime();
const UCOM = 'Ucom (абонент: 10000001)';
const OVIO = 'Ovio (абонент: 0100002)';
const debit = (amount, postTime) => ({
  title: 'АРКА транзакции',
  text: `DEBIT ACCOUNT | ${amount} AMD | 4000***4242, | AMERIABANK API GATE, AM | 02.01.2027 11:56 | BALANCE: 643,679.15 AMD`,
  packageName: PKG,
  postTime,
});
const autopay = (payee, amount, postTime) => ({
  title: 'Автоплатёж выполнен',
  text: `${payee} ${amount} AMD автоплатёж был успешно выполнен`,
  packageName: PKG,
  postTime,
});

let ops;
let pending;
let rules;
const show = (...notifications) => NotificationAccess.getRecentNotifications.mockResolvedValue(notifications);

beforeEach(() => {
  jest.clearAllMocks();
  require('../../../app/services/PreferencesDB').__store.clear();
  ops = [];
  pending = [];
  rules = {};
  let nextId = 1;
  OperationsDB.createOperation.mockImplementation(async (op) => {
    const row = { ...op, id: nextId++ };
    ops.push(row);
    return row;
  });
  OperationsDB.getOperationsByAccountTypeAndDate.mockImplementation(async (accountId, type, date) =>
    ops.filter(o => o.accountId === accountId && o.type === type && o.date === date));
  PendingNotificationsDB.addPendingNotification.mockImplementation(async (item) => {
    const row = { ...item, id: `p${nextId++}`, createdAt: new Date(T0).toISOString() };
    pending.push(row);
    return row;
  });
  PendingNotificationsDB.getPendingNotifications.mockImplementation(async () => [...pending]);
  PendingNotificationsDB.getPendingNotificationById.mockImplementation(async (id) => pending.find(p => p.id === id) || null);
  PendingNotificationsDB.setPendingDetails.mockImplementation(async (id, { detailPayee, categoryId }) => {
    pending = pending.map(p => (p.id === id
      ? { ...p, statedMerchant: p.detailPayee ? p.statedMerchant : p.merchant, merchant: detailPayee, detailPayee, categoryId }
      : p));
  });
  PendingNotificationsDB.deletePendingNotification.mockImplementation(async (id) => {
    pending = pending.filter(p => p.id !== id);
  });
  PendingNotificationsDB.getPendingCount.mockImplementation(async () => pending.length);
  AccountsDB.getAccountByCardMask.mockResolvedValue(AMD);
  AccountsDB.getAllAccounts.mockResolvedValue([AMD]);
  AccountsDB.getAccountById.mockResolvedValue(AMD);
  NotificationRulesDB.getMerchantRule.mockImplementation(async (merchant) => rules[merchant] || null);
  NotificationRulesDB.getLabelForMerchant.mockImplementation(async (merchant) => rules[merchant]?.labelOverride || null);
  NotificationRulesDB.upsertMerchantRule.mockImplementation(async (merchant, categoryId, pkg, { labelIfNew }) => {
    rules[merchant] = { categoryId, labelOverride: labelIfNew };
  });
  NotificationRulesDB.touchMerchantRuleMatch.mockResolvedValue();
});

describe('a charge and the notification that says what it was for', () => {
  it('asks once per payee, then books each under its own binding', async () => {
    show(debit('4,000.00', T0), autopay(UCOM, '4,000.00', T0 - 1000), debit('7,500.00', T0 - 9e6), autopay(OVIO, '7,500.00', T0 - 9e6));
    const first = await pipeline.processBankNotifications();
    expect(first).toMatchObject({ created: 0, pending: 2 });
    expect(pending.map(p => p.merchant)).toEqual([OVIO, UCOM]);

    const [ovio, ucom] = pending;
    await pipeline.resolvePendingNotification(ovio.id, { accountId: 9, categoryId: 'internet' });
    await pipeline.resolvePendingNotification(ucom.id, { accountId: 9, categoryId: 'phone', labelOverride: '' });
    expect(Object.keys(rules)).toEqual([OVIO, UCOM]);
    expect(pending).toEqual([]);

    const next = T0 + 31 * 24 * 60 * MIN_MS;
    show(debit('4,000.00', next), autopay(UCOM, '4,000.00', next - 1000));
    ops = [];
    const second = await pipeline.processBankNotifications();
    expect(second).toMatchObject({ created: 1, pending: 0 });
    expect(ops).toEqual([expect.objectContaining({
      amount: '4000', accountId: 9, categoryId: 'phone', fromNotification: 'automatic',
    })]);
  });

  it('never teaches a category to the gateway itself', async () => {
    show(debit('4,000.00', T0));
    await pipeline.processBankNotifications();
    await pipeline.resolvePendingNotification(pending[0].id, { accountId: 9, categoryId: 'phone' });
    expect(rules).toEqual({});
  });

  it('renames a card already queued when its details come later', async () => {
    show(debit('4,000.00', T0));
    await pipeline.processBankNotifications();
    const [{ id, merchant }] = pending;
    expect(merchant).toBe('AMERIABANK API GATE');

    show(debit('4,000.00', T0), autopay(UCOM, '4,000.00', T0 + 60000));
    await pipeline.processBankNotifications();
    expect(pending).toEqual([expect.objectContaining({ id, merchant: UCOM, statedMerchant: 'AMERIABANK API GATE' })]);
    expect(ops).toEqual([]);

    PendingNotificationsDB.setPendingDetails.mockClear();
    await pipeline.processBankNotifications();
    expect(PendingNotificationsDB.setPendingDetails).not.toHaveBeenCalled();
  });

  it('books a queued card once when its late details have a binding', async () => {
    rules[UCOM] = { categoryId: 'phone', labelOverride: 'Ucom' };
    show(debit('4,000.00', T0));
    await pipeline.processBankNotifications();
    show(debit('4,000.00', T0), autopay(UCOM, '4,000.00', T0 + 60000));
    const summary = await pipeline.processBankNotifications();
    await pipeline.processBankNotifications();
    expect(summary.created).toBe(1);
    expect(pending).toEqual([]);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ date: '2027-01-02', categoryId: 'phone' });
  });

  it('books once when the user saves the card while its details arrive', async () => {
    rules[UCOM] = { categoryId: 'phone', labelOverride: 'Ucom' };
    show(debit('4,000.00', T0));
    await pipeline.processBankNotifications();
    const { id } = pending[0];
    show(debit('4,000.00', T0), autopay(UCOM, '4,000.00', T0 + 60000));

    const pass = pipeline.processBankNotifications();
    await pipeline.resolvePendingNotification(id, { accountId: 9, categoryId: 'phone' });
    await pass;
    expect(ops).toHaveLength(1);

    // The other way round: the save is waiting inside the booking already begun.
    ops = [];
    show(debit('5,000.00', T0));
    await pipeline.processBankNotifications();
    const other = pending[0].id;
    let release;
    const create = OperationsDB.createOperation.getMockImplementation();
    const begun = new Promise((started) => {
      OperationsDB.createOperation.mockImplementationOnce(async (op) => {
        started();
        await new Promise((resolve) => { release = resolve; });
        return create(op);
      });
    });
    show(debit('5,000.00', T0), autopay(UCOM, '5,000.00', T0 + 60000));
    const late = pipeline.processBankNotifications();
    await begun;
    const save = pipeline.resolvePendingNotification(other, { accountId: 9, categoryId: 'phone' });
    release();
    await late;
    expect(await save).toBeNull();
    expect(ops).toHaveLength(1);
  });

  it('leaves the card to the user who acts on it while its details are being looked up', async () => {
    rules[UCOM] = { categoryId: 'phone', labelOverride: 'Ucom' };
    const duringPairing = async (act) => {
      ops = [];
      show(debit('4,000.00', T0));
      require('../../../app/services/PreferencesDB').__store.clear();
      await pipeline.processBankNotifications();
      const { id } = pending[0];
      show(debit('4,000.00', T0), autopay(UCOM, '4,000.00', T0 + 60000));
      let release;
      const lookingUp = new Promise((started) => {
        AccountsDB.getAccountByCardMask.mockImplementationOnce(async () => {
          started();
          await new Promise((resolve) => { release = resolve; });
          return AMD;
        });
      });
      const pass = pipeline.processBankNotifications();
      await lookingUp;
      const acted = act(id);
      release();
      await Promise.all([pass, acted]);
      expect(pending).toEqual([]);
    };

    await duringPairing(pipeline.dismissPendingNotification);
    expect(ops).toEqual([]);

    await duringPairing((id) => pipeline.resolvePendingNotification(id, { accountId: 9, categoryId: 'other' }));
    expect(ops).toEqual([expect.objectContaining({ categoryId: 'other', fromNotification: 'confirmed' })]);
  });

  it('knows a charge posted again, whether or not its details were there', async () => {
    // Booked without a payee, then seen with one.
    rules[UCOM] = { categoryId: 'phone', labelOverride: 'Ucom' };
    show(debit('4,000.00', T0));
    await pipeline.processBankNotifications();
    await pipeline.resolvePendingNotification(pending[0].id, { accountId: 9, categoryId: 'phone' });
    show(debit('4,000.00', T0 + MIN_MS), autopay(UCOM, '4,000.00', T0 + MIN_MS));
    await pipeline.processBankNotifications();
    expect(ops).toHaveLength(1);

    // Booked with a payee, then seen without.
    show(debit('7,500.00', T0), autopay(UCOM, '7,500.00', T0));
    await pipeline.processBankNotifications();
    expect(ops).toHaveLength(2);
    show(debit('7,500.00', T0 + MIN_MS));
    await pipeline.processBankNotifications();
    expect(ops).toHaveLength(2);
    expect(pending).toEqual([]);
  });

  it('books two debits of one amount for different providers', async () => {
    rules[UCOM] = { categoryId: 'phone', labelOverride: 'Ucom' };
    rules[OVIO] = { categoryId: 'internet', labelOverride: 'Ovio' };
    const later = { ...debit('4,000.00', T0 + 60 * MIN_MS) };
    later.text = later.text.replace('11:56', '12:56');
    show(debit('4,000.00', T0), autopay(UCOM, '4,000.00', T0), later, autopay(OVIO, '4,000.00', later.postTime));
    await pipeline.processBankNotifications();
    expect(ops.map(o => o.categoryId)).toEqual(['phone', 'internet']);
  });

  it('only names a charge that was added again before its details came', async () => {
    rules[UCOM] = { categoryId: 'phone', labelOverride: 'Ucom' };
    const charge = debit('4,000.00', T0);
    show(charge);
    await pipeline.processBankNotifications();
    pending = [];
    await pipeline.reAddNotification(charge);
    show(charge, autopay(UCOM, '4,000.00', T0));
    await pipeline.processBankNotifications();
    expect(ops).toEqual([]);
    expect(pending).toEqual([expect.objectContaining({ merchant: UCOM, categoryId: 'phone', forceAdded: true })]);
  });

  it('keeps the category a card was queued with when its payee has none', async () => {
    show(debit('4,000.00', T0));
    await pipeline.processBankNotifications();
    pending = [{ ...pending[0], categoryId: 'utilities' }];
    show(debit('4,000.00', T0), autopay(UCOM, '4,000.00', T0));
    await pipeline.processBankNotifications();
    expect(pending).toEqual([expect.objectContaining({ merchant: UCOM, categoryId: 'utilities' })]);
  });

  it('describes a charge added again from the feed', async () => {
    const charge = debit('4,000.00', T0);
    show(charge, autopay(UCOM, '4,000.00', T0));
    await pipeline.reAddNotification(charge);
    expect(pending).toEqual([expect.objectContaining({ merchant: UCOM, forceAdded: true })]);
  });
});
