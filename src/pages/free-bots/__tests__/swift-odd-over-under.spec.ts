import { SWIFT_ODD_OVER_UNDER_XML } from '../bots/swift-odd-over-under';

it('provides the requested defaults and editable controls', () => {
    const doc = new DOMParser().parseFromString(SWIFT_ODD_OVER_UNDER_XML, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    for (const [id, expected] of [['swift_side', 'OVER'], ['swift_prediction', '2'], ['swift_payout', '40'], ['swift_losses', '5']]) {
        expect(doc.querySelector(`statement[name="INITIALIZATION"] field[id="${id}"]`)?.parentElement?.querySelector('value[name="VALUE"] field')?.textContent).toBe(expected);
    }
    expect(doc.querySelector('block[type="swift_odd_over_under_run"]')).not.toBeNull();
    expect(doc.querySelector('value[name="DURATION"] field')?.textContent).toBe('1');
});
