import type { ContractParameters, ContractUpdate, ProposalQuote, Subscription, TradingGateway } from '../engine/types';

/** Enabled for registered, directly coded Phase 3 strategies only. */
export const IS_STRATEGY_EXECUTION_AVAILABLE = true;

export type DerivApi = {
    onMessage: () => { subscribe: (callback: (message: { data?: unknown }) => void) => Subscription };
    send: (request: Record<string, unknown>) => Promise<unknown>;
};

type ApiRecord = Record<string, unknown>;

const asRecord = (value: unknown): ApiRecord => (value && typeof value === 'object' ? value as ApiRecord : {});
const optionalNumber = (value: unknown) => {
    if (value == null || value === '') return undefined;
    const number = Number(value);
    return Number.isFinite(number) ? number : undefined;
};

const throwResponseError = (response: unknown) => {
    const errorDetails = asRecord(asRecord(response).error);
    if (!Object.keys(errorDetails).length) return;
    const error = Object.assign(new Error(String(errorDetails.message || 'Deriv API request failed.')), { code: errorDetails.code });
    throw error;
};

const toContractUpdate = (response: unknown): ContractUpdate | null => {
    const contract = asRecord(asRecord(response).proposal_open_contract);
    if (!contract.contract_id) return null;
    return {
        buy_price: optionalNumber(contract.buy_price),
        contract_id: String(contract.contract_id),
        date_expiry: optionalNumber(contract.date_expiry),
        entry_spot: optionalNumber(contract.entry_spot),
        exit_spot: optionalNumber(contract.exit_spot),
        is_sold: typeof contract.is_sold === 'boolean' || typeof contract.is_sold === 'number' ? contract.is_sold : undefined,
        payout: optionalNumber(contract.payout),
        profit: optionalNumber(contract.profit),
        status: typeof contract.status === 'string' ? contract.status : undefined,
    };
};

/**
 * A thin adapter for the already authenticated Deriv connection. It is inert
 * until a Phase 3 caller explicitly injects it into an enabled engine.
 */
export const createDerivTradingGateway = (api: DerivApi, direct_purchase?: TradingGateway['purchase_direct']): TradingGateway => ({
    async purchase(proposal_id, max_price) {
        const response = asRecord(await api.send({ buy: proposal_id, price: max_price }));
        throwResponseError(response);
        const buy = asRecord(response.buy);
        if (!buy.contract_id) throw new Error('Purchase did not return a contract ID.');
        return {
            buy_price: Number(buy.buy_price),
            contract_id: String(buy.contract_id),
            payout: Number(buy.payout),
            purchase_time: Number(buy.purchase_time),
        };
    },
    purchase_direct: direct_purchase,
    async reconcile_contract(contract_id) {
        const response = await api.send({ contract_id, proposal_open_contract: 1 });
        throwResponseError(response);
        return toContractUpdate(response);
    },
    async request_proposal(parameters: ContractParameters): Promise<ProposalQuote> {
        const { symbol: underlying_symbol, ...proposal_parameters } = parameters;
        const response = asRecord(await api.send({ proposal: 1, underlying_symbol, ...proposal_parameters }));
        throwResponseError(response);
        const proposal = asRecord(response.proposal);
        if (!proposal.id) throw new Error('Proposal did not return an ID.');
        return {
            ask_price: Number(proposal.ask_price),
            expires_at: Number(proposal.date_expiry || 0) * 1000,
            id: String(proposal.id),
            payout: Number(proposal.payout),
        };
    },
    subscribe_contract(contract_id, on_update) {
        let active = true;
        let subscription_id = '';
        const subscription = api.onMessage().subscribe(({ data }) => {
            if (!active) return;
            const update = toContractUpdate(data);
            if (update?.contract_id === contract_id) on_update(update);
        });
        void api.send({ contract_id, proposal_open_contract: 1, subscribe: 1 }).then(response => {
            subscription_id = String(asRecord(asRecord(response).subscription).id || '');
            if (!active) {
                if (subscription_id) void api.send({ forget: subscription_id }).catch(() => undefined);
                return;
            }
            const update = toContractUpdate(response);
            if (update) on_update(update);
        }).catch(() => undefined);
        return {
            unsubscribe: () => {
                active = false;
                subscription.unsubscribe();
                if (subscription_id) void api.send({ forget: subscription_id }).catch(() => undefined);
            },
        };
    },
    supports_direct_purchase: Boolean(direct_purchase),
});
