import React from 'react';
import { getSuccessJournalMessage } from '@/utils/download';
import { render, screen } from '@testing-library/react';
import FormatMessage from '../format-message';

jest.mock('@/components/shared', () => ({ formatMoney: jest.fn(), getCurrencyDisplayCode: jest.fn() }));
jest.mock('@/external/bot-skeleton', () => ({ LogTypes: { PURCHASE: 'purchase' } }));
jest.mock('@deriv-com/translations', () => {
    const React = require('react');
    const interpolate = (text, values = {}) => text.replace(/<\/?0>/g, '').replace(/\{\{(\w+)\}\}/g, (_, key) => String(values[key] ?? ''));
    return { localize: interpolate, Localize: ({ i18n_default_text, values }) => React.createElement('span', null, interpolate(i18n_default_text, values)) };
});

it('shows the broker description and the contract ID in the journal and export', () => {
    const extra = { longcode: 'Win payout if the last digit of Volatility 50 (1s) Index is strictly higher than 1 after 1 ticks.',
        contract_id: 44596271859, transaction_id: 10 };
    const message = `Bought: ${extra.longcode} (ID: 44596271859)`;
    render(<FormatMessage logType='purchase' className='' extra={{ ...extra, currency: 'USD', profit: 0, sold_for: '' }} />);
    expect(screen.getByText(message)).toBeTruthy();
    expect(getSuccessJournalMessage('purchase', { ...extra, transaction_id: '10' })).toBe(message);
});

it('keeps old transaction-only entries readable and renders descriptions as text', () => {
    const extra = { longcode: '<img src=x onerror=alert(1)>', transaction_id: 10 };
    const { container } = render(<FormatMessage logType='purchase' className='' extra={{ ...extra, currency: 'USD', profit: 0, sold_for: '' }} />);
    expect(screen.getByText('Bought: <img src=x onerror=alert(1)> (ID: 10)')).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
    expect(getSuccessJournalMessage('purchase', { longcode: 'Older trade', transaction_id: '10' })).toBe('Bought: Older trade (ID: 10)');
});
