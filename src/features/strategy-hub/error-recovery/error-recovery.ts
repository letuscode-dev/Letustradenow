export type EngineErrorKind =
    | 'authorization'
    | 'insufficient_balance'
    | 'invalid_parameters'
    | 'proposal_expired'
    | 'rate_limited'
    | 'unknown_purchase_outcome'
    | 'network'
    | 'unknown';

export type EngineError = {
    kind: EngineErrorKind;
    message: string;
    recoverable: boolean;
};

export const classifyEngineError = (error: unknown, during_purchase = false): EngineError => {
    const source = error as { code?: string; error?: { code?: string; message?: string }; message?: string };
    const code = String(source?.error?.code || source?.code || '').toLowerCase();
    const message = String(source?.error?.message || source?.message || 'Trading engine error');

    if (during_purchase && (code.includes('network') || code.includes('timeout') || !code)) {
        return { kind: 'unknown_purchase_outcome', message: 'Purchase outcome is unknown; trading stopped safely.', recoverable: false };
    }
    if (code.includes('authorization') || code.includes('invalidtoken')) return { kind: 'authorization', message, recoverable: false };
    if (code.includes('insufficient')) return { kind: 'insufficient_balance', message, recoverable: false };
    if (code.includes('proposal') && (code.includes('expired') || code.includes('invalid'))) return { kind: 'proposal_expired', message, recoverable: true };
    if (code.includes('rate')) return { kind: 'rate_limited', message, recoverable: true };
    if (code.includes('invalid') || code.includes('barrier') || code.includes('duration')) return { kind: 'invalid_parameters', message, recoverable: false };
    if (code.includes('network') || code.includes('disconnect') || code.includes('socket')) return { kind: 'network', message, recoverable: true };
    return { kind: 'unknown', message, recoverable: false };
};

/** Used only by a connection owner after a disconnect; purchases are never retried. */
export const reconnectDelayMs = (attempt: number) => Math.min(30000, 500 * 2 ** Math.min(Math.max(0, attempt), 6));
