import { getDecimalPlaces } from '@/components/shared';
import { getLocalizedErrorMessage } from '@/constants/backend-error-messages';
import { createError } from '../../../utils/error';
import { api_base } from '../../api/api-base';
import {
    openAdaptiveDigitGapActiveTrade,
    releaseAdaptiveDigitGapActiveTrade,
} from '../utils/adaptive-digit-gap';
import { contractStatus, info } from '../utils/broadcast';
import {
    openConditionalEvenOddActiveTrade,
    releaseConditionalEvenOddActiveTrade,
} from '../utils/conditional-even-odd-differs';
import {
    openConditionalHighLowActiveTrade,
    releaseConditionalHighLowActiveTrade,
} from '../utils/conditional-high-low-differs';
import {
    doUntilDone,
    getUUID,
    recoverFromError,
    toBuyPrice,
    tradeOptionToBuy,
    tradeOptionToOverrideBuy,
    tradeOptionToOverrideProposal,
} from '../utils/helpers';
import {
    openIncreasingDigitGapActiveTrade,
    releaseIncreasingDigitGapActiveTrade,
} from '../utils/increasing-digit-gap';
import {
    openLongAbsenceReturnActiveTrade,
    releaseLongAbsenceReturnActiveTrade,
} from '../utils/long-absence-return-differs';
import { createMatchingOverUnderRisk, matchingOverUnderProfit, matchingOverUnderStake } from '../utils/matching-over-under-risk';
import { isCurrentMatchingSignal } from '../utils/matching-over-under-signal';
import { getPurchaseMarketName, logConfirmedPurchase } from '../utils/purchase-journal';
import {
    createRiseFallHedgeState,
    dayKey,
    FALL,
    newLeg,
    RISE,
} from '../utils/rise-fall-hedge';
import { notifyHedge, settleHedgeInBackground } from '../utils/rise-fall-hedge-runtime';
import {
    openSignalScoreDiffersActiveTrade,
    releaseSignalScoreDiffersActiveTrade,
} from '../utils/signal-score-differs';
import { purchaseSuccessful } from './state/actions';
import { BEFORE_PURCHASE } from './state/constants';

let delayIndex = 0;
let purchase_reference;

const DURATION_UNIT_ORDER = {
    t: 0,
    s: 1,
    m: 2,
    h: 3,
    d: 4,
};

const SINGLE_BARRIER_OVERRIDE_CONTRACT_TYPES = ['ONETOUCH', 'NOTOUCH'];
const DOUBLE_BARRIER_OVERRIDE_CONTRACT_TYPES = ['EXPIRYRANGE', 'EXPIRYMISS', 'RANGE', 'UPORDOWN'];

const parseDuration = duration => {
    const match = `${duration || ''}`.match(/^(\d+)([a-z])$/i);

    if (!match) {
        return { value: Number.MAX_SAFE_INTEGER, unit: 'z' };
    }

    return {
        value: Number(match[1]),
        unit: match[2],
    };
};

const getExpectedBarrierCount = contract_type => {
    if (SINGLE_BARRIER_OVERRIDE_CONTRACT_TYPES.includes(contract_type)) {
        return 1;
    }

    if (DOUBLE_BARRIER_OVERRIDE_CONTRACT_TYPES.includes(contract_type)) {
        return 2;
    }

    return undefined;
};

const getDurationScore = contract => {
    const { value, unit } = parseDuration(contract.min_contract_duration);
    const unit_order = DURATION_UNIT_ORDER[unit] ?? Number.MAX_SAFE_INTEGER;

    return unit_order * 100000 + value;
};

const selectOverrideContractConfig = (contract_type, contracts = []) => {
    const candidates = contracts.filter(contract => contract.contract_type === contract_type);
    const expected_barrier_count = getExpectedBarrierCount(contract_type);

    return candidates.sort((a, b) => {
        const a_barrier_score =
            expected_barrier_count === undefined || Number(a.barriers) === expected_barrier_count ? 0 : 1;
        const b_barrier_score =
            expected_barrier_count === undefined || Number(b.barriers) === expected_barrier_count ? 0 : 1;

        return a_barrier_score - b_barrier_score || getDurationScore(a) - getDurationScore(b);
    })[0];
};

