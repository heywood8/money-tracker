import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Keyboard } from 'react-native';
import { formatDate } from '../services/BalanceHistoryDB';
import { getLastAccessedAccount, setLastAccessedAccount } from '../services/LastAccount';
import { getCategoryDisplayName } from '../utils/categoryUtils';
import { isProtectedOperation, parseLabels, serializeLabels } from '../utils/labelUtils';
import { hasFieldChanges } from '../utils/formChanges';
import { hasOperation, evaluateExpression } from '../utils/calculatorUtils';
import * as Currency from '../services/currency';
import * as haptics from '../services/haptics';

// What the user can edit in the form, but for the rate and the converted amount,
// which the form also fills in itself (see hasUnsavedChanges).
const EDITABLE_FIELDS = [
  'type', 'amount', 'operationCurrency', 'accountId', 'toAccountId', 'categoryId',
  'date', 'description', 'excludeFromAvg', 'excludeFromCharts',
];

/**
 * Whether a foreign-currency expense/income row holds its rate the wrong way
 * round: foreign→account instead of account→foreign.
 *
 * The column is account→foreign, so `amount × rate ≈ destinationAmount`. Quick
 * add stored the foreign→account rate it fetched, uninverted, until that was
 * fixed, so such a row satisfies `destinationAmount × rate ≈ amount` instead.
 * The row's own two amounts say which it is. Relative error is compared because
 * the two residuals are in different currencies; near a rate of 1 both fit and
 * either reading costs next to nothing.
 *
 * @param {{ amount: string|number, destinationAmount: string|number, exchangeRate: string|number }} operation
 *   amount in the account currency, destinationAmount in the foreign one
 * @returns {boolean}
 */
export const isRateStoredForeignToAccount = (operation) => {
  const accountAmount = parseFloat(String(operation?.amount ?? ''));
  const foreignAmount = parseFloat(String(operation?.destinationAmount ?? ''));
  const rate = parseFloat(String(operation?.exchangeRate ?? ''));
  if (!(accountAmount > 0) || !(foreignAmount > 0) || !(rate > 0)) return false;
  const accountToForeignError = Math.abs((accountAmount * rate) / foreignAmount - 1);
  const foreignToAccountError = Math.abs((foreignAmount * rate) / accountAmount - 1);
  return foreignToAccountError < accountToForeignError;
};

/**
 * Custom hook for managing operation modal form state and logic
 * Handles form initialization, validation, save/delete operations, and shadow category checks
 */
