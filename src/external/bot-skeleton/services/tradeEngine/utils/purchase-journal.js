import { LogTypes } from '../../../constants/messages';
import { log } from './broadcast';

const CONTRACT_LABELS = {
    DIGITDIFF: 'Digit Differs', DIGITMATCH: 'Digit Matches', DIGITOVER: 'Digit Over', DIGITUNDER: 'Digit Under',
    DIGITEVEN: 'Digit Even', DIGITODD: 'Digit Odd', CALL: 'Rise', PUT: 'Fall',
    RESETCALL: 'Reset Call', RESETPUT: 'Reset Put',
};
const DURATION_UNITS = { t: 'tick', s: 'second', m: 'minute', h: 'hour', d: 'day' };
const present = value => value !== undefined && value !== null && value !== '';

export const getPurchaseMarketName = (symbol, activeSymbols) =>
    (Array.isArray(activeSymbols) ? activeSymbols : []).find(item => (item?.underlying_symbol || item?.symbol) === symbol)?.display_name || symbol;

/** Prefer the broker's description. Otherwise, show only known contract details. */
export const purchaseJournalDetails = (buy, details = {}) => {
    const contractType = details.contractType;
    const fallback = [];
    if (present(contractType)) fallback.push(`${CONTRACT_LABELS[contractType] || contractType} contract`);
    else if (present(details.market) || present(details.barrier) || present(details.duration)) fallback.push('Contract');
    if (present(details.market)) fallback.push(`on ${details.market}`);
    if (present(details.barrier)) fallback.push(`with barrier ${details.barrier}`);
    if (present(details.duration) && DURATION_UNITS[details.durationUnit]) {
        const unit = DURATION_UNITS[details.durationUnit];
        fallback.push(`for ${details.duration} ${unit}${Number(details.duration) === 1 ? '' : 's'}`);
    }
    const brokerDescription = [buy?.longcode, details.longcode].find(text => typeof text === 'string' && text.trim());
    return {
        longcode: brokerDescription || (fallback.length ? fallback.join(' ') : undefined),
        contract_id: buy?.contract_id,
        transaction_id: buy?.transaction_id,
    };
};

/** Never let a journal listener turn a confirmed trade into a purchase failure. */
export const logConfirmedPurchase = (buy, details) => {
    if (!buy || (!present(buy.contract_id) && !present(buy.transaction_id))) return;
    try { log(LogTypes.PURCHASE, purchaseJournalDetails(buy, details)); } catch (_) { /* Trade processing takes priority. */ }
};