export default Engine =>
    class Purchase extends Engine {
        handlePurchaseSuccess(response, contract_type, details = {}) {
            // Don't unnecessarily send a forget request for a purchased contract.
            const { buy } = response;

            contractStatus({
                id: 'contract.purchase_received',
                data: buy.transaction_id,
                buy,
            });

            this.contractId = buy.contract_id;
            this.last_buy = buy;
            this.store.dispatch(purchaseSuccessful());
            openAdaptiveDigitGapActiveTrade(this.adaptiveDigitGapState);
            openIncreasingDigitGapActiveTrade(this.increasingDigitGapState);
            openSignalScoreDiffersActiveTrade(this.signalScoreDiffersState);
            openLongAbsenceReturnActiveTrade(this.longAbsenceReturnState);
            openConditionalEvenOddActiveTrade(this.conditionalEvenOddState);
            openConditionalHighLowActiveTrade(this.conditionalHighLowState);

            if (this.is_proposal_subscription_required) {
                this.renewProposalsOnPurchase();
            }

            delayIndex = 0;
            const parameters = details.parameters || {};
            const symbol = parameters.underlying_symbol || details.symbol;
            const market = getPurchaseMarketName(symbol, api_base.active_symbols);
            logConfirmedPurchase(buy, { contractType: contract_type, market, longcode: details.longcode,
                barrier: parameters.barrier, duration: parameters.duration, durationUnit: parameters.duration_unit });
            info({
                accountID: this.accountInfo.loginid,
                totalRuns: this.updateAndReturnTotalRuns(),
                transaction_ids: { buy: buy.transaction_id },
                contract_type,
                buy_price: buy.buy_price,
            });
        }

        resetPurchaseAttempt() {
            this.is_purchase_attempt_in_progress = false;
        }

        canAttemptPurchase(contract_type) {
            return (
                !!contract_type &&
                this.store.getState().scope === BEFORE_PURCHASE &&
                !this.is_purchase_attempt_in_progress
            );
        }

        markPurchaseAttempt() {
            this.is_purchase_attempt_in_progress = true;
        }

        resetPurchaseAttemptOnError(error) {
            this.resetPurchaseAttempt();
            // Purchase never opened — free Adaptive Digit Gap to signal again.
            releaseAdaptiveDigitGapActiveTrade(this.adaptiveDigitGapState);
            releaseIncreasingDigitGapActiveTrade(this.increasingDigitGapState);
            releaseSignalScoreDiffersActiveTrade(this.signalScoreDiffersState);
            releaseLongAbsenceReturnActiveTrade(this.longAbsenceReturnState);
            releaseConditionalEvenOddActiveTrade(this.conditionalEvenOddState);
            releaseConditionalHighLowActiveTrade(this.conditionalHighLowState);
            throw error;
        }

        getOverrideContractConfig(contract_type) {
            const symbol = this.tradeOptions?.symbol || this.options?.symbol;

            if (!api_base.api || !symbol) {
                return Promise.resolve();
            }

            if (!this.override_contracts_for_symbol || this.override_contracts_for_symbol.symbol !== symbol) {
                this.override_contracts_for_symbol = {
                    symbol,
                    promise: api_base.api
                        .send({ contracts_for: symbol })
                        .then(response => response?.contracts_for?.available || [])
                        .catch(error => {
                            if (this.override_contracts_for_symbol?.symbol === symbol) {
                                this.override_contracts_for_symbol = null;
                            }
                            throw error;
                        }),
                };
            }

            return this.override_contracts_for_symbol.promise.then(contracts =>
                selectOverrideContractConfig(contract_type, contracts)
            );
        }

        purchaseSingleAttempt(action, contract_type, details) {
            this.singleAttemptPending = true;
            this.earlySingleAttemptUpdates = new Map();
            let request;
            try { request = action(); } catch (error) { request = Promise.reject(error); }
            return Promise.resolve(request).then(response => {
                if (response?.error || response?.buy?.contract_id == null) throw response?.error || new Error('Missing purchase confirmation');
                const result = this.handlePurchaseSuccess(response, contract_type, details);
                this.singleAttemptPending = false;
                this.replaySingleAttemptUpdate?.(response.buy.contract_id);
                return result;
            }).catch(error => {
                this.singleAttemptPending = false;
                this.earlySingleAttemptUpdates?.clear();
                try { this.resetPurchaseAttemptOnError(error); } catch (_) { /* Release the purchase lock and strategy state. */ }
                const failure = new Error(`Purchase was rejected or not confirmed; check the account before restarting. ${error?.message || error?.error?.message || ''}`.trim());
                failure.code = 'ContractCreationFailure';
                throw failure;
            });
        }

        purchaseDirect(contract_type, purchase_builder = tradeOptionToBuy, purchase_builder_options, singleAttempt = false) {
            if (this.store.getState().scope !== BEFORE_PURCHASE) {
                this.resetPurchaseAttempt();
                return Promise.resolve();
            }

            const trade_option = purchase_builder(contract_type, this.tradeOptions, purchase_builder_options);
            const action = () => api_base.api.send(trade_option);

            this.isSold = false;

            if (singleAttempt === true) {
                const pending = this.purchaseSingleAttempt(action, contract_type, { parameters: trade_option.parameters });
                try { contractStatus({ id: 'contract.purchase_sent', data: this.tradeOptions.amount }); } catch (_) { /* Monitoring the buy takes priority. */ }
                return pending;
            }
            contractStatus({
                id: 'contract.purchase_sent',
                data: this.tradeOptions.amount,
            });

            if (!this.options.timeMachineEnabled) {
                return doUntilDone(action)
                    .then(response => this.handlePurchaseSuccess(response, contract_type, { parameters: trade_option.parameters }))
                    .catch(error => this.resetPurchaseAttemptOnError(error));
            }

            return recoverFromError(
                action,
                (errorCode, makeDelay) => {
                    if (errorCode === 'DisconnectError') {
                        this.clearProposals();
                    }
                    this.resetPurchaseAttempt();
                    const unsubscribe = this.store.subscribe(() => {
                        const { scope } = this.store.getState();
                        if (scope === BEFORE_PURCHASE) {
                            makeDelay().then(() => this.observer.emit('REVERT', 'before'));
                            unsubscribe();
                        }
                    });
                },
                ['PriceMoved', 'InvalidContractProposal'],
                delayIndex++
            )
                .then(response => this.handlePurchaseSuccess(response, contract_type, { parameters: trade_option.parameters }))
                .catch(error => this.resetPurchaseAttemptOnError(error));
        }

        configureMatchingOverUnderRisk(stopLoss, martingale, multiplier, baseStake) {
            this.matchingOverUnderRisk = null;
            try {
                this.matchingOverUnderRisk = createMatchingOverUnderRisk(stopLoss, martingale, multiplier, baseStake);
            } catch (error) {
                error.code = 'ContractCreationFailure';
                throw error;
            }
        }

        matchingOverUnderMayContinue() {
            try {
                const risk = this.matchingOverUnderRisk;
                const profit = matchingOverUnderProfit(risk);
                return risk.stopLoss === 0 || profit > -risk.stopLoss + 1e-9;
            } catch (error) {
                error.code = 'ContractCreationFailure';
                throw error;
            }
        }

        recordMatchingOverUnderSettlement(contract) {
            const risk = this.matchingOverUnderRisk;
            if (!risk || contract?.contract_id == null || this.last_buy?.contract_id == null ||
                String(contract.contract_id) !== String(this.last_buy.contract_id) ||
                String(contract.contract_id) === String(risk.lastSettledId)) return;
            const buy = Number(contract.buy_price), sell = Number(contract.sell_price);
            if (contract.buy_price == null || contract.sell_price == null || !Number.isFinite(buy) || buy <= 0 || !Number.isFinite(sell) || sell < 0) {
                risk.settlementError = true;
                return;
            }
            risk.realizedProfit += sell - buy;
            risk.lastSettledId = contract.contract_id;
        }

        purchaseMatchingOverUnder(contract_type) {
            const rejectConfiguration = message => {
                const error = new Error(message);
                error.code = 'ContractCreationFailure';
                return Promise.reject(error);
            };
            if (!['DIGITOVER', 'DIGITUNDER'].includes(contract_type)) {
                return rejectConfiguration('Matching Pair requires Digit Over 2 or Digit Under 7.');
            }
            const types = this.options?.contractTypes;
            if (!Array.isArray(types) || !types.includes('DIGITOVER') || !types.includes('DIGITUNDER')) {
                return rejectConfiguration('Matching Pair requires both Digit Over and Digit Under.');
            }
            if (this.tradeOptions?.basis !== 'stake') {
                return rejectConfiguration('Matching Pair requires a stake-based trade.');
            }
            if (this.is_proposal_subscription_required) {
                return rejectConfiguration('Matching Pair requires direct stake purchases; remove payout-based blocks.');
            }
            if (!this.canAttemptPurchase(contract_type)) return Promise.resolve();
            try {
                const scan = this.matchingOverUnderScan;
                let targetSymbol = this.tradeOptions.symbol;
                if (scan) {
                    const signal = scan.armed;
                    scan.armed = null;
                    if (scan.stopped || !signal || signal.parity !== (contract_type === 'DIGITOVER' ? 0 : 1) ||
                        api_base.api !== scan.api || api_base.api?.connection !== scan.connection || scan.connection.readyState !== 1 ||
                        api_base.account_info?.loginid !== scan.account || this.$scope.stopped ||
                        !isCurrentMatchingSignal(this.$scope.ticksService, signal)) return Promise.resolve();
                    targetSymbol = signal.symbol;
                }
                const risk = this.matchingOverUnderRisk;
                const profit = matchingOverUnderProfit(risk);
                const amount = matchingOverUnderStake(risk, this.data?.contract, this.tradeOptions.amount,
                    getDecimalPlaces(this.tradeOptions.currency));
                if (!Number.isFinite(amount) || amount <= 0) throw new Error('Matching Pair stake must be positive.');
                if (risk.stopLoss > 0 && profit - amount < -risk.stopLoss - 1e-9) {
                    throw new Error('The next stake would exceed the Matching Pair stop loss.');
                }
                this.markPurchaseAttempt();
                const build = (type, options) => tradeOptionToBuy(type, {
                    ...options, symbol: targetSymbol, amount, prediction: type === 'DIGITOVER' ? 2 : 7,
                    barrierOffset: undefined, secondBarrierOffset: undefined,
                });
                this.tradeOptions.amount = amount;
                return this.purchaseDirect(contract_type, build, undefined, true).then(result => {
                    risk.lastContractId = this.last_buy?.contract_id ?? null;
                    if (risk.lastContractId == null) {
                        const error = new Error('Missing Matching Pair purchase confirmation; check the account before restarting.');
                        error.code = 'ContractCreationFailure';
                        throw error;
                    }
                    return result;
                });
            } catch (error) {
                this.resetPurchaseAttempt();
                return rejectConfiguration(error?.message || 'Unable to prepare the Matching Pair purchase.');
            }
        }

        purchaseOverrideContractType(contract_type) {
            if (!this.canAttemptPurchase(contract_type)) {
                return Promise.resolve();
            }

            this.markPurchaseAttempt();

            return this.getOverrideContractConfig(contract_type)
                .catch(() => undefined)
                .then(contract_config => {
                    // Prefer proposal → buy(id). Direct buy(parameters) is stricter and
                    // was rejecting digit overrides (Under/Over/etc.) with InputValidationFailed.
                    const proposal_request = tradeOptionToOverrideProposal(
                        contract_type,
                        this.tradeOptions,
                        contract_config,
                        this.getPurchaseReference()
                    );

                    if (!proposal_request?.underlying_symbol || !proposal_request?.currency) {
                        return this.purchaseDirect(contract_type, tradeOptionToOverrideBuy, contract_config);
                    }

                    if (this.store.getState().scope !== BEFORE_PURCHASE) {
                        this.resetPurchaseAttempt();
                        return Promise.resolve();
                    }

                    this.isSold = false;
                    contractStatus({
                        id: 'contract.purchase_sent',
                        data: this.tradeOptions.amount,
                    });

                    let proposalLongcode;
                    const action = () =>
                        api_base.api.send(proposal_request).then(proposal_response => {
                            if (proposal_response?.error) {
                                throw proposal_response;
                            }

                            const proposal = proposal_response?.proposal;
                            if (!proposal?.id) {
                                throw proposal_response || new Error('InvalidContractProposal');
                            }
                            proposalLongcode = proposal.longcode;

                            const price = toBuyPrice(
                                proposal.ask_price,
                                proposal.display_value,
                                this.tradeOptions?.amount
                            );

                            if (price === undefined) {
                                throw createError(
                                    'InputValidationFailed',
                                    getLocalizedErrorMessage('AmountValidationFailed')
                                );
                            }

                            return api_base.api.send({
                                buy: proposal.id,
                                price,
                            });
                        });

                    return doUntilDone(action)
                        .then(response => this.handlePurchaseSuccess(response, contract_type, { parameters: proposal_request, longcode: proposalLongcode }))
                        .catch(error => this.resetPurchaseAttemptOnError(error));
                });
        }

        purchase(contract_type, singleAttempt = false) {
            if (!this.canAttemptPurchase(contract_type)) {
                return Promise.resolve();
            }

            this.markPurchaseAttempt();

            if (this.is_proposal_subscription_required) {
                let proposal;

                try {
                    proposal = this.selectProposal(contract_type);
                } catch (error) {
                    this.resetPurchaseAttempt();
                    return Promise.reject(error);
                }

                const { id, askPrice } = proposal;
                const purchaseSymbol = this.tradeOptions?.symbol;
                const price = toBuyPrice(askPrice, this.tradeOptions?.amount);

                if (price === undefined) {
                    this.resetPurchaseAttempt();
                    return Promise.reject(
                        createError('InputValidationFailed', getLocalizedErrorMessage('AmountValidationFailed'))
                    );
                }

                const action = () => api_base.api.send({ buy: id, price });

                this.isSold = false;

                if (singleAttempt === true) {
                    const pending = this.purchaseSingleAttempt(action, contract_type, { symbol: purchaseSymbol, longcode: proposal.longcode });
                    try { contractStatus({ id: 'contract.purchase_sent', data: price }); } catch (_) { /* Monitoring the buy takes priority. */ }
                    return pending;
                }
                contractStatus({
                    id: 'contract.purchase_sent',
                    data: price,
                });

                if (!this.options.timeMachineEnabled) {
                    return doUntilDone(action)
                        .then(response => this.handlePurchaseSuccess(response, contract_type, { symbol: purchaseSymbol, longcode: proposal.longcode }))
                        .catch(error => this.resetPurchaseAttemptOnError(error));
                }

                return recoverFromError(
                    action,
                    (errorCode, makeDelay) => {
                        // if disconnected no need to resubscription (handled by live-api)
                        if (errorCode !== 'DisconnectError') {
                            this.renewProposalsOnPurchase();
                        } else {
                            this.clearProposals();
                        }

                        this.resetPurchaseAttempt();
                        const unsubscribe = this.store.subscribe(() => {
                            const { scope, proposalsReady } = this.store.getState();
                            if (scope === BEFORE_PURCHASE && proposalsReady) {
                                makeDelay().then(() => this.observer.emit('REVERT', 'before'));
                                unsubscribe();
                            }
                        });
                    },
                    ['PriceMoved', 'InvalidContractProposal'],
                    delayIndex++
                )
                    .then(response => this.handlePurchaseSuccess(response, contract_type, { symbol: purchaseSymbol, longcode: proposal.longcode }))
                    .catch(error => this.resetPurchaseAttemptOnError(error));
            }

            return this.purchaseDirect(contract_type, undefined, undefined, singleAttempt);
        }

        /**
         * Rise/Fall Hedge: Rise goes through the normal purchase (tracked by the engine,
         * After Purchase runs when it settles) and Fall is bought from the live PUT
         * proposal in the same instant. Neither order waits for the other.
         */
        purchaseRiseFallHedge() {
            if (!this.canAttemptPurchase(RISE)) {
                return Promise.resolve();
            }
            if (!this.riseFallHedgeState) this.riseFallHedgeState = createRiseFallHedgeState();
            const state = this.riseFallHedgeState;
            const stake = Number(this.tradeOptions?.amount);

            let fall_proposal;
            try {
                this.selectProposal(RISE);
                fall_proposal = this.selectProposal(FALL);
            } catch (error) {
                return Promise.reject(error);
            }
            const quote = type =>
                Number(
                    this.data.proposals.find(
                        p => p.contract_type === type && p.purchase_reference === this.getPurchaseReference()
                    )?.payout
                );

            const now = Date.now();
            const hedge = {
                id: state.hedges.reduce((m, h) => Math.max(m, h.id), 0) + 1,
                symbol: this.tradeOptions?.symbol,
                day: dayKey(now),
                created_at: now,
                duration: Number(this.tradeOptions?.duration),
                status: 'BUYING',
                rise: { ...newLeg('RISE', stake), quoted_payout: quote(RISE) },
                fall: { ...newLeg('FALL', stake), quoted_payout: quote(FALL) },
                entry: state.pending_entry || null,
            };
            state.pending_entry = null;
            state.current = hedge;
            state.last_hedge_at = now;
            state.ticks_since_last = 0;

            const message = e => e?.error?.message || e?.message || 'Purchase failed.';
            this.last_buy = null;

            hedge.rise.order_sent_at = Date.now();
            const rise_promise = this.purchase(RISE).then(
                () => {
                    const buy = this.last_buy;
                    if (!buy) {
                        Object.assign(hedge.rise, { status: 'FAILED', error: 'Rise was not bought.' });
                        return new Error('Rise was not bought.');
                    }
                    Object.assign(hedge.rise, {
                        status: 'OPEN',
                        order_confirmed_at: Date.now(),
                        contract_id: buy.contract_id,
                        purchase_time: buy.start_time,
                        stake: Number(buy.buy_price ?? stake),
                        quoted_payout: Number(buy.payout ?? hedge.rise.quoted_payout),
                    });
                    return true;
                },
                error => {
                    Object.assign(hedge.rise, { status: 'FAILED', order_confirmed_at: Date.now(), error: message(error) });
                    return error;
                }
            );

            hedge.fall.order_sent_at = Date.now();
            const fall_promise = api_base.api
                .send({ buy: fall_proposal.id, price: toBuyPrice(fall_proposal.askPrice, stake) })
                .then(response => {
                    if (response?.error || !response?.buy) {
                        throw response?.error ? response : new Error('Fall purchase was not confirmed.');
                    }
                    Object.assign(hedge.fall, {
                        status: 'OPEN',
                        order_confirmed_at: Date.now(),
                        contract_id: response.buy.contract_id,
                        purchase_time: response.buy.start_time,
                        stake: Number(response.buy.buy_price ?? stake),
                        quoted_payout: Number(response.buy.payout ?? hedge.fall.quoted_payout),
                    });
                    const market = getPurchaseMarketName(hedge.symbol, api_base.active_symbols);
                    logConfirmedPurchase(response.buy, { contractType: FALL, market, longcode: fall_proposal.longcode });
                    return true;
                })
                .catch(error => {
                    Object.assign(hedge.fall, { status: 'FAILED', order_confirmed_at: Date.now(), error: message(error) });
                    return false;
                });

            return Promise.all([rise_promise, fall_promise]).then(async ([rise_result, fall_ok]) => {
                const rise_ok = rise_result === true;
                if (rise_ok && fall_ok) {
                    hedge.status = 'OPEN';
                    notifyHedge(
                        `HEDGE #${hedge.id} OPEN — Rise ${hedge.rise.contract_id} + Fall ${hedge.fall.contract_id} | gap ${Math.abs(
                            hedge.rise.order_confirmed_at - hedge.fall.order_confirmed_at
                        )} ms`
                    );
                    return;
                }
                if (!rise_ok && !fall_ok) {
                    hedge.status = 'ABORTED';
                    hedge.failure = `Both legs failed — Rise: ${hedge.rise.error} | Fall: ${hedge.fall.error}`;
                    state.hedges.push(hedge);
                    state.current = null;
                    notifyHedge(`HEDGE #${hedge.id} FAILED — ${hedge.failure}`, 'journal__text--error');
                    throw rise_result;
                }

                const live_label = rise_ok ? 'Rise' : 'Fall';
                const live = rise_ok ? hedge.rise : hedge.fall;
                hedge.failure = `${rise_ok ? 'Fall' : 'Rise'} leg failed: ${(rise_ok ? hedge.fall : hedge.rise).error}`;
                hedge.policy_applied = `${live_label} allowed to run (policy B).`;
                if (state.settings.incomplete_policy === 'CANCEL') {
                    try {
                        const sold = await api_base.api.send({ sell: live.contract_id, price: 0 });
                        if (sold?.error) throw sold;
                        live.status = 'CANCELLED';
                        live.note = 'cancelled after the other leg failed';
                        hedge.policy_applied = `${live_label} cancelled (sold for ${Number(sold.sell?.sold_for ?? 0).toFixed(2)}).`;
                    } catch (error) {
                        hedge.policy_applied = `${live_label} could not be cancelled (${message(error)}) — it runs to expiry.`;
                    }
                }
                hedge.status = 'OPEN';
                notifyHedge(`HEDGE #${hedge.id} INCOMPLETE — ${hedge.failure}. ${hedge.policy_applied}`, 'journal__text--warn');

                if (!rise_ok) {
                    // The engine bought nothing, so After Purchase will not run: settle Fall here.
                    settleHedgeInBackground(state);
                    throw rise_result;
                }
            });
        }

        getPurchaseReference = () => purchase_reference;
        regeneratePurchaseReference = () => {
            purchase_reference = getUUID();
        };
    };