const useOperationForm = ({
  visible,
  operation,
  isNew,
  accounts,
  categories,
  t,
  language,
  addOperation,
  splitOperation,
  updateOperation,
  validateOperation,
  showDialog,
  onClose,
  onDelete,
}) => {
  // Form state
  const [values, setValues] = useState({
    type: 'expense',
    amount: '',
    accountId: '',
    categoryId: '',
    date: formatDate(new Date()),
    toAccountId: '',
    exchangeRate: '',
    destinationAmount: '',
    operationCurrency: '',
    excludeFromAvg: false,
    excludeFromCharts: false,
  });
  const [errors, setErrors] = useState({});
  const [showDatePicker, setShowDatePicker] = useState(false);
  // True while handleSave is in flight — see the guard in handleSave.
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);
  // True while handleSplit's DB write is in flight — see the guard there.
  const splittingRef = useRef(false);
  const [lastEditedField, setLastEditedFieldState] = useState(null);
  // The money an edit form opened with, and whether the user has since typed an
  // amount, a rate or a destination amount. Rate auto-fill and the effects below
  // set lastEditedField too, so it cannot tell a money edit from a label edit —
  // see moneyUntouched in prepareOperationData.
  const loadedMoneyRef = useRef(null);
  const moneyEditedRef = useRef(false);
  // What the form opened with, a new operation's defaults included; null until it
  // has loaded. See hasUnsavedChanges.
  const initialValuesRef = useRef(null);
  // The setter handed to the form: every call comes from the user typing a money
  // field. The hook's own effects use setLastEditedFieldState.
  const setLastEditedField = useCallback((field) => {
    if (field) moneyEditedRef.current = true;
    setLastEditedFieldState(field);
  }, []);
  const [rateSource, setRateSource] = useState('offline');

  // rateSource is shared for both multicurrency transfers and foreign currency ops

  // Track if form has been initialized to prevent re-initialization from overwriting user changes.
  // Set to true right after first initialization; reset to false when the modal closes.
  // This guards against accounts/operation prop getting a new reference from a context update
  // while the user is actively editing (e.g. typing description while accounts reload).
  const formModifiedRef = useRef(false);

  // Keep a stable ref to the latest accounts so the initialization effect can read the
  // current list without depending on it — preventing a re-run when accounts changes.
  const accountsRef = useRef(accounts);
  accountsRef.current = accounts;

  // Check if operation belongs to a shadow category
  const isShadowOperation = useMemo(() => {
    if (!operation || !operation.categoryId) return false;
    const category = categories.find(cat => cat.id === operation.categoryId);
    return category?.isShadow || false;
  }, [operation, categories]);

  // Check if operation date is today (for shadow operations).
  // Compare against the LOCAL date — operation dates are stored as local
  // YYYY-MM-DD strings, so the UTC date would mismatch near midnight.
  const isOperationToday = useMemo(() => {
    if (!operation) return false;
    return operation.date === formatDate(new Date());
  }, [operation]);

  // Imported MoneyOK operations carry protected metadata labels (Account:/Category:/
  // Category group:/[MoneyOK]) and must never be deletable.
  const isProtectedImport = useMemo(() => {
    if (!operation) return false;
    return isProtectedOperation(operation.description);
  }, [operation]);

  // Delete is allowed unless the operation is a protected import, or a shadow
  // operation that was not created today.
  const canDeleteShadowOperation = useMemo(() => {
    if (isProtectedImport) return false;
    return !isShadowOperation || isOperationToday;
  }, [isShadowOperation, isOperationToday, isProtectedImport]);

  // Multi-currency transfer logic
  const sourceAccount = useMemo(() => {
    return accounts.find(acc => acc.id === values.accountId);
  }, [accounts, values.accountId]);

  const destinationAccount = useMemo(() => {
    return accounts.find(acc => acc.id === values.toAccountId);
  }, [accounts, values.toAccountId]);

  const isMultiCurrencyTransfer = useMemo(() => {
    if (values.type !== 'transfer') return false;
    if (!sourceAccount || !destinationAccount) return false;
    return sourceAccount.currency !== destinationAccount.currency;
  }, [values.type, sourceAccount, destinationAccount]);

  // Foreign currency expense/income: op entered in a currency different from the account currency
  const isForeignCurrencyOp = useMemo(() => {
    if (values.type === 'transfer') return false;
    if (!values.operationCurrency || !sourceAccount) return false;
    return values.operationCurrency !== sourceAccount.currency;
  }, [values.type, values.operationCurrency, sourceAccount]);

  // Clear a stale exchange rate when the currency PAIR changes — e.g. the user
  // switches a transfer's destination from a EUR account to an AMD account. The
  // auto-populate effect below only fires when exchangeRate is empty, so without
  // this reset the old pair's rate would silently be applied to the new pair
  // (crediting the destination a wildly wrong amount).
  const ratePairRef = useRef(null);
  useEffect(() => {
    if (!visible) {
      ratePairRef.current = null;
      return;
    }
    const forTransfer = isMultiCurrencyTransfer && sourceAccount && destinationAccount;
    const forForeignOp = isForeignCurrencyOp && sourceAccount && values.operationCurrency;
    if (!forTransfer && !forForeignOp) {
      ratePairRef.current = null;
      return;
    }
    const fromCurrency = forForeignOp ? values.operationCurrency : sourceAccount.currency;
    const toCurrency = forForeignOp ? sourceAccount.currency : destinationAccount?.currency;
    if (!fromCurrency || !toCurrency) return;
    const pair = `${fromCurrency}:${toCurrency}`;
    if (ratePairRef.current && ratePairRef.current !== pair && values.exchangeRate) {
      setValues(v => ({ ...v, exchangeRate: '', destinationAmount: '' }));
      setLastEditedFieldState(null);
    }
    ratePairRef.current = pair;
  }, [visible, isMultiCurrencyTransfer, isForeignCurrencyOp, sourceAccount, destinationAccount, values.operationCurrency, values.exchangeRate]);

  // Auto-populate exchange rate when a multicurrency pair is detected and no rate is set yet.
  // Handles both multicurrency transfers and foreign currency expense/income ops.
  useEffect(() => {
    const forTransfer = isMultiCurrencyTransfer && sourceAccount && destinationAccount;
    const forForeignOp = isForeignCurrencyOp && sourceAccount && values.operationCurrency;

    if ((!forTransfer && !forForeignOp) || values.exchangeRate) {
      return;
    }

    const fromCurrency = forForeignOp ? values.operationCurrency : sourceAccount.currency;
    const toCurrency = forForeignOp ? sourceAccount.currency : destinationAccount?.currency;
    if (!fromCurrency || !toCurrency) return;

    let cancelled = false;
    setRateSource('loading');

    Currency.fetchLiveExchangeRate(fromCurrency, toCurrency)
      .then(({ rate, source }) => {
        if (cancelled) return;
        if (rate) {
          setValues(v => ({ ...v, exchangeRate: rate }));
          setLastEditedFieldState('exchangeRate');
        }
        setRateSource(source === 'live' ? 'live' : 'offline');
      })
      .catch(() => {
        if (cancelled) return;
        const rate = Currency.getExchangeRate(fromCurrency, toCurrency);
        if (rate) {
          setValues(v => ({ ...v, exchangeRate: rate }));
          setLastEditedFieldState('exchangeRate');
        }
        setRateSource('offline');
      });

    return () => { cancelled = true; };
  }, [isMultiCurrencyTransfer, isForeignCurrencyOp, sourceAccount, destinationAccount, values.exchangeRate, values.operationCurrency]);

  // Auto-calculate exchange rate / destination amount based on which field was last edited.
  // Handles both multicurrency transfers and foreign currency expense/income ops.
  useEffect(() => {
    if (!isMultiCurrencyTransfer && !isForeignCurrencyOp) {
      // Clear exchange rate fields only for plain same-currency ops
      if (values.exchangeRate || values.destinationAmount) {
        setValues(v => ({ ...v, exchangeRate: '', destinationAmount: '' }));
        setLastEditedFieldState(null);
      }
      return;
    }

    // Determine currency pair
    const fromCurrency = isForeignCurrencyOp ? values.operationCurrency : sourceAccount?.currency;
    const toCurrency = isForeignCurrencyOp ? sourceAccount?.currency : destinationAccount?.currency;
    if (!fromCurrency || !toCurrency) return;

    // If user edited destination amount, back-calculate the rate
    if (lastEditedField === 'destinationAmount') {
      if (values.amount && values.destinationAmount) {
        const sourceAmount = parseFloat(values.amount);
        const destAmount = parseFloat(values.destinationAmount);

        if (!isNaN(sourceAmount) && !isNaN(destAmount) && sourceAmount > 0) {
          const calculatedRate = (destAmount / sourceAmount).toFixed(6);
          const currentRate = parseFloat(values.exchangeRate || '0');
          const newRate = parseFloat(calculatedRate);
          if (Math.abs(currentRate - newRate) > 0.000001) {
            setValues(v => ({ ...v, exchangeRate: calculatedRate }));
          }
        }
      }
    }
    // If user edited amount or rate, calculate destination amount
    else if (lastEditedField === 'amount' || lastEditedField === 'exchangeRate') {
      if (values.amount && values.exchangeRate) {
        const converted = Currency.convertAmount(
          values.amount,
          fromCurrency,
          toCurrency,
          values.exchangeRate,
        );
        if (converted && converted !== values.destinationAmount) {
          setValues(v => ({ ...v, destinationAmount: converted }));
        }
      }
    }
  }, [isMultiCurrencyTransfer, isForeignCurrencyOp, values.amount, values.exchangeRate, values.destinationAmount, values.operationCurrency, sourceAccount, destinationAccount, lastEditedField]);

  // Clear category when switching between expense and income to avoid mismatched categories
  useEffect(() => {
    // Only run when modal is visible (avoid interfering while modal closed)
    if (!visible) return;

    setValues(v => {
      // If switching to transfer already handled elsewhere
      if (v.type === 'transfer') return v;

      // If current category exists but doesn't match new type, clear it
      const cat = categories.find(c => c.id === v.categoryId);
      if (v.categoryId && cat && cat.categoryType !== v.type) {
        return { ...v, categoryId: '' };
      }
      return v;
    });
  }, [values.type, visible, categories]);

  // Initialize form values when modal opens
  useEffect(() => {
    if (!visible) {
      // Reset the guard when modal closes so next open will initialize properly
      formModifiedRef.current = false;
      initialValuesRef.current = null;
      return;
    }

    // Once initialized, skip any re-runs caused by prop reference changes (e.g. accounts
    // getting a new array reference after a context update while the user is editing).
    if (formModifiedRef.current) {
      return;
    }

    let cancelled = false;
    async function setDefaultAccount() {
      // Read accounts via ref so this effect does not depend on the accounts array —
      // preventing re-initialization whenever the context emits a new reference.
      const currentAccounts = accountsRef.current;
      if (operation && !isNew) {
        // For foreign currency expense/income ops the DB stores:
        //   amount = account currency (e.g. AMD 244)
        //   destinationAmount = foreign currency (e.g. TRY 30)
        //   exchangeRate = account→foreign rate (e.g. 0.122951 AMD→TRY)
        // The form should show the intuitive ordering:
        //   calculator = foreign currency (what was spent, e.g. 30 TRY)
        //   destinationAmount field = account currency (what was deducted, e.g. 244 AMD)
        //   exchangeRate = foreign→account rate (e.g. 8.13 TRY→AMD)
        // So we swap amount↔destinationAmount and invert the rate on load.
        const acct = currentAccounts.find(a => a.id === (operation.accountId || currentAccounts[0]?.id || ''));
        const isForeignOp = operation.type !== 'transfer'
          && operation.sourceCurrency
          && acct
          && operation.sourceCurrency !== acct.currency;

        const storedRate = parseFloat(String(operation.exchangeRate || '0'));
        let loadExchangeRate = String(operation.exchangeRate || '');
        if (isForeignOp && storedRate > 0) {
          // A row quick-add saved before its rate was inverted already holds
          // the foreign→account rate: show it as is, and the save below writes
          // it back the right way round.
          loadExchangeRate = isRateStoredForeignToAccount(operation)
            ? String(operation.exchangeRate)
            : Currency.invertRate(storedRate);
        }
        const loadAmount = isForeignOp
          ? String(operation.destinationAmount || '')
          : String(operation.amount || '');
        const loadDestAmount = isForeignOp
          ? String(operation.amount || '')
          : String(operation.destinationAmount || '');

        if (!cancelled) {
          const loadedValues = {
            type: operation.type || 'expense',
            amount: loadAmount,
            accountId: operation.accountId || currentAccounts[0]?.id || '',
            categoryId: operation.categoryId || '',
            description: operation.description || '',
            date: operation.date || formatDate(new Date()),
            toAccountId: operation.toAccountId || '',
            exchangeRate: loadExchangeRate,
            destinationAmount: loadDestAmount,
            operationCurrency: operation.type !== 'transfer' ? (operation.sourceCurrency || '') : '',
            excludeFromAvg: !!operation.excludeFromAvg,
            excludeFromCharts: !!operation.excludeFromCharts,
          };
          loadedMoneyRef.current = loadedValues;
          initialValuesRef.current = loadedValues;
          moneyEditedRef.current = false;
          // A field left "last edited" by the previous operation would make the
          // auto-calc re-derive this one's figures on open.
          setLastEditedFieldState(null);
          setValues(loadedValues);
        }
      } else if (isNew) {
        // A new operation defaults to an account the picker offers: `accounts`
        // may include archived ones (they are still on their old operations),
        // and defaulting to one would book onto an account the user cannot see.
        const candidates = currentAccounts.filter(acc => !acc.hidden);
        let defaultAccountId = '';
        if (candidates.length === 1) {
          defaultAccountId = candidates[0].id;
        } else if (candidates.length > 1) {
          const lastId = await getLastAccessedAccount();
          if (lastId && candidates.some(acc => acc.id === lastId)) {
            defaultAccountId = lastId;
          } else {
            defaultAccountId = candidates.slice().sort((a, b) => (a.id < b.id ? -1 : 1))[0].id;
          }
        }
        if (!cancelled) {
          const defaultValues = {
            type: 'expense',
            amount: '',
            accountId: defaultAccountId,
            categoryId: '',
            description: '',
            date: formatDate(new Date()),
            toAccountId: '',
            exchangeRate: '',
            destinationAmount: '',
            excludeFromAvg: false,
            excludeFromCharts: false,
          };
          initialValuesRef.current = defaultValues;
          moneyEditedRef.current = false;
          setValues(defaultValues);
        }
      }
      if (!cancelled) {
        setErrors({});
        // Mark as initialized so that any subsequent dep-change (new object reference for
        // operation or accounts from a context update) does not wipe the user's edits.
        formModifiedRef.current = true;
      }
    }
    setDefaultAccount();
    return () => { cancelled = true; };
  }, [operation, isNew, visible]); // accounts intentionally omitted — accessed via accountsRef

  // Validate form fields
  const validateFields = useCallback((valuesToValidate = null) => {
    const vals = valuesToValidate || values;
    const newErrors = {};

    if (!vals.type) {
      newErrors.type = t('operation_type_required');
    }

    // A plain positive number only: `parseFloat` read "100+" as 100, and the
    // unevaluable expression was then saved as 0.00.
    if (!Currency.isPositiveAmount(vals.amount)) {
      newErrors.amount = t('valid_amount_required');
    }

    if (!vals.accountId) {
      newErrors.accountId = t('account_required');
    }

    if (vals.type === 'transfer') {
      if (!vals.toAccountId) {
        newErrors.toAccountId = t('destination_account_required');
      } else if (vals.accountId === vals.toAccountId) {
        newErrors.toAccountId = t('accounts_must_be_different');
      }
    } else if (!vals.categoryId) {
      newErrors.categoryId = t('category_required');
    }

    if (!vals.date) {
      newErrors.date = t('date_required');
    }

    // Foreign currency ops require a valid (finite, positive) exchange rate.
    // Without it the swap+inversion in prepareOperationData would produce an
    // internally inconsistent DB row (swapped amounts, un-inverted rate).
    if (vals.type !== 'transfer' && vals.operationCurrency) {
      const acct = accounts.find(a => a.id === vals.accountId);
      if (acct && vals.operationCurrency !== acct.currency) {
        const rate = parseFloat(vals.exchangeRate || '0');
        if (!isFinite(rate) || rate <= 0) {
          newErrors.exchangeRate = t('exchange_rate_required');
        }
      }
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }, [values, accounts, t]);

  // Prepare operation data with currency information for saving
  const prepareOperationData = useCallback((customAmount = null, overrides = {}) => {
    // `overrides` carries values committed synchronously at save time that may not
    // yet be reflected in `values` (e.g. a half-typed label flushed from LabelInput).
    const data = { ...values, ...overrides };

    // Override amount if provided (used when evaluating expressions)
    if (customAmount !== null) {
      data.amount = customAmount;
    }

    // Whether this edit left the money alone (a label, the date, the category):
    // no money field typed, and type, accounts, operation currency and amount
    // as loaded. See the end of this function.
    const loaded = loadedMoneyRef.current;
    const moneyUntouched = !isNew && !!operation && !!loaded && !moneyEditedRef.current
      && data.type === loaded.type
      && String(data.accountId) === String(loaded.accountId)
      && String(data.toAccountId || '') === String(loaded.toAccountId || '')
      && String(data.operationCurrency || '') === String(loaded.operationCurrency || '')
      && Currency.isPositiveAmount(String(data.amount))
      && Currency.isPositiveAmount(String(loaded.amount))
      && Currency.compare(data.amount, loaded.amount) === 0;

    if (isMultiCurrencyTransfer && sourceAccount && destinationAccount) {
      data.sourceCurrency = sourceAccount.currency;
      data.destinationCurrency = destinationAccount.currency;
      if (lastEditedField === 'destinationAmount' && data.amount && data.destinationAmount) {
        // User edited destination amount directly; back-calculate the rate synchronously
        // so the saved record is self-consistent even if the useEffect hasn't run yet.
        const srcAmt = parseFloat(data.amount);
        const dstAmt = parseFloat(data.destinationAmount);
        if (!isNaN(srcAmt) && !isNaN(dstAmt) && srcAmt > 0) {
          const computedRate = dstAmt / srcAmt;
          if (isFinite(computedRate) && computedRate > 0) {
            data.exchangeRate = String(computedRate.toFixed(6));
          } else {
            data.exchangeRate = null;
          }
        }
      } else if (data.amount && data.exchangeRate) {
        // Recompute synchronously so a save before the async useEffect resolves
        // never stores a destinationAmount that is inconsistent with amount × rate.
        const recomputed = Currency.convertAmount(
          data.amount,
          sourceAccount.currency,
          destinationAccount.currency,
          data.exchangeRate,
        );
        if (recomputed) data.destinationAmount = recomputed;
      }
    } else if (isForeignCurrencyOp && sourceAccount && values.operationCurrency) {
      data.sourceCurrency = values.operationCurrency;
      data.destinationCurrency = sourceAccount.currency;
      if (lastEditedField === 'destinationAmount' && data.amount && data.destinationAmount) {
        // User edited the account-currency destination amount directly; back-calculate rate
        // synchronously so the saved record is self-consistent even if the useEffect hasn't run.
        const srcAmt = parseFloat(data.amount);       // foreign currency
        const dstAmt = parseFloat(data.destinationAmount);  // account currency
        if (!isNaN(srcAmt) && !isNaN(dstAmt) && srcAmt > 0) {
          const computedRate = dstAmt / srcAmt;
          if (isFinite(computedRate) && computedRate > 0) {
            data.exchangeRate = String(computedRate.toFixed(6));  // foreign→account
          } else {
            data.exchangeRate = null;
          }
        }
      } else if (data.amount && data.exchangeRate) {
        // Recompute destinationAmount (account currency) from foreign amount × rate
        // before the swap so stale form state is never persisted.
        const recomputed = Currency.convertAmount(
          data.amount,
          values.operationCurrency,
          sourceAccount.currency,
          data.exchangeRate,
        );
        if (recomputed) data.destinationAmount = recomputed;
      }
      // Form model: amount = foreign currency, destinationAmount = account currency,
      //             exchangeRate = foreign→account rate
      // DB model:   amount = account currency, destinationAmount = foreign currency,
      //             exchangeRate = account→foreign rate
      // Swap back and invert the rate before persisting.
      // The swap and inversion are treated atomically: only execute both together
      // when the rate is valid. Validation should have already blocked an invalid
      // rate; this guard prevents a partially-swapped row if that path is bypassed.
      const displayRate = parseFloat(data.exchangeRate || '0');
      if (isFinite(displayRate) && displayRate > 0) {
        const formForeignAmount = data.amount;
        const formAccountAmount = data.destinationAmount;
        data.amount = formAccountAmount;        // account currency — formatted below
        data.destinationAmount = formForeignAmount;  // foreign currency
        data.exchangeRate = Currency.invertRate(displayRate);
      }
    } else if (sourceAccount && (data.type !== 'transfer' || destinationAccount)) {
      // A plain operation in the account's own currency carries no currency
      // pair. Left out, an edit that switched a foreign-currency expense back to
      // the account currency kept its old source/destination currencies next to
      // a cleared rate and amount, and the next open read the row as a foreign
      // operation with an empty amount that could not be saved.
      data.sourceCurrency = null;
      data.destinationCurrency = null;
    }

    // Ensure amount is preserved when editing
    if (!isNew && !data.amount && operation?.amount) {
      data.amount = String(operation.amount);
    }

    // Format amounts based on currency decimal places
    if (data.amount && sourceAccount) {
      data.amount = Currency.formatAmount(data.amount, sourceAccount.currency);
    }

    if (data.destinationAmount && destinationAccount) {
      data.destinationAmount = Currency.formatAmount(data.destinationAmount, destinationAccount.currency);
    }

    // An edit that left the money alone writes the row's money columns back as
    // stored, so the DB layer re-applies exactly what it reverses. Re-deriving
    // them moved balances: the stored rate is a 6-decimal rounding of what the
    // user typed (1,000,000 AMD -> 2,564.10 USD re-saved as 2,564.00), a
    // transfer booked before an account's currency changed was re-priced at
    // today's rate (50,000 credited re-saved as 130 USD), and re-rounding to an
    // account's current decimals shifted a fraction.
    //
    // Except a same-currency transfer carrying a destination amount but no
    // currency pair: quick-add's target chip used to book those with another
    // pair's figure, and re-saving it is how they get corrected.
    const corruptSameCurrencyTransfer = data.type === 'transfer' && !isMultiCurrencyTransfer
      && !!operation?.destinationAmount
      && !(operation.sourceCurrency && operation.destinationCurrency
        && operation.sourceCurrency !== operation.destinationCurrency);
    if (moneyUntouched && !corruptSameCurrencyTransfer) {
      data.amount = String(operation.amount);
      data.destinationAmount = operation.destinationAmount ?? '';
      data.sourceCurrency = operation.sourceCurrency ?? null;
      data.destinationCurrency = operation.destinationCurrency ?? null;
      // A rate old quick-add stored the wrong way round is still written back
      // account→foreign (the branch above inverted it); no balance reads it.
      if (!isRateStoredForeignToAccount(operation)) {
        data.exchangeRate = operation.exchangeRate ?? '';
      }
    }

    return data;
  }, [values, isMultiCurrencyTransfer, isForeignCurrencyOp, sourceAccount, destinationAccount, isNew, operation, lastEditedField]);

  // Save operation (add or update)
  const handleSave = useCallback(async (overrides = {}) => {
    // A second tap on Save while the DB write is still pending used to book the
    // operation twice. The ref flips synchronously, so two taps in the same frame
    // cannot both get through; `isSaving` only drives the button's disabled state.
    if (savingRef.current) return;
    // `overrides` lets the caller inject values committed synchronously at save
    // time (e.g. a half-typed label flushed from LabelInput) that the async
    // setValues from onChangeText would not yet have applied to `values`.
    // Automatically evaluate any pending math operation before saving
    let finalAmount = values.amount;
    if (hasOperation(values.amount)) {
      // The calculator amount is entered in the operation currency when a foreign
      // currency is selected — evaluate with THAT currency's decimal places, not
      // the account's (e.g. a USD amount on a JPY account must keep its cents).
      const amountCurrency = (isForeignCurrencyOp && values.operationCurrency)
        ? values.operationCurrency
        : sourceAccount?.currency;
      const evaluated = evaluateExpression(values.amount, Currency.getDecimalPlaces(amountCurrency));
      if (evaluated !== null) {
        finalAmount = evaluated;
      }
    }

    // Create updated values with evaluated amount for validation
    const valuesToValidate = { ...values, amount: finalAmount, ...overrides };

    if (!validateFields(valuesToValidate)) {
      haptics.error();
      // Show a dialog with the validation error
      const error = validateOperation(valuesToValidate, t);
      if (error) {
        showDialog(t('error'), error, [{ text: 'OK' }]);
      }
      return;
    }

    // Update the state with evaluated amount
    setValues(v => ({ ...v, amount: finalAmount }));

    // Pass the evaluated amount to prepareOperationData
    const operationData = prepareOperationData(finalAmount, overrides);

    savingRef.current = true;
    setIsSaving(true);
    try {
      if (isNew) {
        await addOperation(operationData);
      } else {
        await updateOperation(operation.id, operationData);
      }

      // After the write resolved: a failed save throws past this line.
      haptics.success();

      // Save last accessed account
      if (operationData.accountId) {
        setLastAccessedAccount(operationData.accountId);
      }

      onClose();
    } catch {
      // addOperation/updateOperation already surface the reason via dialog. Swallow
      // the rejection here so it is not an unhandled promise rejection, and leave the
      // modal open with everything the user typed.
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  }, [values, validateFields, prepareOperationData, isNew, addOperation, updateOperation, operation, onClose, validateOperation, showDialog, t, isForeignCurrencyOp, sourceAccount]);

  // Whether closing the form would lose something the user entered. The rate and
  // the converted amount count only once the user has typed a money field: until
  // then the form fills them in by itself. `overrides` as in handleSave. Not while
  // a save is in flight: those changes are being written.
  const hasUnsavedChanges = useCallback((overrides = {}) => {
    const initial = initialValuesRef.current;
    if (!initial || savingRef.current) return false;
    // Labels are compared as labels: reading and writing them back may change
    // the text they are stored as.
    const withLabels = (form) => ({
      ...form,
      description: serializeLabels(parseLabels(form.description || '')),
    });
    const fields = moneyEditedRef.current
      ? [...EDITABLE_FIELDS, 'exchangeRate', 'destinationAmount']
      : EDITABLE_FIELDS;
    return hasFieldChanges(withLabels(initial), withLabels({ ...values, ...overrides }), fields);
  }, [values]);

  // Close modal
  const handleClose = useCallback(() => {
    Keyboard.dismiss();
    setErrors({});
    onClose();
  }, [onClose]);

  // Delete operation
  const handleDelete = useCallback(() => {
    if (onDelete && operation && canDeleteShadowOperation) {
      onDelete(operation);
      onClose();
    }
  }, [onDelete, operation, onClose, canDeleteShadowOperation]);

  // Helper: Get account name for display
  const getAccountName = useCallback((accountId) => {
    if (!accountId) return t('select_account');
    const account = accounts.find(acc => acc.id === accountId);
    return account ? account.name : t('select_account');
  }, [accounts, t]);

  // Helper: Get account balance with currency symbol
  const getAccountBalance = useCallback((accountId) => {
    const account = accounts.find(acc => acc.id === accountId);
    if (!account) return '';
    return Currency.formatMoney(account.balance, account.currency, { language });
  }, [accounts, language]);

  // Helper: Get category name for display
  const getCategoryName = useCallback((categoryId) => {
    if (!categoryId) return t('select_category');
    const displayName = getCategoryDisplayName(categoryId, categories, t);
    return displayName || t('select_category');
  }, [categories, t]);

  // Helper: Format date for display. Bare YYYY-MM-DD parses as UTC midnight,
  // which is the previous local day west of Greenwich — anchor to local time.
  const formatDateForDisplay = useCallback((isoDate) => {
    const date = new Date(isoDate.includes('T') ? isoDate : `${isoDate}T00:00:00`);
    return date.toLocaleDateString(language || undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  }, [language]);

  // Filter categories by operation type and exclude shadow categories
  const filteredCategories = useMemo(() => {
    return categories.filter(cat => {
      if (values.type === 'transfer') return false;
      // Exclude shadow categories from selection
      if (cat.isShadow) return false;
      return cat.categoryType === values.type;
    });
  }, [categories, values.type]);

  // Split operation: atomically reduce original and insert sibling in one transaction
  const handleSplit = useCallback(async (splitAmount, newCategoryId) => {
    if (!operation || isNew) {
      return { success: false, error: 'Cannot split new operations' };
    }
    // A second tap while the first split is still writing read the same
    // pre-split amount: both calls set the original to 70 and each inserted a
    // 30 row, charging the account an extra 30. Ignore it (no error to show).
    if (splittingRef.current) {
      return { success: false, error: null };
    }

    const currency = sourceAccount?.currency;

    // The form amount may still hold an unevaluated calculator entry ("100+5").
    // Resolve it the way Save does; subtracting from the raw string coerced it to
    // 0 and wrote a negative remainder ("-3.00") next to the split row.
    let originalAmount = values.amount;
    if (hasOperation(originalAmount)) {
      originalAmount = evaluateExpression(originalAmount, Currency.getDecimalPlaces(currency));
    }

    if (!Currency.isPositiveAmount(originalAmount) || !Currency.isPositiveAmount(splitAmount)) {
      return { success: false, error: t('valid_amount_required') };
    }

    if (Currency.compare(splitAmount, originalAmount) >= 0) {
      return { success: false, error: t('split_amount_error') };
    }

    splittingRef.current = true;
    try {
      // Format both amounts to the account currency's decimal precision before persisting.
      // splitAmount is a raw calculator string; the remainder must also be formatted so
      // both DB rows are stored with correct decimal places (same as the non-split save path).
      const formattedSplit = Currency.formatAmount(splitAmount, currency);
      const formattedNew = Currency.formatAmount(
        Currency.subtract(originalAmount, formattedSplit),
        currency,
      );
      // Rounding to the currency can leave nothing behind (99.996 split off
      // 100.00): never write a zero or negative remainder.
      if (!Currency.isPositive(formattedNew) || !Currency.isPositive(formattedSplit)) {
        return { success: false, error: t('split_amount_error') };
      }

      formModifiedRef.current = true;

      const updates = { ...values, amount: formattedNew };
      const newOperation = {
        type: values.type,
        amount: formattedSplit,
        accountId: values.accountId,
        categoryId: newCategoryId,
        date: values.date,
        description: values.description || null,
      };

      // Single atomic call: both DB writes succeed or neither does
      await splitOperation(operation.id, updates, newOperation);

      // Update local form state only after the atomic DB operation succeeds
      setValues(v => ({ ...v, amount: formattedNew }));
      // The split wrote the whole form, so nothing in it is unsaved any more.
      initialValuesRef.current = updates;

      return { success: true, newAmount: formattedNew };
    } catch (error) {
      console.error('[useOperationForm] Failed to split operation:', error);
      return { success: false, error: t('error') };
    } finally {
      splittingRef.current = false;
    }
  }, [operation, isNew, values, splitOperation, t, setValues, sourceAccount]);

  return {
    // State
    values,
    setValues,
    errors,
    showDatePicker,
    setShowDatePicker,
    lastEditedField,
    setLastEditedField,

    // Computed values
    isShadowOperation,
    canDeleteShadowOperation,
    filteredCategories,
    sourceAccount,
    destinationAccount,
    isMultiCurrencyTransfer,
    isForeignCurrencyOp,
    rateSource,
    setRateSource,

    // Handlers
    isSaving,
    handleSave,
    hasUnsavedChanges,
    handleClose,
    handleDelete,
    handleSplit,

    // Helpers
    getAccountName,
    getAccountBalance,
    getCategoryName,
    formatDateForDisplay,
    validateFields,
  };
};

export default useOperationForm;
