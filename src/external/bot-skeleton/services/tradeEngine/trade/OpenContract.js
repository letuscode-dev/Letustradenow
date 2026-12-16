import { getRoundedNumber } from '@/components/shared';
import { api_base } from '../../api/api-base';
import { contract as broadcastContract, contractStatus } from '../utils/broadcast';
import { releaseAdaptiveDigitGapActiveTrade } from '../utils/adaptive-digit-gap';
import { releaseIncreasingDigitGapActiveTrade } from '../utils/increasing-digit-gap';
import { releaseSignalScoreDiffersActiveTrade } from '../utils/signal-score-differs';
import { releaseLongAbsenceReturnActiveTrade } from '../utils/long-absence-return-differs';
import { releaseConditionalEvenOddActiveTrade } from '../utils/conditional-even-odd-differs';
import { releaseConditionalHighLowActiveTrade } from '../utils/conditional-high-low-differs';
import { openContractReceived, sell } from './state/actions';

export default Engine =>
    class OpenContract extends Engine {
        observeOpenContract() {
            if (!api_base.api) return;
            const subscription = api_base.api.onMessage().subscribe(({ data }) => {
                if (data.msg_type === 'proposal_open_contract') {
                    this.processOpenContract(data.proposal_open_contract);
                }
            });
            api_base.pushSubscription(subscription);
        }

        processOpenContract(contract) {
            if (!contract || !this.expectedContractId(contract.contract_id)) {
                if (contract?.contract_id != null && this.singleAttemptPending) {
                    const buffered = this.earlySingleAttemptUpdates || (this.earlySingleAttemptUpdates = new Map());
                    const id = String(contract.contract_id), previous = buffered.get(id);
                    if (!previous?.is_sold || contract.is_sold) {
                        if (!buffered.has(id) && buffered.size >= 32) buffered.delete(buffered.keys().next().value);
                        buffered.set(id, contract);
                    }
                }
                return;
            }

            this.setContractFlags(contract);

            this.data.contract = contract;

            broadcastContract({ accountID: api_base.account_info.loginid, ...contract });

            if (this.isSold) {
                this.contractId = '';
                clearTimeout(this.transaction_recovery_timeout);
                this.updateTotals(contract);
                this.recordMatchingOverUnderSettlement?.(contract);
                // Allow Adaptive Digit Gap to signal the next Differs.
                releaseAdaptiveDigitGapActiveTrade(this.adaptiveDigitGapState);
                releaseIncreasingDigitGapActiveTrade(this.increasingDigitGapState);
                releaseSignalScoreDiffersActiveTrade(this.signalScoreDiffersState);
                releaseLongAbsenceReturnActiveTrade(this.longAbsenceReturnState);
                releaseConditionalEvenOddActiveTrade(this.conditionalEvenOddState);
                releaseConditionalHighLowActiveTrade(this.conditionalHighLowState);
                contractStatus({ id: 'contract.sold', data: contract.transaction_ids.sell, contract });

                if (this.afterPromise) this.afterPromise();
                this.store.dispatch(sell());
            } else this.store.dispatch(openContractReceived());
        }

        replaySingleAttemptUpdate(contractId) {
            const buffered = this.earlySingleAttemptUpdates;
            const contract = buffered?.get(String(contractId));
            buffered?.clear();
            if (contract) this.processOpenContract(contract);
        }

        waitForAfter() {
            return new Promise(resolve => {
                this.afterPromise = resolve;
            });
        }

        setContractFlags(contract) {
            const { is_expired, is_valid_to_sell, is_sold, entry_tick } = contract;

            this.isSold = Boolean(is_sold);
            this.isSellAvailable = !this.isSold && Boolean(is_valid_to_sell);
            this.isExpired = Boolean(is_expired);
            this.hasEntryTick = Boolean(entry_tick);
        }

        expectedContractId(contractId) {
            return this.contractId && contractId === this.contractId;
        }

        getSellPrice() {
            const { bid_price: bidPrice, buy_price: buyPrice, currency } = this.data.contract;
            return getRoundedNumber(Number(bidPrice) - Number(buyPrice), currency);
        }
    };
