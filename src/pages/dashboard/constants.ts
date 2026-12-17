import { localize } from '@deriv-com/translations';

export type TSidebarItem = {
    label: string;
    content: { data: string }[];
    link: boolean;
};

export const SIDEBAR_INTRO = (): TSidebarItem[] => [
    {
        label: localize('Welcome to Deriv Bot!'),
        content: [
            {
                data: localize(
                    'Ready to automate your trading strategy without writing any code? You’ve come to the right place.'
                ),
            },
            { data: localize('Build, import, and manage your visual trading bots from one workspace.') },
        ],
        link: false,
    },
    {
        label: localize('Strategy Hub'),
        content: [{ data: localize('Monitor live ticks, analyse digit patterns, and configure future independent strategies.') }],
        link: true,
    },
];
